import { AudioEngine } from './audio-engine.js';
import { AudioLibrary } from './audio-library.js';
import { OfflineManager, formatBytes } from './offline-manager.js';
import { getTrackSettings, saveTrackSettings, getGlobalSettings, saveGlobalSettings } from './settings.js';
import { deleteLocalMedia, saveBgmOrder, saveLibraryOverride, saveLocalMedia } from './local-media-store.js';

const elements = {
  radioEffect: document.querySelector('#radioEffectButton'),
  enableAudio: document.querySelector('#enableAudioButton'),
  connectionStatus: document.querySelector('#connectionStatus'),
  brandMark: document.querySelector('.brand-mark'),
  bgmList: document.querySelector('#bgmList'),
  sfxGrid: document.querySelector('#sfxGrid'),
  activeSfxCount: document.querySelector('#activeSfxCount'),
  previousBgm: document.querySelector('#previousBgmButton'),
  stopBgm: document.querySelector('#stopBgmButton'),
  nextBgm: document.querySelector('#nextBgmButton'),
  bgmSeekRange: document.querySelector('#bgmSeekRange'),
  bgmElapsed: document.querySelector('#bgmElapsed'),
  bgmDuration: document.querySelector('#bgmDuration'),
  masterVolumesButton: document.querySelector('#masterVolumesButton'),
  mixerSidebar: document.querySelector('#mixerSidebar'),
  mixerBackdrop: document.querySelector('#mixerBackdrop'),
  closeMixer: document.querySelector('#closeMixerButton'),
  settingsModal: document.querySelector('#settingsModal'),
  settingsTitle: document.querySelector('#settingsTitle'),
  settingsEyebrow: document.querySelector('#settingsEyebrow'),
  settingsFields: document.querySelector('#settingsFields'),
  settingsForm: document.querySelector('#settingsForm'),
  stopFromSettings: document.querySelector('#stopFromSettingsButton'),
  editTrackDetails: document.querySelector('#editTrackDetailsButton'),
  globalSettings: document.querySelector('#globalSettingsButton'),
  offlineModal: document.querySelector('#offlineModal'),
  offlineButton: document.querySelector('#offlineButton'),
  offlineList: document.querySelector('#offlineList'),
  offlineStatus: document.querySelector('#offlineStatus'),
  downloadProgress: document.querySelector('#downloadProgress'),
  cachedSize: document.querySelector('#cachedSize'),
  storageAvailable: document.querySelector('#storageAvailable'),
  verifyOffline: document.querySelector('#verifyOfflineButton'),
  clearAudio: document.querySelector('#clearAudioButton'),
  clearApp: document.querySelector('#clearAppButton'),
  manageMedia: document.querySelector('#manageMediaButton'),
  mediaModal: document.querySelector('#mediaModal'),
  mediaList: document.querySelector('#mediaList'),
  mediaForm: document.querySelector('#mediaForm'),
  mediaCategory: document.querySelector('#mediaCategory'),
  mediaFile: document.querySelector('#mediaFile'),
  mediaFileField: document.querySelector('#mediaFileField'),
  mediaTitleInput: document.querySelector('#mediaTitleInput'),
  mediaGroupInput: document.querySelector('#mediaGroupInput'),
  mediaColorInput: document.querySelector('#mediaColorInput'),
  mediaSceneField: document.querySelector('#mediaSceneField'),
  mediaSceneInput: document.querySelector('#mediaSceneInput'),
  mediaKeyField: document.querySelector('#mediaKeyField'),
  mediaKeyInput: document.querySelector('#mediaKeyInput'),
  newLocalMedia: document.querySelector('#newLocalMediaButton'),
  cancelMediaForm: document.querySelector('#cancelMediaFormButton'),
  saveMediaButton: document.querySelector('#saveMediaButton'),
  toastRegion: document.querySelector('#toastRegion')
};

const library = new AudioLibrary();
let globalSettings = await getGlobalSettings();
const engine = new AudioEngine(globalSettings);
const offline = new OfflineManager(library);
let settingsTarget = null;
let suppressClick = false;
let playbackProgressTimer = null;
let bgmSeekInProgress = false;
let previewProgressTimer = null;
let previewSeeking = false;
let deferredInstallPrompt = null;
let mediaFormMode = null;
let mediaModalMode = null;
let mediaEditItem = null;

function toast(message, type = 'info') {
  const item = document.createElement('div');
  item.className = `toast ${type === 'error' ? 'error' : ''}`;
  item.textContent = message;
  elements.toastRegion.append(item);
  setTimeout(() => item.remove(), 4200);
}

function updateConnectionStatus() {
  const online = navigator.onLine;
  elements.connectionStatus.textContent = online ? 'Online · Ready' : 'Offline · Local cache';
  document.body.classList.toggle('is-offline', !online);
}

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  deferredInstallPrompt = event;
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  toast('Production Audio installed');
});

async function init() {
  updateConnectionStatus();
  window.addEventListener('online', updateConnectionStatus);
  window.addEventListener('offline', updateConnectionStatus);

  if ('serviceWorker' in navigator) {
    try {
      navigator.serviceWorker.register('./service-worker.js')
        .catch(error => toast(`Offline setup failed: ${error.message}`, 'error'));
    }
    catch (error) { toast(`Offline setup failed: ${error.message}`, 'error'); }
  }

  try {
    await library.load();
    await renderLibrary();
  } catch (error) {
    elements.bgmList.innerHTML = '<div class="empty-state">Library unavailable: check audio-library.json</div>';
    elements.sfxGrid.innerHTML = '<div class="empty-state">No SFX library loaded</div>';
    toast(error.message, 'error');
  }

  await refreshOfflineStatus();
  bindControls();
  await restoreSelectedPad();
}

