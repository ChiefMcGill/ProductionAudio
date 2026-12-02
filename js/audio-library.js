export class AudioLibrary {
  constructor(manifestUrl = './audio-library.json') {
    this.manifestUrl = manifestUrl;
    this.bgm = [];
    this.sfx = [];
  }

  async load() {
    const response = await fetch(this.manifestUrl, { cache: 'no-store' });
    if (!response.ok) throw new Error(`Could not load library (${response.status})`);
    const manifest = await response.json();
    if (!manifest || !Array.isArray(manifest.bgm) || !Array.isArray(manifest.sfx)) {
      throw new Error('audio-library.json must contain bgm and sfx arrays');
    }

    const manifestUrl = new URL(this.manifestUrl, window.location.href);
    this.bgm = this.normalize(manifest.bgm, 'bgm', manifestUrl);
    this.sfx = this.normalize(manifest.sfx, 'sfx', manifestUrl);
    this.pads = this.normalize(Array.isArray(manifest.pads) ? manifest.pads : [], 'pad', manifestUrl);
    return this;
  }

  normalize(items, category, manifestUrl) {
    return items.map((item, index) => {
      if (!item.id || !item.title || !item.file) {
        throw new Error(`Invalid ${category} entry at index ${index}`);
      }
      const encodedFile = item.file.split('/').map(encodeURIComponent).join('/');
      const resolvedFile = new URL(encodedFile, manifestUrl).href;
      return { ...item, category, fileUrl: resolvedFile };
    });
  }

  all() {
    return [...this.bgm, ...this.sfx, ...this.pads];
  }
}
