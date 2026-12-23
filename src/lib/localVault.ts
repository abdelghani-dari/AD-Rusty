import type { ChatMessage } from '../types/rusty';

const DB_NAME = 'ad-rusty-local-vault';
const DB_VERSION = 2;
const STORE_MESSAGES = 'messages';

interface StoredVaultRecord extends ChatMessage {
  _scopeId?: string;
}

function openVault(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_MESSAGES)) {
          db.createObjectStore(STORE_MESSAGES, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveLocalMessage(message: ChatMessage, scopeId?: string): Promise<void> {
  const db = await openVault();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_MESSAGES, 'readwrite');
      const record: StoredVaultRecord = scopeId ? { ...message, _scopeId: scopeId } : { ...message };
      tx.objectStore(STORE_MESSAGES).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadLocalMessages(scopeId?: string): Promise<ChatMessage[]> {
  const db = await openVault();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_MESSAGES, 'readonly');
      const req = tx.objectStore(STORE_MESSAGES).getAll();
      req.onsuccess = () => {
        const all = (req.result as StoredVaultRecord[]) || [];
        const filtered = scopeId
          ? all.filter((item) => item._scopeId === scopeId)
          : all.filter((item) => !item._scopeId);
        filtered.sort((a, b) => a.createdAt - b.createdAt);
        resolve(
          filtered.slice(-120).map((rec) => {
            const { _scopeId: _omit, ...msg } = rec;
            return msg;
          })
        );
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
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result as StoredVaultRecord[]) || [];
        for (const item of items) {
          if (item._scopeId === scopeId) {
            store.delete(item.id);
          }
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
