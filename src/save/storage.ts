/**
 * Persistent storage on IndexedDB (falls back to localStorage, then memory).
 * Stores: 'slots' (current save per slot) and 'backups' (rotating restore points).
 */
export interface SlotRecord {
  slot: string;
  data: string;
  savedAt: number;
  isTest: boolean;
  era: number;
  played: number;
  name: string;
}

export interface BackupRecord {
  id?: number;
  slot: string;
  data: string;
  savedAt: number;
  reason: string;
}

export const SLOTS = ['main', 'slot2', 'slot3', 'test'] as const;
export type SlotId = (typeof SLOTS)[number];
const MAX_BACKUPS_PER_SLOT = 12;

interface Backend {
  putSlot(r: SlotRecord): Promise<void>;
  getSlot(slot: string): Promise<SlotRecord | undefined>;
  listSlots(): Promise<SlotRecord[]>;
  deleteSlot(slot: string): Promise<void>;
  addBackup(b: BackupRecord): Promise<void>;
  listBackups(slot?: string): Promise<BackupRecord[]>;
  deleteBackup(id: number): Promise<void>;
  kind: string;
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function idbBackend(): Promise<Backend> {
  const db = await new Promise<IDBDatabase>((res, rej) => {
    const open = indexedDB.open('aeon-beyond-infinity', 1);
    open.onupgradeneeded = () => {
      const d = open.result;
      if (!d.objectStoreNames.contains('slots')) d.createObjectStore('slots', { keyPath: 'slot' });
      if (!d.objectStoreNames.contains('backups')) {
        const st = d.createObjectStore('backups', { keyPath: 'id', autoIncrement: true });
        st.createIndex('slot', 'slot');
      }
    };
    open.onsuccess = () => res(open.result);
    open.onerror = () => rej(open.error);
  });
  const store = (name: string, mode: IDBTransactionMode) => db.transaction(name, mode).objectStore(name);
  return {
    kind: 'IndexedDB',
    async putSlot(r) { await req(store('slots', 'readwrite').put(r)); },
    async getSlot(slot) { return (await req(store('slots', 'readonly').get(slot))) as SlotRecord | undefined; },
    async listSlots() { return (await req(store('slots', 'readonly').getAll())) as SlotRecord[]; },
    async deleteSlot(slot) { await req(store('slots', 'readwrite').delete(slot)); },
    async addBackup(b) {
      await req(store('backups', 'readwrite').add(b));
      const all = ((await req(store('backups', 'readonly').index('slot').getAll(b.slot))) as BackupRecord[]).sort((a, c) => c.savedAt - a.savedAt);
      for (const old of all.slice(MAX_BACKUPS_PER_SLOT)) await req(store('backups', 'readwrite').delete(old.id!));
    },
    async listBackups(slot) {
      const all = (await req(store('backups', 'readonly').getAll())) as BackupRecord[];
      return all.filter((b) => !slot || b.slot === slot).sort((a, c) => c.savedAt - a.savedAt);
    },
    async deleteBackup(id) { await req(store('backups', 'readwrite').delete(id)); },
  };
}

function kvBackend(get: (k: string) => string | null, set: (k: string, v: string) => void, del: (k: string) => void, kind: string): Backend {
  const read = <T>(k: string, d: T): T => { try { const v = get(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } };
  return {
    kind,
    async putSlot(r) { set(`aeon.slot.${r.slot}`, JSON.stringify(r)); },
    async getSlot(slot) { return read<SlotRecord | undefined>(`aeon.slot.${slot}`, undefined); },
    async listSlots() { return SLOTS.map((s) => read<SlotRecord | undefined>(`aeon.slot.${s}`, undefined)).filter(Boolean) as SlotRecord[]; },
    async deleteSlot(slot) { del(`aeon.slot.${slot}`); },
    async addBackup(b) {
      const list = read<BackupRecord[]>(`aeon.backups`, []);
      b.id = Date.now() + Math.random();
      list.unshift(b);
      const kept: BackupRecord[] = [];
      const per: Record<string, number> = {};
      for (const x of list) { per[x.slot] = (per[x.slot] ?? 0) + 1; if (per[x.slot]! <= 4) kept.push(x); }
      try { set(`aeon.backups`, JSON.stringify(kept)); } catch { /* quota */ }
    },
    async listBackups(slot) { return read<BackupRecord[]>(`aeon.backups`, []).filter((b) => !slot || b.slot === slot); },
    async deleteBackup(id) { set(`aeon.backups`, JSON.stringify(read<BackupRecord[]>(`aeon.backups`, []).filter((b) => b.id !== id))); },
  };
}

let backendP: Promise<Backend> | null = null;
export function storage(): Promise<Backend> {
  if (!backendP) {
    backendP = (async () => {
      try {
        if (typeof indexedDB !== 'undefined') return await idbBackend();
      } catch { /* fall through */ }
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('aeon.probe', '1');
          return kvBackend((k) => localStorage.getItem(k), (k, v) => localStorage.setItem(k, v), (k) => localStorage.removeItem(k), 'localStorage');
        }
      } catch { /* fall through */ }
      const mem = new Map<string, string>();
      return kvBackend((k) => mem.get(k) ?? null, (k, v) => void mem.set(k, v), (k) => void mem.delete(k), 'Arbeitsspeicher');
    })();
  }
  return backendP;
}

/** Ask the browser to keep our data (prevents eviction on iOS when installed). */
export async function requestPersistence(): Promise<boolean> {
  try {
    if (navigator.storage?.persist) return await navigator.storage.persist();
  } catch { /* ignore */ }
  return false;
}