async function renderLibrary() {
  if (library.bgm.length) {
    elements.bgmList.innerHTML = '';
    for (const [index, track] of library.bgm.entries()) {
      const settings = await getTrackSettings(track.id, 'bgm');
      const card = document.createElement('div');
      card.className = 'bgm-card';
      card.dataset.trackId = track.id;
      card.style.setProperty('--track-color', track.color || '#8de0c2');
      card.setAttribute('role', 'listitem');
      card.innerHTML = `
        <div class="track-playback" role="button" tabindex="0" aria-label="Play or stop ${escapeHtml(track.title)}">
          <span class="scene-number">${escapeHtml(track.sceneLabel || `SCENE ${index + 1}`)}</span>
          <span class="track-name">${escapeHtml(track.title)}</span>
        </div>
        <button class="track-meta" type="button" aria-label="Open settings for ${escapeHtml(track.title)}">
          <span>${settings.loop ? 'LOOP' : 'ONE SHOT'} · ${settings.volume}%</span>
          <span class="play-indicator"></span>
        </button>
        <span class="card-progress" aria-hidden="true"><span class="card-progress-fill"></span></span>`;

      const playback = card.querySelector('.track-playback');
      bindLongPress(playback, () => openTrackSettings(track, 'bgm'));
      const startStop = async () => {
        if (suppressClick) return;
        try {
          await engine.toggleBgm(track, settings);
        } catch (error) { toast(error.message, 'error'); }
      };
      playback.addEventListener('click', startStop);
      playback.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          startStop();
        }
      });
      card.querySelector('.track-meta').addEventListener('click', event => {
        event.stopPropagation();
        openTrackSettings(track, 'bgm');
      });
      elements.bgmList.append(card);
    }
  } else {
    elements.bgmList.innerHTML = '<div class="empty-state">Add BGM entries to audio-library.json</div>';
  }

  if (library.sfx.length) {
    elements.sfxGrid.innerHTML = '';
    for (const track of library.sfx) {
      const settings = await getTrackSettings(track.id, 'sfx');
      const card = document.createElement('div');
      card.className = 'sfx-button';
      card.dataset.trackId = track.id;
      card.style.setProperty('--sfx-color', track.color || '#83a9d4');
      card.setAttribute('role', 'listitem');
      card.innerHTML = `
        <span class="sfx-color-bar" aria-hidden="true"><span class="sfx-color-fill"></span></span>
        <div class="sfx-playback" role="button" tabindex="0" aria-label="Play or stop ${escapeHtml(track.title)}">
          <span class="sfx-group">${escapeHtml(track.group || 'Effect')}</span>
          <span class="sfx-name">${escapeHtml(track.title)}</span>
        </div>
        <button class="sfx-settings" type="button" aria-label="Open settings for ${escapeHtml(track.title)}">Settings · ${settings.loop ? 'LOOP' : `${settings.repeatCount}×`}</button>
        <span class="sfx-state">STOPPED</span>`;

      const playback = card.querySelector('.sfx-playback');
      bindLongPress(playback, () => openTrackSettings(track, 'sfx'));
      const startStop = async () => {
        if (suppressClick) return;
        try {
          if (engine.activeSfx.has(track.id)) await engine.stopSfx(track.id, settings.fadeOut);
          else await engine.playSfx(track, settings);
        } catch (error) { toast(error.message, 'error'); }
      };
      playback.addEventListener('click', startStop);
      playback.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          startStop();
        }
      });
      card.querySelector('.sfx-settings').addEventListener('click', event => {
        event.stopPropagation();
        openTrackSettings(track, 'sfx');
      });
      elements.sfxGrid.append(card);
    }
  } else {
    elements.sfxGrid.innerHTML = '<div class="empty-state">Add SFX entries to audio-library.json</div>';
  }

  updatePlaybackIndicators();
}

function updatePlaybackIndicators() {
  const activeBgmId = engine.activeBgm?.id;
  document.querySelectorAll('.bgm-card').forEach(card => {
    card.classList.toggle('active', card.dataset.trackId === activeBgmId);
    const fill = card.querySelector('.card-progress-fill');
    if (fill) fill.style.width = `${(engine.getTrackProgress(card.dataset.trackId) ?? 0) * 100}%`;
  });
  document.querySelectorAll('.sfx-button').forEach(button => {
    const active = engine.activeSfx.has(button.dataset.trackId);
    button.classList.toggle('active', active);
    const state = button.querySelector('.sfx-state');
    if (state) state.textContent = active ? 'PLAYING' : 'STOPPED';
    const fill = button.querySelector('.sfx-color-fill');
    const progress = active ? engine.getTrackProgress(button.dataset.trackId) ?? 0 : 0;
    if (fill) {
      fill.style.width = `${100 - (progress * 100)}%`;
      fill.style.marginLeft = `${progress * 100}%`;
    }
  });
  updateBgmSeekControl();
  elements.activeSfxCount.textContent = `${engine.activeSfx.size} playing`;

  const hasActivePlayback = Boolean(engine.activeBgm || engine.activeSfx.size);
  if (hasActivePlayback && playbackProgressTimer === null) {
    playbackProgressTimer = window.setInterval(updatePlaybackIndicators, 100);
  } else if (!hasActivePlayback && playbackProgressTimer !== null) {
    window.clearInterval(playbackProgressTimer);
    playbackProgressTimer = null;
  }
}

function updateBgmSeekControl() {
  const playback = engine.activeBgm;
  const range = elements.bgmSeekRange;
  range.disabled = !playback;
  if (!playback) {
    range.min = '0';
    range.max = '1';
    range.value = '0';
    elements.bgmElapsed.textContent = '0:00';
    elements.bgmDuration.textContent = '0:00';
    return;
  }

  range.min = String(playback.trimStart);
  range.max = String(playback.trimEnd);
  if (!bgmSeekInProgress) {
    const position = engine.getBgmPosition();
    range.value = String(position ?? playback.trimStart);
    elements.bgmElapsed.textContent = formatTime(position ?? playback.trimStart);
  }
  elements.bgmDuration.textContent = formatTime(playback.trimEnd);
}

