import { defaultRadioSettings } from './settings.js';

function boundedNumber(value, fallback, min, max) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

export class AudioEngine {
  constructor(globalSettings = {}) {
    this.context = null;
    this.masterGain = null;
    this.masterVolume = globalSettings.masterVolume ?? 100;
    this.channelVolumes = {
      pads: globalSettings.padsMasterVolume ?? 100,
      effects: globalSettings.effectsMasterVolume ?? 100,
      bgm: globalSettings.bgmMasterVolume ?? 100
    };
    this.globalCrossfade = globalSettings.crossfade ?? 2500;
    const duckingStrength = Number(globalSettings.duckingStrength ?? 40);
    this.duckingStrength = Number.isFinite(duckingStrength)
      ? Math.max(0, Math.min(100, duckingStrength))
      : 40;
    this.radioSettings = { ...defaultRadioSettings, ...globalSettings };
    this.radioEnabled = Boolean(this.radioSettings.radioEnabled);
    this.bufferCache = new Map();
    this.loadingBuffers = new Map();
    this.activeBgm = null;
    this.activeSfx = new Map();
    this.previewPlayback = null;
    this.onBgmChanged = null;
    this.onSfxChanged = null;
    this.radioDryGain = null;
    this.radioLowpass = null;
    this.radioEq = null;
    this.radioWetGain = null;
    this.radioNoiseGain = null;
    this.radioNoiseDuckGain = null;
    this.radioNoiseSource = null;
  }

