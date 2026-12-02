import { AudioEngine } from './audio-engine.js';
import { AudioLibrary } from './audio-library.js';
import { OfflineManager, formatBytes } from './offline-manager.js';
import { getTrackSettings, saveTrackSettings, getGlobalSettings, saveGlobalSettings } from './settings.js';

const elements = {
  enableAudio: document.querySelector('#enableAudioButton'),
  connectionStatus: document.querySelector('#connectionStatus'),
  brandMark: document.querySelector('.brand-mark'),
  bgmList: document.querySelector('#bgmList'),
  sfxGrid: document.querySelector('#sfxGrid'),
  activeSfxCount: document.querySelector('#activeSfxCount'),
  previousBgm: document.querySelector('#previousBgmButton'),
  stopBgm: document.querySelector('#stopBgmButton'),
  nextBgm: document.querySelector('#nextBgmButton'),
  settingsModal: document.querySelector('#settingsModal'),
  settingsTitle: document.querySelector('#settingsTitle'),
  settingsEyebrow: document.querySelector('#settingsEyebrow'),
  settingsFields: document.querySelector('#settingsFields'),
  settingsForm: document.querySelector('#settingsForm'),
  stopFromSettings: document.querySelector('#stopFromSettingsButton'),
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
  toastRegion: document.querySelector('#toastRegion')
};

const library = new AudioLibrary();
let globalSettings = await getGlobalSettings();
const engine = new AudioEngine(globalSettings);
const offline = new OfflineManager(library);
let settingsTarget = null;
let suppressClick = false;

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

async function init() {
  updateConnectionStatus();
  window.addEventListener('online', updateConnectionStatus);
  window.addEventListener('offline', updateConnectionStatus);

  if ('serviceWorker' in navigator) {
    try { await navigator.serviceWorker.register('./service-worker.js'); }
    catch (error) { toast(`Offline setup failed: ${error.message}`, 'error'); }
  }

  try {
    await library.load();
    await renderLibrary();
    engine.preloadBgm(library.bgm).catch(() => {});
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
    for (const track of library.bgm) {
      const settings = await getTrackSettings(track.id, 'bgm');
      const card = document.createElement('div');
      card.className = 'bgm-card';
      card.dataset.trackId = track.id;
      card.setAttribute('role', 'listitem');
      const sceneNumber = Number(String(track.id).match(/(\d+)$/)?.[1] ?? 0);
      card.innerHTML = `
        <div class="track-playback" role="button" tabindex="0" aria-label="Play or stop ${escapeHtml(track.title)}">
          <span class="scene-number">SCENE ${sceneNumber}</span>
          <span class="track-name">${escapeHtml(track.title)}</span>
        </div>
        <button class="track-meta" type="button" aria-label="Open settings for ${escapeHtml(track.title)}">
          <span>${settings.loop ? 'LOOP' : 'ONE SHOT'} · ${settings.volume}%</span>
          <span class="play-indicator"></span>
        </button>`;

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
        <span class="sfx-color-bar" aria-hidden="true"></span>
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
}

function bindControls() {
  elements.enableAudio.addEventListener('click', async () => {
    try {
      await engine.ensureContext();
      elements.enableAudio.textContent = 'Audio Enabled';
      elements.enableAudio.disabled = true;
      toast('Audio output enabled');
    } catch (error) { toast(error.message, 'error'); }
  });

  elements.previousBgm.addEventListener('click', () => playAdjacentBgm(-1));
  elements.nextBgm.addEventListener('click', () => playAdjacentBgm(1));
  elements.stopBgm.addEventListener('click', () => engine.stopBgm().catch(error => toast(error.message, 'error')));

  elements.settingsForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (settingsTarget?.category === 'global') await saveGlobalSettingsFromForm(event);
    else if (settingsTarget?.category === 'pad') await savePadSettings(event);
    else await saveCurrentSettings(event);
  });
  document.querySelectorAll('[data-close-modal]').forEach(button => button.addEventListener('click', closeSettings));
  document.querySelectorAll('[data-close-offline]').forEach(button => button.addEventListener('click', closeOffline));
  elements.globalSettings.addEventListener('click', openGlobalSettings);
  elements.offlineButton.addEventListener('click', openOffline);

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

  engine.onBgmChanged = id => {
    document.querySelectorAll('.bgm-card').forEach(card => card.classList.toggle('active', card.dataset.trackId === id));
  };
  engine.onSfxChanged = activeMap => {
    document.querySelectorAll('.sfx-button').forEach(button => {
      const active = activeMap.has(button.dataset.trackId);
      button.classList.toggle('active', active);
      const state = button.querySelector('.sfx-state');
      if (state) state.textContent = active ? 'PLAYING' : 'STOPPED';
    });
    elements.activeSfxCount.textContent = `${activeMap.size} playing`;
  };

  elements.stopFromSettings.addEventListener('click', async () => {
    if (!settingsTarget) return;
    if (settingsTarget.category === 'bgm') await engine.stopBgm(settingsTarget.settings.fadeOut);
    else if (settingsTarget.category === 'pad') {
      await engine.stopPad(2);
      await saveTrackSettings('selected', 'pad', { id: '', volume: settingsTarget.settings.volume ?? 5 });
    }
    else await engine.stopSfx(settingsTarget.track.id, settingsTarget.settings.fadeOut);
  });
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
  const settings = await getTrackSettings(track.id, category);
  settingsTarget = { track, category, settings };
  elements.settingsTitle.textContent = track.title;
  elements.settingsEyebrow.textContent = category === 'bgm' ? 'Background music settings' : 'Sound effect settings';
  elements.stopFromSettings.hidden = category === 'bgm' ? !engine.activeBgm || engine.activeBgm.id !== track.id : !engine.activeSfx.has(track.id);
  elements.settingsFields.innerHTML = category === 'bgm'
    ? bgmSettingsMarkup(settings)
    : sfxSettingsMarkup(settings);
  elements.settingsModal.hidden = false;
}