function bindControls() {
  elements.radioEffect.setAttribute('aria-pressed', String(engine.radioEnabled));
  elements.radioEffect.addEventListener('click', async () => {
    if (suppressClick) return;
    const enabled = !engine.radioEnabled;
    try {
      await engine.setRadioEnabled(enabled);
      globalSettings.radioEnabled = enabled;
      elements.radioEffect.setAttribute('aria-pressed', String(enabled));
      try {
        await saveGlobalSettings(globalSettings);
      } catch (error) {
        toast(`Radio effect changed, but could not save settings: ${error.message}`, 'error');
        return;
      }
      toast(enabled ? 'Radio effect enabled' : 'Radio effect disabled');
    } catch (error) {
      toast(error.message, 'error');
    }
  });
  bindLongPress(elements.radioEffect, openRadioSettings);

  elements.enableAudio.addEventListener('click', async () => {
    try {
      await engine.ensureContext();
      elements.enableAudio.textContent = '🔊︎';
      elements.enableAudio.disabled = true;
      elements.enableAudio.setAttribute('aria-label', 'Audio enabled');
      elements.enableAudio.title = 'Audio enabled';
      toast('Audio output enabled');
    } catch (error) { toast(error.message, 'error'); }
  });

  elements.previousBgm.addEventListener('click', () => playAdjacentBgm(-1));
  elements.nextBgm.addEventListener('click', () => playAdjacentBgm(1));
  elements.stopBgm.addEventListener('click', () => engine.stopBgm().catch(error => toast(error.message, 'error')));
  elements.bgmSeekRange.addEventListener('pointerdown', () => { bgmSeekInProgress = true; });
  elements.bgmSeekRange.addEventListener('pointerup', () => {
    window.setTimeout(() => { bgmSeekInProgress = false; }, 0);
  });
  elements.bgmSeekRange.addEventListener('keydown', () => { bgmSeekInProgress = true; });
  elements.bgmSeekRange.addEventListener('keyup', () => {
    window.setTimeout(() => { bgmSeekInProgress = false; }, 0);
  });
  elements.bgmSeekRange.addEventListener('input', () => {
    elements.bgmElapsed.textContent = formatTime(Number(elements.bgmSeekRange.value));
  });
  elements.bgmSeekRange.addEventListener('change', () => {
    const position = Number(elements.bgmSeekRange.value);
    bgmSeekInProgress = false;
    engine.seekBgm(position, globalSettings.crossfade)
      .catch(error => toast(error.message, 'error'));
  });
  elements.masterVolumesButton.addEventListener('click', openMixer);
  elements.closeMixer.addEventListener('click', closeMixer);
  elements.mixerBackdrop.addEventListener('click', closeMixer);
  document.querySelectorAll('[data-master-channel]').forEach(input => {
    const channel = input.dataset.masterChannel;
    const value = document.querySelector(`#${input.id}Value`);
    input.value = String(globalSettings[`${channel}MasterVolume`] ?? 100);
    value.textContent = `${input.value}%`;
    input.addEventListener('input', () => {
      value.textContent = `${input.value}%`;
      globalSettings[`${channel}MasterVolume`] = Number(input.value);
      engine.setChannelVolume(channel, input.value);
    });
    input.addEventListener('change', async () => {
      try {
        await saveGlobalSettings(globalSettings);
      } catch (error) {
        toast(`Could not save master volume: ${error.message}`, 'error');
      }
    });
  });

  elements.settingsForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (settingsTarget?.category === 'global') await saveGlobalSettingsFromForm(event);
    else if (settingsTarget?.category === 'radio') await saveRadioSettingsFromForm(event);
    else if (settingsTarget?.category === 'pad') await savePadSettings(event);
    else await saveCurrentSettings(event);
  });
  document.querySelectorAll('[data-close-modal]').forEach(button => button.addEventListener('click', closeSettings));
  document.querySelectorAll('[data-close-offline]').forEach(button => button.addEventListener('click', closeOffline));
  elements.globalSettings.addEventListener('click', openGlobalSettings);
  elements.offlineButton.addEventListener('click', openOffline);
  elements.manageMedia.addEventListener('click', openMediaManager);
  elements.editTrackDetails.addEventListener('click', () => {
    if (settingsTarget?.track) openMediaEditor(settingsTarget.track, true);
  });
  elements.newLocalMedia.addEventListener('click', () => openMediaUploadForm());
  elements.cancelMediaForm.addEventListener('click', cancelMediaForm);
  elements.mediaForm.addEventListener('submit', saveMediaForm);
  elements.mediaCategory.addEventListener('change', updateMediaFormFields);
  elements.mediaList.addEventListener('click', handleMediaListAction);
  document.querySelectorAll('[data-close-media]').forEach(button => button.addEventListener('click', closeMedia));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !elements.mixerSidebar.hidden) closeMixer();
  });

  document.querySelectorAll('[data-download]').forEach(button => {
    button.addEventListener('click', () => downloadCategory(button.dataset.download));
  });
  elements.verifyOffline.addEventListener('click', refreshOfflineStatus);
  elements.clearAudio.addEventListener('click', clearCachedAudio);
  elements.clearApp.addEventListener('click', clearApplicationCache);
  bindLongPress(elements.brandMark, openPadSettings);
  elements.brandMark.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openPadSettings();
    }
  });

  engine.onBgmChanged = updatePlaybackIndicators;
  engine.onSfxChanged = updatePlaybackIndicators;

  elements.stopFromSettings.addEventListener('click', async () => {
    if (!settingsTarget) return;
    stopTrackPreview(true);
    if (settingsTarget.category === 'bgm') await engine.stopBgm(settingsTarget.settings.fadeOut);
    else if (settingsTarget.category === 'pad') {
      await engine.stopPad(2);
      await saveTrackSettings('selected', 'pad', { id: '', volume: settingsTarget.settings.volume ?? 5 });
    }
    else await engine.stopSfx(settingsTarget.track.id, settingsTarget.settings.fadeOut);
  });
}

function openMixer() {
  elements.mixerSidebar.hidden = false;
  elements.mixerBackdrop.hidden = false;
  elements.masterVolumesButton.setAttribute('aria-expanded', 'true');
  elements.closeMixer.focus();
}

function closeMixer() {
  elements.mixerSidebar.hidden = true;
  elements.mixerBackdrop.hidden = true;
  elements.masterVolumesButton.setAttribute('aria-expanded', 'false');
  elements.masterVolumesButton.focus();
}

async function playAdjacentBgm(direction) {
  if (!library.bgm.length) return;
  let index = engine.activeBgm ? library.bgm.findIndex(track => track.id === engine.activeBgm.id) : -1;
  index = index < 0 ? (direction > 0 ? 0 : library.bgm.length - 1) : (index + direction + library.bgm.length) % library.bgm.length;
  const track = library.bgm[index];
  const settings = await getTrackSettings(track.id, 'bgm');
  try { await engine.switchBgm(track, settings); }
  catch (error) { toast(error.message, 'error'); }
}

function bindLongPress(element, action) {
  let timer = null;
  element.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    timer = window.setTimeout(() => {
      suppressClick = true;
      action();
      window.setTimeout(() => { suppressClick = false; }, 350);
    }, 650);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(name => {
    element.addEventListener(name, () => {
      if (timer) window.clearTimeout(timer);
      timer = null;
    });
  });
  element.addEventListener('contextmenu', event => {
    event.preventDefault();
    action();
  });
}

async function openTrackSettings(track, category) {
  try {
    const [settings, buffer] = await Promise.all([
      getTrackSettings(track.id, category),
      engine.loadBuffer(track.fileUrl)
    ]);
    stopTrackPreview(true);
    if (category === 'sfx' && settings.trimStart == null) {
      settings.trimStart = engine.getLeadingSilenceOffset(buffer);
    }
    const trimRange = engine.getTrimRange(settings, buffer.duration);
    settingsTarget = { track, category, settings, duration: buffer.duration };
    elements.settingsTitle.textContent = track.title;
    elements.settingsEyebrow.textContent = category === 'bgm' ? 'Background music settings' : 'Sound effect settings';
    elements.stopFromSettings.hidden = category === 'bgm' ? !engine.activeBgm || engine.activeBgm.id !== track.id : !engine.activeSfx.has(track.id);
    elements.editTrackDetails.hidden = false;
    elements.settingsFields.innerHTML = category === 'bgm'
      ? bgmSettingsMarkup(settings, trimRange, buffer.duration)
      : sfxSettingsMarkup(settings, trimRange, buffer.duration);
    bindRangeField('volume', '%');
    bindTrackTrimControls(track, buffer.duration);
    elements.settingsModal.hidden = false;
  } catch (error) {
    toast(error.message, 'error');
  }
}

function bgmSettingsMarkup(settings, trimRange, duration) {
  return `
    ${trimControlsMarkup(trimRange, duration)}
    ${rangeField('volume', 'Volume', settings.volume, 0, 100, '%')}
    ${numberField('fadeIn', 'Fade in', settings.fadeIn, 0, 60000, 'ms')}
    ${numberField('fadeOut', 'Fade out', settings.fadeOut, 0, 60000, 'ms')}
    ${toggleField('loop', 'Loop track', settings.loop)}`;
}

