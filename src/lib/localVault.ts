import type { ChatMessage } from '../types/rusty';

const DB_NAME = 'ad-rusty-local-vault';
const DB_VERSION = 2;
const STORE_MESSAGES = 'messages';
const MAX_VAULT_MESSAGES = 60;
const MAX_INLINE_DATA_CHARS = 220_000; // Strip >220 KB inline base64/E2EE blobs so IndexedDB stays <2 MB

interface StoredVaultRecord extends ChatMessage {
  _scopeId?: string;
}

let cachedDbPromise: Promise<IDBDatabase | null> | null = null;

function openVault(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (cachedDbPromise) return cachedDbPromise;
  cachedDbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_MESSAGES)) {
          db.createObjectStore(STORE_MESSAGES, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => {
          cachedDbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        cachedDbPromise = null;
        resolve(null);
      };
    } catch {
      cachedDbPromise = null;
      resolve(null);
    }
  });
  return cachedDbPromise;
}

function sanitizeMessageForVault(message: ChatMessage): ChatMessage {
  let next: ChatMessage = message;
  if (next.envelope && typeof next.envelope.ct === 'string' && next.envelope.ct.length > MAX_INLINE_DATA_CHARS) {
    const { envelope: _omitEnv, ...rest } = next;
    next = { ...rest, encrypted: false };
  }
  if (next.attachment) {
    const att = next.attachment;
    const hugeDataUrl = typeof att.dataUrl === 'string' && att.dataUrl.length > MAX_INLINE_DATA_CHARS;
    const hugeThumb =
      typeof (att as { thumbnailDataUrl?: string }).thumbnailDataUrl === 'string' &&
      (att as { thumbnailDataUrl?: string }).thumbnailDataUrl!.length > 90_000;
    if (hugeDataUrl || hugeThumb) {
      next = {
        ...next,
        attachment: {
          ...att,
          ...(hugeDataUrl ? { dataUrl: '' } : {}),
          ...(hugeThumb ? { thumbnailDataUrl: undefined } : {}),
        },
      };
    }
  }
  return next;
}

function isOversizedLegacyRecord(rec: StoredVaultRecord): boolean {
  if (rec.envelope && typeof rec.envelope.ct === 'string' && rec.envelope.ct.length > 350_000) {
    return true;
  }
  if (rec.attachment && typeof rec.attachment.dataUrl === 'string' && rec.attachment.dataUrl.length > 350_000) {
    return true;
  }
  return false;
}

export async function saveLocalMessage(message: ChatMessage, scopeId?: string): Promise<void> {
  const db = await openVault();
  if (!db) return;
  const slim = sanitizeMessageForVault(message);
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_MESSAGES, 'readwrite');
      const record: StoredVaultRecord = scopeId ? { ...slim, _scopeId: scopeId } : { ...slim };
      tx.objectStore(STORE_MESSAGES).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Memory-safe cursor loader: NEVER calls store.getAll() on potentially bloated legacy IndexedDB stores.
 * Streams records via cursor, keeps only the newest 60 clean records for the active scope, and
 * auto-prunes oversized legacy base64/E2EE blobs in the background to keep RAM & disk tiny.
 */
export async function loadLocalMessages(scopeId?: string): Promise<ChatMessage[]> {
  const db = await openVault();
  if (!db) return [];
  return new Promise((resolve) => {
    const matched: StoredVaultRecord[] = [];
    const idsToDelete: string[] = [];
    let scanned = 0;
    try {
      const tx = db.transaction(STORE_MESSAGES, 'readonly');
      const store = tx.objectStore(STORE_MESSAGES);
      const req = store.openCursor(null, 'prev');
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          matched.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
          if (matched.length > MAX_VAULT_MESSAGES) {
            const overflow = matched.slice(0, matched.length - MAX_VAULT_MESSAGES);
            for (const old of overflow) {
              if (old.id) idsToDelete.push(old.id);
            }
          }
          const finalList = matched.slice(-MAX_VAULT_MESSAGES).map((rec) => {
            const { _scopeId: _omit, ...msg } = rec;
            return sanitizeMessageForVault(msg);
          });
          if (idsToDelete.length > 0) {
            void deleteLocalMessages(idsToDelete);
          }
          resolve(finalList);
          return;
        }
        scanned += 1;
        const rec = cursor.value as StoredVaultRecord;
        if (isOversizedLegacyRecord(rec)) {
          if (rec?.id) idsToDelete.push(rec.id);
        } else {
          const belongs = scopeId ? rec._scopeId === scopeId : !rec._scopeId;
          if (belongs) {
            matched.push(rec);
          } else if (scanned > 160 && rec?.id) {
            idsToDelete.push(rec.id);
          }
        }
        if (scanned >= 240) {
          matched.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
          if (idsToDelete.length > 0) {
            void deleteLocalMessages(idsToDelete);
          }
          resolve(
            matched.slice(-MAX_VAULT_MESSAGES).map((r) => {
              const { _scopeId: _omit, ...msg } = r;
              return sanitizeMessageForVault(msg);
            })
          );
          return;
        }
        cursor.continue();
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function deleteLocalMessages(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await openVault();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_MESSAGES, 'readwrite');
      const store = tx.objectStore(STORE_MESSAGES);
      for (const id of ids) {
        store.delete(id);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearLocalMessages(scopeId?: string): Promise<void> {
  const db = await openVault();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_MESSAGES, 'readwrite');
      const store = tx.objectStore(STORE_MESSAGES);
      if (!scopeId) {
        store.clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        return;
      }
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        const item = cursor.value as StoredVaultRecord;
        if (item._scopeId === scopeId) {
          cursor.delete();
        }
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