function bgmSettingsMarkup(settings) {
  return `
    ${rangeField('volume', 'Volume', settings.volume, 0, 100, '%')}
    ${numberField('fadeIn', 'Fade in', settings.fadeIn, 0, 60000, 'ms')}
    ${numberField('fadeOut', 'Fade out', settings.fadeOut, 0, 60000, 'ms')}
    ${toggleField('loop', 'Loop track', settings.loop)}`;
}

function sfxSettingsMarkup(settings) {
  return `
    ${rangeField('volume', 'Volume', settings.volume, 0, 100, '%')}
    ${numberField('fadeIn', 'Fade in', settings.fadeIn, 0, 60000, 'ms')}
    ${numberField('fadeOut', 'Fade out', settings.fadeOut, 0, 60000, 'ms')}
    ${toggleField('loop', 'Loop continuously', settings.loop)}
    ${numberField('repeatCount', 'Repeat count (total plays)', settings.repeatCount, 1, 99, 'plays')}`;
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
  return `<div class="field"><label for="${name}">${label}<strong id="${name}Value">${value}${suffix}</strong></label><input id="${name}" name="${name}" type="range" min="${min}" max="${max}" value="${value}"></div>`;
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
  if (settingsTarget.category === 'sfx') settings.repeatCount = Number(form.get('repeatCount'));
  await saveTrackSettings(settingsTarget.track.id, settingsTarget.category, settings);
  closeSettings();
  await renderLibrary();
  toast('Settings saved');
}

function closeSettings() {
  elements.settingsModal.hidden = true;
  settingsTarget = null;
}

async function openGlobalSettings() {
  settingsTarget = { category: 'global', settings: globalSettings };
  elements.settingsTitle.textContent = 'Global Audio';
  elements.settingsEyebrow.textContent = 'Playback settings';
  elements.stopFromSettings.hidden = true;
  elements.settingsFields.innerHTML = `
    ${numberField('crossfade', 'Default crossfade', globalSettings.crossfade, 0, 30000, 'ms')}
    ${rangeField('masterVolume', 'Master volume', globalSettings.masterVolume, 0, 100, '%')}`;
  elements.settingsModal.hidden = false;
}

async function saveGlobalSettingsFromForm(event) {
  event.preventDefault();
  const form = new FormData(elements.settingsForm);
  globalSettings = { crossfade: Number(form.get('crossfade')), masterVolume: Number(form.get('masterVolume')) };
  await saveGlobalSettings(globalSettings);
  engine.setGlobalSettings(globalSettings);
  closeSettings();
  toast('Global settings saved');
}

function openOffline() {
  elements.offlineModal.hidden = false;
  refreshOfflineStatus();
}

function closeOffline() {
  elements.offlineModal.hidden = true;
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