function sfxSettingsMarkup(settings, trimRange, duration) {
  return `
    ${trimControlsMarkup(trimRange, duration)}
    ${rangeField('volume', 'Volume', settings.volume, 0, 100, '%')}
    ${numberField('fadeIn', 'Fade in', settings.fadeIn, 0, 60000, 'ms')}
    ${numberField('fadeOut', 'Fade out', settings.fadeOut, 0, 60000, 'ms')}
    ${toggleField('loop', 'Loop continuously', settings.loop)}
    ${numberField('repeatCount', 'Repeat count (total plays)', settings.repeatCount, 1, 99, 'plays')}`;
}

function trimControlsMarkup(trimRange, duration) {
  const segmentDuration = trimRange.end - trimRange.start;
  const toPercent = seconds => duration ? (seconds / duration) * 100 : 0;
  return `
    <div class="trim-editor">
      <div class="preview-control">
        <div class="preview-toolbar">
          <button id="previewTrackButton" class="button" type="button">Play preview</button>
          <span id="previewTime">${formatTime(0, true)} / ${formatTime(segmentDuration, true)}</span>
        </div>
        <div id="trimTimeline" class="trim-timeline" style="--trim-start:${toPercent(trimRange.start)}%;--trim-end:${toPercent(trimRange.end)}%;--playhead:${toPercent(trimRange.start)}%">
          <div class="trim-timeline-track">
            <span class="trim-timeline-selection"></span>
            <span class="trim-timeline-progress"></span>
          </div>
          <input id="trimStartRange" class="trim-timeline-input trim-timeline-in" type="range" min="0" max="${Math.max(0, duration - Math.min(0.05, duration))}" step="0.01" value="${trimRange.start}" aria-label="Trim in marker" title="IN marker">
          <input id="trimEndRange" class="trim-timeline-input trim-timeline-out" type="range" min="${trimRange.start + Math.min(0.05, duration)}" max="${duration}" step="0.01" value="${trimRange.end}" aria-label="Trim out marker" title="OUT marker">
          <input id="previewPosition" class="trim-timeline-input trim-timeline-playhead" type="range" min="${trimRange.start}" max="${trimRange.end}" step="0.01" value="${trimRange.start}" aria-label="Preview playhead" title="Preview playhead">
        </div>
        <div class="trim-inputs">
          ${trimTimeField('trimStart', 'Trim start (IN)', trimRange.start, duration)}
          ${trimTimeField('trimEnd', 'Trim end (OUT)', trimRange.end, duration)}
        </div>
      </div>
    </div>`;
}

function trimTimeField(name, label, value, duration) {
  return `
    <div class="trim-time-input">
      <label for="${name}">${label}</label>
      <div class="trim-number-input">
        <input id="${name}" name="${name}" type="number" min="0" max="${duration}" step="any" value="${formatSecondsInput(value)}" aria-label="${label} in seconds">
        <span aria-hidden="true">s</span>
      </div>
    </div>`;
}

function bindTrackTrimControls(track, duration) {
  const timeline = elements.settingsFields.querySelector('#trimTimeline');
  const startRange = elements.settingsFields.querySelector('#trimStartRange');
  const startInput = elements.settingsFields.querySelector('#trimStart');
  const endRange = elements.settingsFields.querySelector('#trimEndRange');
  const endInput = elements.settingsFields.querySelector('#trimEnd');
  const playButton = elements.settingsFields.querySelector('#previewTrackButton');
  const playhead = elements.settingsFields.querySelector('#previewPosition');
  const minimumLength = Math.min(0.05, duration);

  const updateTimeline = (start, end, position = start) => {
    const toPercent = seconds => duration ? (seconds / duration) * 100 : 0;
    timeline.style.setProperty('--trim-start', `${toPercent(start)}%`);
    timeline.style.setProperty('--trim-end', `${toPercent(end)}%`);
    timeline.style.setProperty('--playhead', `${toPercent(position)}%`);
  };

  const updateTrimControls = changed => {
    let start = startInput.value === '' ? Number(startRange.value) : Number(startInput.value);
    let end = endInput.value === '' ? Number(endRange.value) : Number(endInput.value);
    if (!Number.isFinite(start)) start = Number(startRange.value);
    if (!Number.isFinite(end)) end = Number(endRange.value);

    start = Math.min(duration - minimumLength, Math.max(0, start));
    end = Math.min(duration, Math.max(0, end));
    if (changed === 'start') end = Math.max(end, start + minimumLength);
    else if (changed === 'end') {
      end = Math.max(minimumLength, end);
      start = Math.min(start, Math.max(0, end - minimumLength));
    }
    else if (end < start + minimumLength) end = Math.min(duration, start + minimumLength);

    startInput.value = String(start);
    startRange.value = String(start);
    endInput.value = String(end);
    endRange.value = String(end);
    startRange.max = String(Math.max(0, duration - minimumLength));
    endRange.min = String(start + minimumLength);
    startInput.max = String(Math.max(0, duration - minimumLength));
    endInput.min = String(start + minimumLength);
    playhead.min = String(start);
    playhead.max = String(end);
    playhead.value = String(start);
    updateTimeline(start, end);
    stopTrackPreview(true);
    updatePreviewReadout(0, end - start);
  };

  startRange.addEventListener('input', () => {
    startInput.value = startRange.value;
    updateTrimControls('start');
  });
  startInput.addEventListener('input', () => {
    if (startInput.value !== '') {
      startRange.value = startInput.value;
      updateTrimControls('start');
    }
  });
  startInput.addEventListener('change', () => {
    updateTrimControls('start');
  });
  endRange.addEventListener('input', () => {
    endInput.value = endRange.value;
    updateTrimControls('end');
  });
  endInput.addEventListener('input', () => {
    if (endInput.value !== '') {
      endRange.value = endInput.value;
      updateTrimControls('end');
    }
  });
  endInput.addEventListener('change', () => {
    updateTrimControls('end');
  });

  playhead.addEventListener('input', () => {
    previewSeeking = true;
    updateTimeline(Number(startInput.value), Number(endInput.value), Number(playhead.value));
    updatePreviewReadout(Number(playhead.value) - Number(startInput.value), Number(endInput.value) - Number(startInput.value));
  });
  playhead.addEventListener('change', () => {
    previewSeeking = false;
    if (engine.getPreviewProgress()) {
      engine.seekPreview(Number(playhead.value));
    }
  });

  playButton.addEventListener('click', async () => {
    const currentPreview = engine.getPreviewProgress();
    if (currentPreview) {
      stopTrackPreview(false);
      return;
    }

    const start = Number(startInput.value);
    const end = Number(endInput.value);
    const position = Number(playhead.value) >= end ? start : Number(playhead.value);
    try {
      await engine.playPreview(
        track,
        start,
        end,
        Number(elements.settingsFields.querySelector('#volume').value),
        position
      );
      playButton.textContent = 'Stop preview';
      if (previewProgressTimer !== null) window.clearInterval(previewProgressTimer);
      previewProgressTimer = window.setInterval(updatePreviewProgress, 50);
      updatePreviewProgress();
    } catch (error) {
      toast(error.message, 'error');
    }
  });
}

