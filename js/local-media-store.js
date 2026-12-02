const DB_NAME = 'production-audio-library';
const DB_VERSION = 1;

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains('media')) {
        database.createObjectStore('media', { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains('overrides')) {
        database.createObjectStore('overrides', { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readAll(storeName) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = database.transaction(storeName, 'readonly').objectStore(storeName).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function listLocalMedia() {
  return readAll('media');
}

export async function saveLocalMedia(item) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('media', 'readwrite');
    transaction.objectStore('media').put(item);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error('Could not save local media'));
  });
}

export async function deleteLocalMedia(id) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('media', 'readwrite');
    transaction.objectStore('media').delete(id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error('Could not remove local media'));
  });
}

export async function getLibraryOverrides() {
  const entries = await readAll('overrides');
  return new Map(entries.map(entry => [entry.id, entry.metadata]));
}

export async function saveLibraryOverride(id, metadata) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('overrides', 'readwrite');
    const store = transaction.objectStore('overrides');
    const request = store.get(id);
    request.onsuccess = () => {
      store.put({ id, metadata: { ...(request.result?.metadata || {}), ...metadata } });
    };
    request.onerror = () => reject(request.error);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error('Could not save media details'));
  });
}

export async function saveBgmOrder(items) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(['media', 'overrides'], 'readwrite');
    const localStore = transaction.objectStore('media');
    const overrideStore = transaction.objectStore('overrides');

    items.forEach((item, sortOrder) => {
      const store = item.local ? localStore : overrideStore;
      const request = store.get(item.id);
      request.onsuccess = () => {
        if (item.local) {
          store.put({ ...request.result, sortOrder });
        } else {
          const current = request.result;
          overrideStore.put({
            id: item.id,
            metadata: { ...(current?.metadata || {}), sortOrder }
          });
        }
      };
      request.onerror = () => reject(request.error);
    });

    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error('Could not save scene order'));
  });
}
