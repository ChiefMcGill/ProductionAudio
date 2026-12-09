const DB_NAME = 'production-audio-settings';
const DB_VERSION = 1;

export const defaultBgmSettings = Object.freeze({
  volume: 50,
  fadeIn: 1500,
  fadeOut: 2000,
  loop: true,
  trimStart: 0,
  trimEnd: null
});

export const defaultSfxSettings = Object.freeze({
  volume: 100,
  fadeIn: 0,
  fadeOut: 300,
  loop: false,
  repeatCount: 1,
  trimStart: null,
  trimEnd: null
});

export const defaultRadioSettings = Object.freeze({
  radioEnabled: false,
  radioBgmVolume: 50,
  radioEffectLevel: 50,
  radioStaticLevel: 12,
  radioLowpassFrequency: 3000,
  radioEqGain: 2,
  radioFadeSeconds: 3
});

export const defaultGlobalSettings = Object.freeze({
  crossfade: 2500,
  masterVolume: 100,
  padsMasterVolume: 100,
  effectsMasterVolume: 100,
  bgmMasterVolume: 100,
  duckingStrength: 40,
  ...defaultRadioSettings
});

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains('settings')) {
        database.createObjectStore('settings', { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readSetting(id) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('settings', 'readonly');
    const request = transaction.objectStore('settings').get(id);
    request.onsuccess = () => resolve(request.result?.value);
    request.onerror = () => reject(request.error);
  });
}

async function writeSetting(id, value) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('settings', 'readwrite');
    transaction.objectStore('settings').put({ id, value });
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}

export async function getTrackSettings(id, category) {
  const fallback = category === 'bgm' ? defaultBgmSettings : defaultSfxSettings;
  const saved = await readSetting(`${category}:${id}`);
  return { ...fallback, ...(saved || {}) };
}

export async function saveTrackSettings(id, category, settings) {
  await writeSetting(`${category}:${id}`, settings);
}

export async function getGlobalSettings() {
  const saved = await readSetting('global');
  return { ...defaultGlobalSettings, ...(saved || {}) };
}

export async function saveGlobalSettings(settings) {
  await writeSetting('global', settings);
}