function updatePreviewProgress() {
  const progress = engine.getPreviewProgress();
  const playButton = elements.settingsFields.querySelector('#previewTrackButton');
  const playhead = elements.settingsFields.querySelector('#previewPosition');
  const timeline = elements.settingsFields.querySelector('#trimTimeline');
  if (!progress) {
    if (previewProgressTimer !== null) window.clearInterval(previewProgressTimer);
    previewProgressTimer = null;
    if (playButton) playButton.textContent = 'Play preview';
    if (playhead) {
      playhead.value = playhead.max;
      const duration = Number(settingsTarget?.duration) || 0;
      timeline.style.setProperty('--playhead', `${duration ? (Number(playhead.max) / duration) * 100 : 0}%`);
      updatePreviewReadout(Number(playhead.max) - Number(playhead.min), Number(playhead.max) - Number(playhead.min));
    }
    return;
  }

  if (!previewSeeking && playhead) {
    playhead.value = String(progress.position);
    const duration = Number(settingsTarget?.duration) || 0;
    timeline.style.setProperty('--playhead', `${duration ? (progress.position / duration) * 100 : 0}%`);
  }
  if (playButton) playButton.textContent = 'Stop preview';
  updatePreviewReadout(progress.elapsed, progress.duration);
}

function updatePreviewReadout(elapsed, duration) {
  const readout = elements.settingsFields.querySelector('#previewTime');
  if (readout) readout.textContent = `${formatTime(elapsed, true)} / ${formatTime(duration, true)}`;
}

function stopTrackPreview(resetPlayhead = false) {
  const progress = engine.getPreviewProgress();
  const playhead = elements.settingsFields.querySelector('#previewPosition');
  const timeline = elements.settingsFields.querySelector('#trimTimeline');
  if (progress && playhead && !resetPlayhead) playhead.value = String(progress.position);
  engine.stopPreview();
  if (previewProgressTimer !== null) window.clearInterval(previewProgressTimer);
  previewProgressTimer = null;
  previewSeeking = false;
  const playButton = elements.settingsFields.querySelector('#previewTrackButton');
  if (playButton) playButton.textContent = 'Play preview';
  if (resetPlayhead && playhead) playhead.value = playhead.min;
  if (playhead) {
    const position = Number(playhead.value);
    const start = Number(playhead.min);
    const end = Number(playhead.max);
    const duration = Number(settingsTarget?.duration) || 0;
    timeline.style.setProperty('--playhead', `${duration ? (position / duration) * 100 : 0}%`);
    updatePreviewReadout(position - start, end - start);
  }
}

function formatTime(seconds, tenths = false) {
  const safeSeconds = Math.max(0, Number(seconds) || 0);
  const wholeSeconds = Math.floor(safeSeconds);
  const hours = Math.floor(wholeSeconds / 3600);
  const minutes = Math.floor((wholeSeconds % 3600) / 60);
  const remainder = String(wholeSeconds % 60).padStart(2, '0');
  const clock = hours
    ? `${hours}:${String(minutes).padStart(2, '0')}:${remainder}`
    : `${minutes}:${remainder}`;
  return tenths ? `${clock}.${Math.floor((safeSeconds % 1) * 10)}` : clock;
}

function formatSecondsInput(seconds) {
  const value = Math.max(0, Number(seconds) || 0);
  return String(Math.floor(value * 1000) / 1000);
}

async function restoreSelectedPad() {
  const saved = await getTrackSettings('selected', 'pad');
  if (!saved.id) return;
  const track = library.pads.find(item => item.id === saved.id);
  if (track) await engine.startPad(track, saved.volume ?? 5);
}

async function openPadSettings() {
  const saved = await getTrackSettings('selected', 'pad');
  settingsTarget = { category: 'pad', settings: saved };
  elements.editTrackDetails.hidden = true;
  elements.settingsTitle.textContent = 'Ambient Pad';
  elements.settingsEyebrow.textContent = 'Press-and-hold pad selector';
  const options = library.pads.map(track => `
    <button class="pad-key-button" type="button" data-pad-id="${escapeHtml(track.id)}" aria-label="Select pad ${escapeHtml(track.key)}" aria-pressed="${saved.id === track.id}">
      ${escapeHtml(track.key)}
    </button>`).join('');
  elements.settingsFields.innerHTML = `
    <div class="field">
      <label>Pad key</label>
      <input id="padId" name="padId" type="hidden" value="${escapeHtml(saved.id || '')}">
      <div class="pad-key-grid" role="group" aria-label="Select ambient pad">
        <button class="pad-key-button" type="button" data-pad-id="" aria-label="Turn pad off" aria-pressed="${!saved.id}">Off</button>
        ${options}
      </div>
    </div>
    ${rangeField('padVolume', 'Pad volume', saved.volume ?? 5, 0, 100, '%')}`;
  bindRangeField('padVolume', '%');
  elements.settingsFields.querySelectorAll('.pad-key-button').forEach(button => {
    button.addEventListener('click', () => {
      elements.settingsFields.querySelector('#padId').value = button.dataset.padId;
      elements.settingsFields.querySelectorAll('.pad-key-button').forEach(option => {
        option.setAttribute('aria-pressed', String(option === button));
      });
    });
  });
  elements.stopFromSettings.hidden = !engine.activePad;
  elements.settingsModal.hidden = false;
}

async function savePadSettings(event) {
  event.preventDefault();
  const form = new FormData(elements.settingsForm);
  const padId = form.get('padId');
  const volume = Number(form.get('padVolume'));
  await saveTrackSettings('selected', 'pad', { id: padId, volume });
  if (!padId) {
    await engine.stopPad(2);
  } else {
    const track = library.pads.find(item => item.id === padId);
    if (track) await engine.startPad(track, volume);
  }
  closeSettings();
  toast(padId ? 'Pad started' : 'Pad stopped');
}

function rangeField(name, label, value, min, max, suffix) {
  return `
    <div class="field">
      <label for="${name}">${label}<strong id="${name}Value">${value}${suffix}</strong></label>
      <div class="range-field-controls">
        <input id="${name}" name="${name}" type="range" min="${min}" max="${max}" step="0.1" value="${value}">
        <input id="${name}Number" class="range-field-number" type="number" min="${min}" max="${max}" step="0.1" value="${value}" inputmode="decimal" aria-label="${label} precise value">
      </div>
    </div>`;
}

