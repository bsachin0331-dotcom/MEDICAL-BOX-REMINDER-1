import type { AlarmSoundSlot } from '../types/medicine';

const DB_NAME = 'smart_med_custom_audio_db';
const STORE_NAME = 'custom_sounds';
const DB_VERSION = 1;

export interface StoredCustomAudio {
  slot: AlarmSoundSlot;
  fileName: string;
  mimeType: string;
  blob: Blob;
  savedAtMs: number;
}

function openAudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'slot' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Unable to open audio store.'));
  });
}

export async function saveCustomAudioFile(slot: AlarmSoundSlot, file: File): Promise<StoredCustomAudio> {
  const db = await openAudioDb();
  const record: StoredCustomAudio = {
    slot,
    fileName: file.name.slice(0, 120),
    mimeType: file.type || 'audio/mpeg',
    blob: file,
    savedAtMs: Date.now(),
  };

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve(record);
    tx.onerror = () => reject(tx.error || new Error('Failed to save custom audio file.'));
  });
}

export async function getCustomAudioFile(slot: AlarmSoundSlot): Promise<StoredCustomAudio | null> {
  try {
    const db = await openAudioDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(slot);
      req.onsuccess = () => resolve((req.result as StoredCustomAudio | undefined) ?? null);
      req.onerror = () => reject(req.error || new Error('Failed to load custom audio file.'));
    });
  } catch {
    return null;
  }
}

export async function deleteCustomAudioFile(slot: AlarmSoundSlot): Promise<void> {
  try {
    const db = await openAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(slot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to delete custom audio file.'));
    });
  } catch {
    // Ignore cleanup errors
  }
}
