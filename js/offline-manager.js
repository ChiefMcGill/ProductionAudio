const AUDIO_CACHE = 'production-audio-files-v1';

export class OfflineManager {
  constructor(library) {
    this.library = library;
  }

  async verifyItem(item) {
    if (item.local) return true;
    if (!('caches' in window)) return false;
    const cache = await caches.open(AUDIO_CACHE);
    const match = await cache.match(item.fileUrl);
    return Boolean(match);
  }

  async verifyAll(items = this.library.all()) {
    return Promise.all(items.map(async item => ({
      item,
      cached: await this.verifyItem(item)
    })));
  }

  async download(items, onProgress) {
    if (!('caches' in window)) throw new Error('Cache storage is not supported by this browser');
    const cache = await caches.open(AUDIO_CACHE);
    let completed = 0;

    for (const item of items) {
      try {
        if (item.local) continue;
        const response = await fetch(item.fileUrl, { cache: 'reload' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        await cache.put(item.fileUrl, response.clone());
      } catch (error) {
        throw new Error(`Failed to cache ${item.title}: ${error.message}`);
      } finally {
        completed += 1;
        onProgress?.(completed, items.length, item);
      }
    }

    return items.length;
  }

  async unlink(item) {
    if (item.local || !('caches' in window)) return false;
    const cache = await caches.open(AUDIO_CACHE);
    return cache.delete(item.fileUrl);
  }

  async clearAudio() {
    return caches.delete(AUDIO_CACHE);
  }

  async clearApp() {
    const keys = await caches.keys();
    const appCaches = keys.filter(key => key.startsWith('production-audio-app-v'));
    return Promise.all(appCaches.map(key => caches.delete(key)));
  }

  async getCachedSize() {
    if (!('caches' in window)) return 0;
    const cache = await caches.open(AUDIO_CACHE);
    const keys = await cache.keys();
    let bytes = 0;
    for (const request of keys) {
      const response = await cache.match(request);
      const length = response?.headers.get('content-length');
      if (length) bytes += Number(length);
    }
    return bytes;
  }

  async getStorageEstimate() {
    if (!navigator.storage?.estimate) return null;
    return navigator.storage.estimate();
  }
}

export function formatBytes(bytes) {
  if (!bytes) return '0 MB';
  const units = ['B', 'KB', 'MB', 'GB'];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / (1024 ** index)).toFixed(index > 1 ? 1 : 0)} ${units[index]}`;
}