function bindRangeField(name, suffix) {
  const range = elements.settingsFields.querySelector(`#${name}`);
  const number = elements.settingsFields.querySelector(`#${name}Number`);
  const value = elements.settingsFields.querySelector(`#${name}Value`);
  const sync = (rawValue, preserveNumber = false) => {
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed)) return;
    const bounded = Math.min(Number(range.max), Math.max(Number(range.min), parsed));
    const normalized = String(Math.round(bounded * 10) / 10);
    range.value = normalized;
    if (!preserveNumber) number.value = normalized;
    value.textContent = `${normalized}${suffix}`;
  };

  range.addEventListener('input', () => sync(range.value));
  number.addEventListener('input', () => {
    if (number.value !== '') sync(number.value, true);
  });
  number.addEventListener('change', () => sync(number.value === '' ? range.value : number.value));
}

function numberField(name, label, value, min, max, suffix) {
  return `<div class="field"><label for="${name}">${label}<strong>${suffix}</strong></label><input id="${name}" name="${name}" type="number" min="${min}" max="${max}" value="${value}"></div>`;
}

function toggleField(name, label, value) {
  return `<div class="field toggle-row"><label for="${name}">${label}</label><input id="${name}" name="${name}" type="checkbox" ${value ? 'checked' : ''}></div>`;
}

async function saveCurrentSettings(event) {
  event.preventDefault();
  if (!settingsTarget) return;
  const form = new FormData(elements.settingsForm);
  const settings = {
    volume: Number(form.get('volume')),
    fadeIn: Number(form.get('fadeIn')),
    fadeOut: Number(form.get('fadeOut')),
    loop: form.get('loop') === 'on'
  };
  const trimRange = engine.getTrimRange({
    trimStart: form.get('trimStart'),
    trimEnd: form.get('trimEnd')
  }, settingsTarget.duration);
  settings.trimStart = trimRange.start;
  settings.trimEnd = trimRange.end;
  if (settingsTarget.category === 'sfx') settings.repeatCount = Number(form.get('repeatCount'));
  await saveTrackSettings(settingsTarget.track.id, settingsTarget.category, settings);
  closeSettings();
  await renderLibrary();
  toast('Settings saved');
}

function closeSettings() {
  stopTrackPreview();
  elements.settingsModal.hidden = true;
  settingsTarget = null;
}

async function openGlobalSettings() {
  settingsTarget = { category: 'global', settings: globalSettings };
  elements.editTrackDetails.hidden = true;
  elements.settingsTitle.textContent = 'Global Audio';
  elements.settingsEyebrow.textContent = 'Playback settings';
  elements.stopFromSettings.hidden = true;
  elements.settingsFields.innerHTML = `
    ${numberField('crossfade', 'Default crossfade', globalSettings.crossfade, 0, 30000, 'ms')}
    ${rangeField('masterVolume', 'Master volume', globalSettings.masterVolume, 0, 100, '%')}
    ${rangeField('duckingStrength', 'Ducking strength', globalSettings.duckingStrength ?? 40, 0, 100, '%')}
    <p class="field-help">Percent of BGM volume reduced while SFX are playing.</p>
    <div class="field install-field">
      <label for="installAppAction">Install as app</label>
      <button id="installAppAction" class="button" type="button">Install app</button>
      <p class="field-help">Add Production Audio to your device for a standalone, app-like window.</p>
    </div>`;
  elements.settingsFields.querySelector('#installAppAction').addEventListener('click', installAsApp);
  ['masterVolume', 'duckingStrength'].forEach(name => bindRangeField(name, '%'));
  elements.settingsModal.hidden = false;
}

function openRadioSettings() {
  settingsTarget = { category: 'radio', settings: globalSettings };
  elements.editTrackDetails.hidden = true;
  elements.settingsTitle.textContent = 'Play on radio';
  elements.settingsEyebrow.textContent = 'Background music effect';
  elements.stopFromSettings.hidden = true;
  elements.settingsFields.innerHTML = `
    ${rangeField('radioBgmVolume', 'BGM level', globalSettings.radioBgmVolume, 0, 100, '%')}
    ${rangeField('radioEffectLevel', 'Radio effect amount', globalSettings.radioEffectLevel, 0, 100, '%')}
    ${rangeField('radioStaticLevel', 'Static / noise', globalSettings.radioStaticLevel, 0, 100, '%')}
    ${rangeField('radioLowpassFrequency', 'Muffle (low-pass)', globalSettings.radioLowpassFrequency, 800, 8000, ' Hz')}
    ${rangeField('radioEqGain', 'Mid EQ', globalSettings.radioEqGain, -6, 6, ' dB')}
    ${rangeField('radioFadeSeconds', 'Fade in / out', globalSettings.radioFadeSeconds, 0, 10, ' s')}
    <p class="field-help">Settings update live while music is playing. The effect fades in and out over the same duration.</p>`;
  const radioFields = ['radioBgmVolume', 'radioEffectLevel', 'radioStaticLevel', 'radioLowpassFrequency', 'radioEqGain', 'radioFadeSeconds'];
  radioFields.forEach(name => {
    const suffix = name === 'radioLowpassFrequency' ? ' Hz' : name === 'radioEqGain' ? ' dB' : name === 'radioFadeSeconds' ? ' s' : '%';
    bindRangeField(name, suffix);
    elements.settingsFields.querySelector(`#${name}`).addEventListener('input', () => {
      radioFields.forEach(field => {
        globalSettings[field] = Number(elements.settingsFields.querySelector(`#${field}`).value);
      });
      engine.setRadioSettings(globalSettings);
    });
    elements.settingsFields.querySelector(`#${name}Number`).addEventListener('input', () => {
      radioFields.forEach(field => {
        const number = elements.settingsFields.querySelector(`#${field}Number`);
        if (number.value !== '') globalSettings[field] = Number(number.value);
      });
      engine.setRadioSettings(globalSettings);
    });
  });
  elements.settingsModal.hidden = false;
}

async function saveRadioSettingsFromForm(event) {
  event.preventDefault();
  const form = new FormData(elements.settingsForm);
  ['radioBgmVolume', 'radioEffectLevel', 'radioStaticLevel', 'radioLowpassFrequency', 'radioEqGain', 'radioFadeSeconds']
    .forEach(name => { globalSettings[name] = Number(form.get(name)); });
  await saveGlobalSettings(globalSettings);
  engine.setRadioSettings(globalSettings);
  closeSettings();
  toast('Radio effect settings saved');
}

async function saveGlobalSettingsFromForm(event) {
  event.preventDefault();
  const form = new FormData(elements.settingsForm);
  globalSettings = {
    ...globalSettings,
    crossfade: Number(form.get('crossfade')),
    masterVolume: Number(form.get('masterVolume')),
    duckingStrength: Number(form.get('duckingStrength'))
  };
  await saveGlobalSettings(globalSettings);
  engine.setGlobalSettings(globalSettings);
  elements.radioEffect.setAttribute('aria-pressed', String(engine.radioEnabled));
  closeSettings();
  toast('Global settings saved');
}

