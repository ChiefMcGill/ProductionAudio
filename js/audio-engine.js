export class AudioEngine {
  constructor(globalSettings = {}) {
    this.context = null;
    this.masterGain = null;
    this.masterVolume = globalSettings.masterVolume ?? 100;
    this.globalCrossfade = globalSettings.crossfade ?? 2500;
    this.bufferCache = new Map();
    this.loadingBuffers = new Map();
    this.activeBgm = null;
    this.activeSfx = new Map();
    this.onBgmChanged = null;
    this.onSfxChanged = null;
  }

  setGlobalSettings(settings) {
    this.globalCrossfade = Number(settings.crossfade ?? 2500);
    this.setMasterVolume(settings.masterVolume ?? 100);
  }

  async ensureContext() {
    if (!this.context) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) throw new Error('Web Audio API is not supported');
      this.context = new AudioContextClass();
      this.masterGain = this.context.createGain();
      this.masterGain.gain.value = this.masterVolume / 100;
      this.bgmBusGain = this.context.createGain();
      this.bgmBusGain.gain.value = 1;
      this.bgmBusGain.connect(this.masterGain);
      this.padGain = this.context.createGain();
      this.padGain.gain.value = 0;
      this.padGain.connect(this.masterGain);
      this.masterGain.connect(this.context.destination);
    }
    if (this.context.state === 'suspended') await this.context.resume();
    return this.context;
  }

  setMasterVolume(percent) {
    this.masterVolume = Math.max(0, Math.min(100, Number(percent)));
    if (this.context && this.masterGain) {
      const now = this.context.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(this.masterVolume / 100, now + 0.05);
    }
  }

  async loadBuffer(fileUrl) {
    if (this.bufferCache.has(fileUrl)) return this.bufferCache.get(fileUrl);
    if (this.loadingBuffers.has(fileUrl)) return this.loadingBuffers.get(fileUrl);

    const request = (async () => {
      await this.ensureContext();
      const response = await fetch(fileUrl);
      if (!response.ok) throw new Error(`Could not load audio (${response.status})`);
      const encoded = await response.arrayBuffer();
      const decoded = await this.context.decodeAudioData(encoded.slice(0));
      this.bufferCache.set(fileUrl, decoded);
      return decoded;
    })();

    this.loadingBuffers.set(fileUrl, request);
    try { return await request; }
    finally { this.loadingBuffers.delete(fileUrl); }
  }

  getLeadingSilenceOffset(buffer) {
    const channels = Math.min(buffer.numberOfChannels, 2);
    const windowFrames = Math.max(1, Math.round(buffer.sampleRate * 0.01));
    let silentFrames = 0;

    for (let startFrame = 0; startFrame < buffer.length; startFrame += windowFrames) {
      const endFrame = Math.min(buffer.length, startFrame + windowFrames);
      let sumSquares = 0;
      let samples = 0;

      for (let channelIndex = 0; channelIndex < channels; channelIndex += 1) {
        const data = buffer.getChannelData(channelIndex);
        for (let frame = startFrame; frame < endFrame; frame += 1) {
          sumSquares += data[frame] * data[frame];
          samples += 1;
        }
      }

      const rms = samples ? Math.sqrt(sumSquares / samples) : 0;
      if (rms < 0.002) {
        silentFrames += endFrame - startFrame;
      } else {
        if (silentFrames / buffer.sampleRate >= 1) {
          return Math.max(0, startFrame / buffer.sampleRate - 0.02);
        }
        return 0;
      }
    }

    return 0;
  }

  updateBgmDucking() {
    if (!this.context || !this.bgmBusGain) return;
    const now = this.context.currentTime;
    const target = this.activeSfx.size > 0 ? 0.6 : 1;
    this.bgmBusGain.gain.cancelScheduledValues(now);
    this.bgmBusGain.gain.setValueAtTime(this.bgmBusGain.gain.value, now);
    this.bgmBusGain.gain.linearRampToValueAtTime(target, now + 0.12);
  }

  async startPad(track, volumePercent = 5) {
    await this.ensureContext();
    await this.stopPad(0);
    const buffer = await this.loadBuffer(track.fileUrl);
    const now = this.context.currentTime;
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(this.padGain);
    source.start(now);
    this.activePad = { id: track.id, track, source, volume: Number(volumePercent) };
    this.updatePadMix();
  }

  async stopPad(durationSeconds = 2) {
    if (!this.activePad) return;
    await this.ensureContext();
    const now = this.context.currentTime;
    const duration = Math.max(0, durationSeconds);
    this.padGain.gain.cancelScheduledValues(now);
    this.padGain.gain.setValueAtTime(this.padGain.gain.value, now);
    this.padGain.gain.linearRampToValueAtTime(0, now + duration);
    try { this.activePad.source.stop(now + duration + 0.05); } catch (_) { /* Already stopped. */ }
    this.activePad = null;
  }

  updatePadMix() {
    if (!this.context || !this.padGain) return;
    const now = this.context.currentTime;
    let target = 0;
    if (this.activePad) {
      target = this.activeBgm ? 0 : (this.activeSfx.size > 0 ? 0.25 : 1);
      target *= Math.max(0, Math.min(1, Number(this.activePad.volume ?? 5) / 100));
    }
    this.padGain.gain.cancelScheduledValues(now);
    this.padGain.gain.setValueAtTime(this.padGain.gain.value, now);
    this.padGain.gain.linearRampToValueAtTime(target, now + (target === 0 ? 1.5 : 3));
  }

  async preloadBgm(tracks) {
    await Promise.allSettled(tracks.map(track => this.loadBuffer(track.fileUrl)));
  }

  async switchBgm(track, settings) {
    await this.ensureContext();
    const buffer = await this.loadBuffer(track.fileUrl);
    if (this.activeBgm?.id === track.id) return;

    const outgoing = this.activeBgm;
    const duration = Math.max(0.05, (this.globalCrossfade || 0) / 1000);
    const now = this.context.currentTime;

    if (outgoing) {
      const outgoingFadeOut = Number(outgoing.settings?.fadeOut ?? 0) / 1000;
      const outgoingDuration = outgoingFadeOut > 0 ? outgoingFadeOut : duration;
      outgoing.gain.gain.cancelScheduledValues(now);
      outgoing.gain.gain.setValueAtTime(outgoing.gain.gain.value, now);
      outgoing.gain.gain.linearRampToValueAtTime(0, now + outgoingDuration);
      const sourceToStop = outgoing.source;
      sourceToStop.stop(now + outgoingDuration + 0.05);
    }

    const gain = this.context.createGain();
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.loop = Boolean(settings.loop);
    gain.gain.setValueAtTime(0, now);

    const target = Math.max(0, Math.min(1, Number(settings.volume ?? 80) / 100));
    const fadeIn = Math.max(0, Number(settings.fadeIn ?? 0)) / 1000;
    if (fadeIn > 0) {
      gain.gain.linearRampToValueAtTime(target, now + fadeIn);
    } else {
      gain.gain.setValueAtTime(target, now);
    }

    source.connect(gain);
    gain.connect(this.bgmBusGain);
    source.start(now);
    this.activeBgm = { id: track.id, track, source, gain, settings };
    this.updatePadMix();

    source.onended = () => {
      if (this.activeBgm?.source === source) {
        this.activeBgm = null;
        this.updatePadMix();
        this.onBgmChanged?.(null);
      }
    };
    this.onBgmChanged?.(track.id);
  }

  async toggleBgm(track, settings) {
    if (this.activeBgm?.id === track.id) {
      await this.stopBgm(settings.fadeOut);
      return false;
    }
    await this.switchBgm(track, settings);
    return true;
  }

  async stopBgm(fadeOutOverride) {
    if (!this.activeBgm) return;
    await this.ensureContext();
    const channel = this.activeBgm;
    const now = this.context.currentTime;
    const duration = Math.max(0, Number(fadeOutOverride ?? channel.settings.fadeOut ?? 0)) / 1000;

    channel.gain.gain.cancelScheduledValues(now);
    channel.gain.gain.setValueAtTime(channel.gain.gain.value, now);
    if (duration > 0) {
      channel.gain.gain.linearRampToValueAtTime(0, now + duration);
      channel.source.stop(now + duration + 0.05);
    } else {
      channel.gain.gain.setValueAtTime(0, now);
      channel.source.stop(now);
    }
    this.activeBgm = null;
    this.updatePadMix();
    this.onBgmChanged?.(null);
  }

  async playSfx(track, settings) {
    await this.ensureContext();
    await this.stopSfx(track.id, 0);
    const buffer = await this.loadBuffer(track.fileUrl);
    const offset = this.getLeadingSilenceOffset(buffer);
    const now = this.context.currentTime;
    const target = Math.max(0, Math.min(1, Number(settings.volume ?? 90) / 100));
    const fadeIn = Math.max(0, Number(settings.fadeIn ?? 0)) / 1000;
    const fadeOut = Math.max(0, Number(settings.fadeOut ?? 0)) / 1000;
    const repeatCount = settings.loop ? -1 : Math.max(1, Number(settings.repeatCount ?? 1));
    const sources = [];
    const gains = [];

    if (repeatCount === -1) {
      const source = this.context.createBufferSource();
      const gain = this.context.createGain();
      source.buffer = buffer;
      source.loop = true;
      gain.gain.setValueAtTime(0, now);
      if (fadeIn > 0) gain.gain.linearRampToValueAtTime(target, now + fadeIn);
      else gain.gain.setValueAtTime(target, now);
      source.connect(gain);
      gain.connect(this.masterGain);
      source.start(now, offset);
      sources.push(source);
      gains.push(gain);
    } else {
      for (let index = 0; index < repeatCount; index += 1) {
        const source = this.context.createBufferSource();
        const gain = this.context.createGain();
        source.buffer = buffer;
        const playableDuration = Math.max(0.01, buffer.duration - offset);
        const startAt = now + (index * playableDuration);
        gain.gain.setValueAtTime(0, startAt);
        if (fadeIn > 0) gain.gain.linearRampToValueAtTime(target, startAt + fadeIn);
        else gain.gain.setValueAtTime(target, startAt);
        if (fadeOut > 0) {
          gain.gain.setValueAtTime(target, startAt + Math.max(0, playableDuration - fadeOut));
          gain.gain.linearRampToValueAtTime(0, startAt + playableDuration);
        } else {
          gain.gain.setValueAtTime(target, startAt + playableDuration);
        }
        source.connect(gain);
        gain.connect(this.masterGain);
        source.start(startAt, offset);
        source.stop(startAt + playableDuration + 0.02);
        sources.push(source);
        gains.push(gain);
      }
    }

    const group = { id: track.id, sources, gains, settings };
    this.activeSfx.set(track.id, group);
    this.updateBgmDucking();
    this.updatePadMix();
    this.onSfxChanged?.(this.activeSfx);

    if (repeatCount !== -1) {
      const lastSource = sources[sources.length - 1];
      lastSource.onended = () => {
        if (this.activeSfx.get(track.id) === group) {
          this.activeSfx.delete(track.id);
          this.updateBgmDucking();
          this.updatePadMix();
          this.onSfxChanged?.(this.activeSfx);
        }
      };
    }
  }

  async stopSfx(id, fadeOutOverride) {
    if (!this.activeSfx.has(id)) return;
    await this.ensureContext();
    const group = this.activeSfx.get(id);
    const now = this.context.currentTime;
    const duration = Math.max(0, Number(fadeOutOverride ?? group.settings.fadeOut ?? 0)) / 1000;

    for (let index = 0; index < group.sources.length; index += 1) {
      const gain = group.gains[index];
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      if (duration > 0) gain.gain.linearRampToValueAtTime(0, now + duration);
      else gain.gain.setValueAtTime(0, now);
      try { group.sources[index].stop(duration > 0 ? now + duration : now); }
      catch (_) { /* Source may already have ended. */ }
    }
    this.activeSfx.delete(id);
    this.updateBgmDucking();
    this.updatePadMix();
    this.onSfxChanged?.(this.activeSfx);
  }

  releaseUnusedBuffers(activeUrls) {
    for (const url of this.bufferCache.keys()) {
      if (!activeUrls.includes(url)) this.bufferCache.delete(url);
    }
  }
}