  setGlobalSettings(settings) {
    this.globalCrossfade = Number(settings.crossfade ?? 2500);
    const duckingStrength = Number(settings.duckingStrength ?? 40);
    this.duckingStrength = Number.isFinite(duckingStrength)
      ? Math.max(0, Math.min(100, duckingStrength))
      : 40;
    this.channelVolumes = {
      pads: settings.padsMasterVolume ?? 100,
      effects: settings.effectsMasterVolume ?? 100,
      bgm: settings.bgmMasterVolume ?? 100
    };
    this.setMasterVolume(settings.masterVolume ?? 100);
    Object.entries(this.channelVolumes).forEach(([channel, volume]) => {
      this.setChannelVolume(channel, volume);
    });
    this.radioEnabled = Boolean(settings.radioEnabled);
    this.setRadioSettings(settings);
    this.updateBgmDucking();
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
      this.bgmMasterGain = this.context.createGain();
      this.bgmMasterGain.gain.value = this.channelVolumes.bgm / 100;
      this.radioDryGain = this.context.createGain();
      this.radioDryGain.gain.value = this.radioEnabled ? this.radioSettings.radioBgmVolume / 100 : 1;
      this.radioLowpass = this.context.createBiquadFilter();
      this.radioLowpass.type = 'lowpass';
      this.radioLowpass.frequency.value = this.radioSettings.radioLowpassFrequency;
      this.radioEq = this.context.createBiquadFilter();
      this.radioEq.type = 'peaking';
      this.radioEq.frequency.value = 1400;
      this.radioEq.Q.value = 0.8;
      this.radioEq.gain.value = this.radioSettings.radioEqGain;
      this.radioWetGain = this.context.createGain();
      this.radioWetGain.gain.value = this.radioEnabled ? this.radioSettings.radioEffectLevel / 100 : 0;
      this.radioNoiseGain = this.context.createGain();
      this.radioNoiseGain.gain.value = this.radioEnabled && this.activeBgm ? this.radioSettings.radioStaticLevel / 2000 : 0;
      this.radioNoiseDuckGain = this.context.createGain();
      const noiseBuffer = this.context.createBuffer(1, this.context.sampleRate * 2, this.context.sampleRate);
      const noiseData = noiseBuffer.getChannelData(0);
      for (let index = 0; index < noiseData.length; index += 1) {
        noiseData[index] = (Math.random() * 2) - 1;
      }
      this.radioNoiseSource = this.context.createBufferSource();
      this.radioNoiseSource.buffer = noiseBuffer;
      this.radioNoiseSource.loop = true;
      this.radioNoiseSource.connect(this.radioNoiseGain);
      this.radioNoiseGain.connect(this.radioNoiseDuckGain);
      this.radioNoiseDuckGain.connect(this.bgmMasterGain);
      this.radioNoiseSource.start();
      this.bgmBusGain.connect(this.radioDryGain);
      this.radioDryGain.connect(this.bgmMasterGain);
      this.bgmBusGain.connect(this.radioLowpass);
      this.radioLowpass.connect(this.radioEq);
      this.radioEq.connect(this.radioWetGain);
      this.radioWetGain.connect(this.bgmMasterGain);
      this.bgmMasterGain.connect(this.masterGain);
      this.sfxMasterGain = this.context.createGain();
      this.sfxMasterGain.gain.value = this.channelVolumes.effects / 100;
      this.sfxMasterGain.connect(this.masterGain);
      this.padGain = this.context.createGain();
      this.padGain.gain.value = 0;
      this.padMasterGain = this.context.createGain();
      this.padMasterGain.gain.value = this.channelVolumes.pads / 100;
      this.padGain.connect(this.padMasterGain);
      this.padMasterGain.connect(this.masterGain);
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

  setChannelVolume(channel, percent) {
    if (!Object.prototype.hasOwnProperty.call(this.channelVolumes, channel)) return;
    const volume = Math.max(0, Math.min(100, Number(percent)));
    if (!Number.isFinite(volume)) return;
    this.channelVolumes[channel] = volume;
    const gainNode = channel === 'pads'
      ? this.padMasterGain
      : channel === 'effects'
        ? this.sfxMasterGain
        : this.bgmMasterGain;
    if (this.context && gainNode) {
      const now = this.context.currentTime;
      gainNode.gain.cancelScheduledValues(now);
      gainNode.gain.setValueAtTime(gainNode.gain.value, now);
      gainNode.gain.linearRampToValueAtTime(volume / 100, now + 0.05);
    }
  }

  setRadioSettings(settings) {
    this.radioSettings = {
      radioBgmVolume: boundedNumber(settings.radioBgmVolume, defaultRadioSettings.radioBgmVolume, 0, 100),
      radioEffectLevel: boundedNumber(settings.radioEffectLevel, defaultRadioSettings.radioEffectLevel, 0, 100),
      radioStaticLevel: boundedNumber(settings.radioStaticLevel, defaultRadioSettings.radioStaticLevel, 0, 100),
      radioLowpassFrequency: boundedNumber(settings.radioLowpassFrequency, defaultRadioSettings.radioLowpassFrequency, 800, 8000),
      radioEqGain: boundedNumber(settings.radioEqGain, defaultRadioSettings.radioEqGain, -6, 6),
      radioFadeSeconds: boundedNumber(settings.radioFadeSeconds, defaultRadioSettings.radioFadeSeconds, 0, 10)
    };
    if (!this.context) return;

    const now = this.context.currentTime;
    this.radioLowpass.frequency.setTargetAtTime(this.radioSettings.radioLowpassFrequency, now, 0.05);
    this.radioEq.gain.setTargetAtTime(this.radioSettings.radioEqGain, now, 0.05);
    this.updateRadioMix(0.1);
  }

  async setRadioEnabled(enabled) {
    await this.ensureContext();
    this.radioEnabled = Boolean(enabled);
    this.updateRadioMix(this.radioSettings.radioFadeSeconds);
  }

  updateRadioMix(durationSeconds) {
    if (!this.context || !this.radioDryGain) return;
    const now = this.context.currentTime;
    const duration = Math.max(0, Number(durationSeconds) || 0);
    const ramp = (parameter, target) => {
      parameter.cancelScheduledValues(now);
      parameter.setValueAtTime(parameter.value, now);
      if (duration > 0) parameter.linearRampToValueAtTime(target, now + duration);
      else parameter.setValueAtTime(target, now);
    };
    ramp(this.radioDryGain.gain, this.radioEnabled ? this.radioSettings.radioBgmVolume / 100 : 1);
    ramp(this.radioWetGain.gain, this.radioEnabled ? this.radioSettings.radioEffectLevel / 100 : 0);
    ramp(this.radioNoiseGain.gain, this.radioEnabled && this.activeBgm ? this.radioSettings.radioStaticLevel / 2000 : 0);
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

  getTrimRange(settings, durationSeconds) {
    const duration = Math.max(0, Number(durationSeconds) || 0);
    if (!duration) return { start: 0, end: 0 };

    const minimumLength = Math.min(0.05, duration);
    const requestedStart = Number(settings.trimStart);
    const start = Math.min(
      duration - minimumLength,
      Math.max(0, Number.isFinite(requestedStart) ? requestedStart : 0)
    );
    const requestedEnd = settings.trimEnd == null || settings.trimEnd === ''
      ? duration
      : Number(settings.trimEnd);
    const endValue = Number.isFinite(requestedEnd) && requestedEnd > 0 ? requestedEnd : duration;
    const end = Math.min(duration, Math.max(start + minimumLength, endValue));
    return { start, end };
  }

  getTrackProgress(trackId) {
    if (!this.context) return null;

    const bgm = this.activeBgm?.id === trackId ? this.activeBgm : null;
    const playback = bgm || this.activeSfx.get(trackId);
    if (!playback) return null;

    const duration = playback.playDuration;
    if (!duration) return null;
    if (bgm) {
      const position = this.getBgmPosition(bgm);
      return position === null ? null : (position - bgm.trimStart) / duration;
    }
    const elapsed = Math.max(0, this.context.currentTime - playback.startedAt);
    return playback.loop
      ? (elapsed % duration) / duration
      : Math.min(1, elapsed / (playback.totalPlayDuration ?? duration));
  }

  getBgmPosition(playback = this.activeBgm) {
    if (!this.context || !playback) return null;
    const elapsed = Math.max(0, this.context.currentTime - playback.startedAt);
    const start = playback.positionOffset ?? playback.trimStart;
    if (playback.loop) {
      return playback.trimStart + ((start - playback.trimStart + elapsed) % playback.playDuration);
    }
    return Math.min(playback.trimEnd, start + elapsed);
  }

  getPreviewProgress() {
    if (!this.context || !this.previewPlayback) return null;
    const preview = this.previewPlayback;
    const position = Math.min(
      preview.trimEnd,
      preview.position + (this.context.currentTime - preview.startedAt)
    );
    return {
      position,
      elapsed: position - preview.trimStart,
      duration: preview.trimEnd - preview.trimStart
    };
  }

  async playPreview(track, trimStart, trimEnd, volume, position = trimStart) {
    await this.ensureContext();
    const buffer = await this.loadBuffer(track.fileUrl);
    const range = this.getTrimRange({ trimStart, trimEnd }, buffer.duration);
    this.stopPreview();
    this.startPreviewSource(track, buffer, range.start, range.end, volume, position);
  }

  seekPreview(position) {
    if (!this.previewPlayback) return;
    const preview = this.previewPlayback;
    this.stopPreview();
    this.startPreviewSource(
      preview.track,
      preview.buffer,
      preview.trimStart,
      preview.trimEnd,
      preview.volume,
      position
    );
  }

  startPreviewSource(track, buffer, trimStart, trimEnd, volume, position) {
    const now = this.context.currentTime;
    const start = Math.max(trimStart, Math.min(trimEnd - 0.01, Number(position) || trimStart));
    const source = this.context.createBufferSource();
    const gain = this.context.createGain();
    source.buffer = buffer;
    gain.gain.setValueAtTime(Math.max(0, Math.min(1, Number(volume) / 100)), now);
    source.connect(gain);
    gain.connect(track.category === 'bgm' ? this.bgmMasterGain : this.sfxMasterGain);

    const playback = {
      source,
      gain,
      track,
      buffer,
      trimStart,
      trimEnd,
      position: start,
      startedAt: now,
      positionOffset: start,
      volume
    };
    this.previewPlayback = playback;
    source.onended = () => {
      gain.disconnect();
      if (this.previewPlayback === playback) this.previewPlayback = null;
    };
    source.start(now, start, trimEnd - start);
  }

  stopPreview() {
    if (!this.previewPlayback) return;
    const playback = this.previewPlayback;
    this.previewPlayback = null;
    playback.source.onended = null;
    try { playback.source.stop(); } catch (_) { /* Preview may already have ended. */ }
    playback.gain.disconnect();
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
    const target = this.activeSfx.size > 0 ? 1 - (this.duckingStrength / 100) : 1;
    this.bgmBusGain.gain.cancelScheduledValues(now);
    this.bgmBusGain.gain.setValueAtTime(this.bgmBusGain.gain.value, now);
    this.bgmBusGain.gain.linearRampToValueAtTime(target, now + 0.12);
    this.radioNoiseDuckGain.gain.cancelScheduledValues(now);
    this.radioNoiseDuckGain.gain.setValueAtTime(this.radioNoiseDuckGain.gain.value, now);
    this.radioNoiseDuckGain.gain.linearRampToValueAtTime(target, now + 0.12);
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
    const { start: trimStart, end: trimEnd } = this.getTrimRange(settings, buffer.duration);
    const playDuration = trimEnd - trimStart;
    if (source.loop) {
      source.loopStart = trimStart;
      source.loopEnd = trimEnd;
    }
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
    if (source.loop) source.start(now, trimStart);
    else source.start(now, trimStart, playDuration);
    this.activeBgm = {
      id: track.id,
      track,
      source,
      gain,
      settings,
      startedAt: now,
      positionOffset: trimStart,
      trimStart,
      trimEnd,
      playDuration,
      loop: source.loop
    };
    this.updateRadioMix(0.1);
    this.updatePadMix();

    source.onended = () => {
      if (this.activeBgm?.source === source) {
        this.activeBgm = null;
        this.updateRadioMix(0.1);
        this.updatePadMix();
        this.onBgmChanged?.(null);
      }
    };
    this.onBgmChanged?.(track.id);
  }

  async seekBgm(position, fadeDuration = this.globalCrossfade) {
    const playback = this.activeBgm;
    if (!playback) return;
    await this.ensureContext();

    const now = this.context.currentTime;
    const start = Math.min(
      playback.trimEnd - 0.01,
      Math.max(playback.trimStart, Number(position) || playback.trimStart)
    );
    const fadeSeconds = Math.max(0, Number(fadeDuration) || 0) / 1000;
    const oldSource = playback.source;
    playback.gain.gain.cancelScheduledValues(now);
    playback.gain.gain.setValueAtTime(playback.gain.gain.value, now);
    if (fadeSeconds > 0) {
      playback.gain.gain.linearRampToValueAtTime(0, now + fadeSeconds);
      oldSource.stop(now + fadeSeconds + 0.05);
    } else {
      playback.gain.gain.setValueAtTime(0, now);
      oldSource.stop(now);
    }

    const source = this.context.createBufferSource();
    const gain = this.context.createGain();
    source.buffer = playback.source.buffer;
    source.loop = playback.loop;
    if (source.loop) {
      source.loopStart = playback.trimStart;
      source.loopEnd = playback.trimEnd;
    }
    const target = Math.max(0, Math.min(1, Number(playback.settings.volume ?? 80) / 100));
    gain.gain.setValueAtTime(0, now);
    if (fadeSeconds > 0) gain.gain.linearRampToValueAtTime(target, now + fadeSeconds);
    else gain.gain.setValueAtTime(target, now);
    source.connect(gain);
    gain.connect(this.bgmBusGain);
    if (source.loop) source.start(now, start);
    else source.start(now, start, playback.trimEnd - start);

    playback.source = source;
    playback.gain = gain;
    playback.startedAt = now;
    playback.positionOffset = start;
    source.onended = () => {
      if (this.activeBgm === playback && playback.source === source) {
        this.activeBgm = null;
        this.updateRadioMix(0.1);
        this.updatePadMix();
        this.onBgmChanged?.(null);
      }
    };
    this.onBgmChanged?.(playback.id);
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
    const { start: requestedStart, end: trimEnd } = this.getTrimRange(settings, buffer.duration);
    const minimumLength = Math.min(0.05, trimEnd - requestedStart);
    const silenceOffset = settings.trimStart == null
      ? this.getLeadingSilenceOffset(buffer)
      : requestedStart;
    const trimStart = Math.min(
      trimEnd - minimumLength,
      Math.max(requestedStart, silenceOffset)
    );
    const playableDuration = trimEnd - trimStart;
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
      source.loopStart = trimStart;
      source.loopEnd = trimEnd;
      gain.gain.setValueAtTime(0, now);
      if (fadeIn > 0) gain.gain.linearRampToValueAtTime(target, now + fadeIn);
      else gain.gain.setValueAtTime(target, now);
      source.connect(gain);
      gain.connect(this.sfxMasterGain);
      source.start(now, trimStart);
      sources.push(source);
      gains.push(gain);
    } else {
      for (let index = 0; index < repeatCount; index += 1) {
        const source = this.context.createBufferSource();
        const gain = this.context.createGain();
        source.buffer = buffer;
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
        gain.connect(this.sfxMasterGain);
        source.start(startAt, trimStart, playableDuration);
        source.stop(startAt + playableDuration + 0.02);
        sources.push(source);
        gains.push(gain);
      }
    }

    const group = {
      id: track.id,
      sources,
      gains,
      settings,
      startedAt: now,
      trimStart,
      trimEnd,
      playDuration: playableDuration,
      totalPlayDuration: repeatCount === -1 ? playableDuration : playableDuration * repeatCount,
      loop: repeatCount === -1
    };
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