async function installAsApp() {
  if (deferredInstallPrompt) {
    const promptEvent = deferredInstallPrompt;
    deferredInstallPrompt = null;
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === 'accepted') toast('Installing Production Audio');
      else toast('Installation cancelled');
    } catch (error) {
      toast(`Could not start installation: ${error.message}`, 'error');
    }
    return;
  }

  if (window.matchMedia('(display-mode: standalone)').matches) {
    toast('Production Audio is already installed');
    return;
  }

  toast('Use your browser menu and choose Install app or Add to Home Screen');
}

function openOffline() {
  elements.offlineModal.hidden = false;
  refreshOfflineStatus();
}

function closeOffline() {
  elements.offlineModal.hidden = true;
}

function openMediaManager() {
  mediaModalMode = 'manager';
  mediaEditItem = null;
  document.querySelector('#mediaTitle').textContent = 'Media Management';
  elements.newLocalMedia.hidden = false;
  elements.mediaList.hidden = false;
  elements.mediaForm.hidden = true;
  elements.mediaModal.hidden = false;
  elements.mediaList.innerHTML = '<div class="media-empty">Loading library…</div>';
  renderMediaList().catch(error => toast(error.message, 'error'));
}

function openMediaUploadForm() {
  mediaFormMode = 'upload';
  mediaEditItem = null;
  document.querySelector('#mediaTitle').textContent = 'Upload to browser cache';
  elements.mediaForm.reset();
  elements.newLocalMedia.hidden = true;
  elements.mediaCategory.disabled = false;
  elements.mediaFileField.hidden = false;
  elements.mediaFile.required = true;
  elements.saveMediaButton.textContent = 'Upload to cache';
  elements.mediaForm.hidden = false;
  updateMediaFormFields();
  elements.mediaTitleInput.focus();
}

function openMediaEditor(track, fromTrackSettings = false) {
  document.querySelector('#mediaTitle').textContent = `Edit ${track.title}`;
  elements.newLocalMedia.hidden = true;
  if (fromTrackSettings) {
    mediaModalMode = 'editor';
    elements.mediaList.hidden = true;
  }
  mediaEditItem = track;
  mediaFormMode = 'edit';
  elements.mediaCategory.value = track.category;
  elements.mediaCategory.disabled = true;
  elements.mediaFileField.hidden = true;
  elements.mediaFile.required = false;
  elements.mediaTitleInput.value = track.title;
  elements.mediaGroupInput.value = track.group || '';
  elements.mediaColorInput.value = track.color || '#63bda3';
  elements.mediaSceneInput.value = track.sceneLabel || '';
  elements.mediaKeyInput.value = track.key || '';
  elements.saveMediaButton.textContent = 'Save details';
  elements.mediaForm.hidden = false;
  elements.mediaModal.hidden = false;
  updateMediaFormFields();
}

function updateMediaFormFields() {
  const category = elements.mediaCategory.value;
  elements.mediaSceneField.hidden = category !== 'bgm';
  elements.mediaKeyField.hidden = category !== 'pad';
  elements.mediaGroupInput.required = category === 'sfx';
  elements.mediaSceneInput.required = category === 'bgm';
  elements.mediaKeyInput.required = category === 'pad';
  if (category === 'bgm' && mediaFormMode === 'upload' && !elements.mediaSceneInput.value) {
    elements.mediaSceneInput.value = `SCENE ${library.bgm.length + 1}`;
  }
}

function cancelMediaForm() {
  if (mediaModalMode === 'editor') {
    closeMedia();
    return;
  }
  elements.mediaForm.hidden = true;
  mediaFormMode = null;
  mediaEditItem = null;
  elements.newLocalMedia.hidden = false;
  elements.mediaCategory.disabled = false;
}

function closeMedia() {
  elements.mediaModal.hidden = true;
  elements.mediaForm.hidden = true;
  elements.mediaCategory.disabled = false;
  mediaFormMode = null;
  mediaModalMode = null;
  mediaEditItem = null;
}

async function renderMediaList() {
  const items = library.all();
  if (!items.length) {
    elements.mediaList.innerHTML = '<div class="media-empty">No library files are available.</div>';
    return;
  }

  const statuses = await offline.verifyAll(items);
  const cachedById = new Map(statuses.map(result => [result.item.id, result.cached]));
  elements.mediaList.innerHTML = items.map(item => {
    const cached = cachedById.get(item.id);
    const categoryName = item.category === 'bgm' ? 'Background song' : item.category === 'pad' ? 'Pad' : 'Effect';
    const storageState = item.local ? 'Stored in this browser' : cached ? 'Cached in this browser' : 'Hosted · not cached';
    const group = item.group ? ` · ${item.group}` : '';
    const index = item.category === 'bgm' ? library.bgm.indexOf(item) : -1;
    const orderButtons = index < 0 ? '' : `
      <button class="button" type="button" data-media-action="up" data-media-id="${escapeHtml(item.id)}" aria-label="Move ${escapeHtml(item.title)} up" ${index === 0 ? 'disabled' : ''}>↑</button>
      <button class="button" type="button" data-media-action="down" data-media-id="${escapeHtml(item.id)}" aria-label="Move ${escapeHtml(item.title)} down" ${index === library.bgm.length - 1 ? 'disabled' : ''}>↓</button>`;
    const storageButton = item.local
      ? `<button class="button danger" type="button" data-media-action="remove" data-media-id="${escapeHtml(item.id)}">Remove</button>`
      : `<button class="button" type="button" data-media-action="unlink" data-media-id="${escapeHtml(item.id)}" ${cached ? '' : 'disabled'}>Unlink cache</button>`;
    return `
      <div class="media-item">
        <div>
          <span class="media-item-title">${escapeHtml(item.title)}</span>
          <span class="media-item-meta">${escapeHtml(categoryName + group)} · ${escapeHtml(storageState)}</span>
        </div>
        <div class="media-item-actions">
          ${orderButtons}
          <button class="button" type="button" data-media-action="edit" data-media-id="${escapeHtml(item.id)}">Edit</button>
          ${storageButton}
        </div>
      </div>`;
  }).join('');
}

async function handleMediaListAction(event) {
  const button = event.target.closest('button[data-media-action]');
  if (!button) return;
  const item = library.all().find(track => track.id === button.dataset.mediaId);
  if (!item) return;

  try {
    const action = button.dataset.mediaAction;
    if (action === 'edit') {
      openMediaEditor(item);
    } else if (action === 'up' || action === 'down') {
      await moveBgmItem(item, action === 'up' ? -1 : 1);
    } else if (action === 'unlink') {
      if (!confirm(`Unlink the cached copy of "${item.title}" from this browser? The hosted original will not be deleted.`)) return;
      const removed = await offline.unlink(item);
      toast(removed ? 'Cached copy unlinked; hosted original is unchanged' : 'No cached copy was found');
      await renderMediaList();
      await refreshOfflineStatus();
    } else if (action === 'remove') {
      await removeLocalMediaItem(item);
    }
  } catch (error) {
    toast(error.message, 'error');
  }
}

