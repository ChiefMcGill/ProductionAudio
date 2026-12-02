import { getLibraryOverrides, listLocalMedia } from './local-media-store.js';

export class AudioLibrary {
  constructor(manifestUrl = './audio-library.json') {
    this.manifestUrl = manifestUrl;
    this.bgm = [];
    this.sfx = [];
    this.pads = [];
    this.localObjectUrls = [];
  }

  async load() {
    this.dispose();
    const response = await fetch(this.manifestUrl, { cache: 'no-store' });
    if (!response.ok) throw new Error(`Could not load library (${response.status})`);
    const manifest = await response.json();
    if (!manifest || !Array.isArray(manifest.bgm) || !Array.isArray(manifest.sfx)) {
      throw new Error('audio-library.json must contain bgm and sfx arrays');
    }

    const manifestUrl = new URL(this.manifestUrl, window.location.href);
    const [overrides, localMedia] = await Promise.all([
      getLibraryOverrides(),
      listLocalMedia()
    ]);
    this.bgm = this.normalize(manifest.bgm, 'bgm', manifestUrl, overrides);
    this.sfx = this.normalize(manifest.sfx, 'sfx', manifestUrl, overrides);
    this.pads = this.normalize(Array.isArray(manifest.pads) ? manifest.pads : [], 'pad', manifestUrl, overrides);

    for (const media of localMedia) {
      const track = {
        ...media,
        category: media.category,
        file: media.fileName,
        fileUrl: URL.createObjectURL(media.blob),
        local: true
      };
      this.localObjectUrls.push(track.fileUrl);
      if (media.category === 'bgm') this.bgm.push(track);
      else if (media.category === 'sfx') this.sfx.push(track);
      else if (media.category === 'pad') this.pads.push(track);
    }

    this.bgm.sort((a, b) => a.sortOrder - b.sortOrder);
    return this;
  }

  normalize(items, category, manifestUrl, overrides) {
    return items.map((item, index) => {
      if (!item.id || !item.title || !item.file) {
        throw new Error(`Invalid ${category} entry at index ${index}`);
      }
      const encodedFile = item.file.split('/').map(encodeURIComponent).join('/');
      const resolvedFile = new URL(encodedFile, manifestUrl).href;
      const metadata = overrides.get(item.id) || {};
      return {
        ...item,
        ...metadata,
        category,
        fileUrl: resolvedFile,
        sortOrder: category === 'bgm' ? (metadata.sortOrder ?? index) : undefined,
        sceneLabel: category === 'bgm' ? (metadata.sceneLabel ?? `SCENE ${index + 1}`) : item.sceneLabel
      };
    });
  }

  dispose() {
    for (const url of this.localObjectUrls) URL.revokeObjectURL(url);
    this.localObjectUrls = [];
  }

  all() {
    return [...this.bgm, ...this.sfx, ...this.pads];
  }
}