async function moveBgmItem(item, direction) {
  const from = library.bgm.indexOf(item);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= library.bgm.length) return;
  const nextOrder = [...library.bgm];
  nextOrder.splice(from, 1);
  nextOrder.splice(to, 0, item);
  await saveBgmOrder(nextOrder);
  library.bgm.splice(0, library.bgm.length, ...nextOrder);
  library.bgm.forEach((track, sortOrder) => { track.sortOrder = sortOrder; });
  await renderLibrary();
  await renderMediaList();
}

function localMediaRecord(item) {
  const record = {
    id: item.id,
    title: item.title,
    category: item.category,
    fileName: item.fileName || item.file,
    blob: item.blob
  };
  ['group', 'color', 'sceneLabel', 'key', 'sortOrder'].forEach(key => {
    if (item[key] !== undefined) record[key] = item[key];
  });
  return record;
}

async function saveMediaForm(event) {
  event.preventDefault();
  const form = new FormData(elements.mediaForm);
  const title = String(form.get('title') || '').trim();
  const group = String(form.get('group') || '').trim();
  const color = String(form.get('color') || '#63bda3');
  const category = mediaFormMode === 'edit' ? mediaEditItem?.category : elements.mediaCategory.value;
  const sceneLabel = String(form.get('sceneLabel') || '').trim();
  const key = String(form.get('key') || '').trim();

  try {
    if (!title) throw new Error('Enter a display name');
    if (category === 'sfx' && !group) throw new Error('Enter a group for this effect');
    if (category === 'bgm' && !sceneLabel) throw new Error('Enter a scene label');
    if (category === 'pad' && !key) throw new Error('Enter the pad key');

    if (mediaFormMode === 'edit' && mediaEditItem) {
      const item = mediaEditItem;
      const metadata = { title, group, color };
      if (item.category === 'bgm') metadata.sceneLabel = sceneLabel;
      if (item.category === 'pad') metadata.key = key;

      if (item.local) {
        await saveLocalMedia({ ...localMediaRecord(item), ...metadata });
      } else {
        await saveLibraryOverride(item.id, metadata);
      }

      await reloadLibraryViews();
      const updatedItem = library.all().find(track => track.id === item.id);
      if (settingsTarget?.track?.id === item.id) settingsTarget.track = updatedItem;
      if (mediaModalMode === 'editor') closeMedia();
      else cancelMediaForm();
      toast('Media details saved in this browser');
      return;
    }

    const file = elements.mediaFile.files[0];
    if (!file) throw new Error('Choose an audio file to upload');
    const id = `local-${category}-${crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
    const sortOrder = category === 'bgm'
      ? Math.max(-1, ...library.bgm.map(track => Number(track.sortOrder) || 0)) + 1
      : undefined;
    const localItem = {
      id,
      category,
      title,
      group,
      color,
      fileName: file.name,
      blob: file
    };
    if (category === 'bgm') {
      localItem.sortOrder = sortOrder;
      localItem.sceneLabel = sceneLabel;
    }
    if (category === 'pad') localItem.key = key;

    await saveLocalMedia(localItem);
    await reloadLibraryViews();
    elements.mediaForm.reset();
    elements.mediaForm.hidden = true;
    mediaFormMode = null;
    elements.newLocalMedia.hidden = false;
    toast('Audio uploaded to this browser’s cache only');
  } catch (error) {
    toast(error.message || 'Could not save media', 'error');
  }
}

async function removeLocalMediaItem(item) {
  if (!confirm(`Remove "${item.title}" from this browser? This does not affect hosted files.`)) return;
  if (engine.activeBgm?.id === item.id) await engine.stopBgm(0);
  if (engine.activeSfx.has(item.id)) await engine.stopSfx(item.id, 0);
  if (engine.activePad?.id === item.id) await engine.stopPad(0);
  if (item.category === 'pad') {
    const selectedPad = await getTrackSettings('selected', 'pad');
    if (selectedPad.id === item.id) {
      await saveTrackSettings('selected', 'pad', { id: '', volume: selectedPad.volume ?? 5 });
    }
  }
  await deleteLocalMedia(item.id);
  await reloadLibraryViews();
  toast('Uploaded media removed from this browser');
}

async function reloadLibraryViews() {
  await library.load();
  engine.releaseUnusedBuffers(library.all().map(item => item.fileUrl));
  await renderLibrary();
  await refreshOfflineStatus();
  if (mediaModalMode === 'manager') await renderMediaList();
}

async function downloadCategory(category) {
  let items = library.all();
  if (category === 'bgm') items = library.bgm;
  if (category === 'sfx') items = library.sfx;
  if (!items.length) {
    toast('No files are listed for this category');
    return;
  }

  elements.downloadProgress.style.width = '0%';
  elements.offlineStatus.textContent = 'Preparing download…';
  try {
    await offline.download(items, (completed, total, item) => {
      elements.downloadProgress.style.width = `${(completed / total) * 100}%`;
      elements.offlineStatus.textContent = `Cached ${completed} of ${total}: ${item.title}`;
    });
    toast(`Downloaded ${items.length} audio file${items.length === 1 ? '' : 's'}`);
  } catch (error) {
    toast(error.message, 'error');
  }
  await refreshOfflineStatus();
}

async function clearCachedAudio() {
  if (!confirm('Clear all downloaded audio files?')) return;
  await offline.clearAudio();
  toast('Cached audio cleared');
  await refreshOfflineStatus();
}

async function clearApplicationCache() {
  if (!confirm('Clear the application cache and reload?')) return;
  await offline.clearApp();
  toast('Application cache cleared');
  window.location.reload();
}

async function refreshOfflineStatus() {
  if (!library.all().length) {
    elements.offlineStatus.textContent = 'No audio files listed';
    elements.offlineList.innerHTML = '';
  } else {
    const results = await offline.verifyAll();
    const cached = results.filter(result => result.cached).length;
    elements.offlineStatus.textContent = `${cached} of ${results.length} files verified in cache`;
    elements.offlineList.innerHTML = results.map(({ item, cached }) => `
      <div class="offline-item">
        <span>${escapeHtml(item.title)}</span>
        <span class="offline-item-state ${cached ? 'cached' : 'missing'}">${cached ? 'Cached' : 'Missing'}</span>
      </div>`).join('');
  }

  try {
    const size = await offline.getCachedSize();
    elements.cachedSize.textContent = formatBytes(size);
  } catch (_) { elements.cachedSize.textContent = 'Unavailable'; }

  try {
    const estimate = await offline.getStorageEstimate();
    if (estimate) elements.storageAvailable.textContent = `${formatBytes(estimate.usage)} used / ${formatBytes(estimate.quota)} quota`;
  } catch (_) { elements.storageAvailable.textContent = 'Browser-dependent'; }
}

function escapeHtml(value) {
  const element = document.createElement('span');
  element.textContent = String(value);
  return element.innerHTML;
}

init();
