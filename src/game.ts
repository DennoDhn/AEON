/**
 * Game controller: owns the live GameState, the real-time simulation loop,
 * persistence (autosave, backups, slots), offline catch-up and a small event
 * bus for the UI, renderer and audio layers. Contains no game rules itself.
 */
import { Big } from './core/bignum';
import { checkAchievements } from './engine/achievements';
import { computeRates, type Rates } from './engine/economy';
import { getMods, markDirty } from './engine/modifiers';
import { simulateOffline, type OfflineSummary } from './engine/offline';
import { tick } from './engine/sim';
import { createState, pushLog, type GameState } from './engine/state';
import { deserialize, serialize, validateState } from './save/serialize';
import { storage, type SlotId } from './save/storage';
import type { OfflineRequest } from './workers/offline.worker';

export type GameEvent =
  | { type: 'loaded' }
  | { type: 'reset' }
  | { type: 'offline'; summary: OfflineSummary }
  | { type: 'offlineProgress'; fraction: number }
  | { type: 'saved'; at: number }
  | { type: 'toast'; text: string; kind?: 'info' | 'good' | 'warn' | 'bad' }
  | { type: 'log' };

type Listener = (e: GameEvent) => void;

export interface DiagInfo {
  tickMs: number;
  ticks: number;
  lastSaveBytes: number;
  lastSaveAt: number;
  backend: string;
  errors: string[];
}

export class Game {
  state: GameState;
  slot: SlotId = 'main';
  rates: Rates;
  speed = 1;
  paused = false;
  private listeners = new Set<Listener>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastReal = performance.now();
  private lastSaveTick = 0;
  private lastBackup = 0;
  private busy = false;
  diag: DiagInfo = { tickMs: 0, ticks: 0, lastSaveBytes: 0, lastSaveAt: 0, backend: '…', errors: [] };

  constructor() {
    this.state = createState();
    this.rates = computeRates(this.state, 1);
  }

  on(f: Listener): () => void {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }
  emit(e: GameEvent): void {
    for (const f of this.listeners) {
      try { f(e); } catch (err) { this.error(err); }
    }
  }
  toast(text: string, kind: 'info' | 'good' | 'warn' | 'bad' = 'info'): void {
    this.emit({ type: 'toast', text, kind });
  }
  error(err: unknown): void {
    const msg = err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err);
    this.diag.errors.push(`${new Date().toLocaleTimeString()} ${msg}`);
    if (this.diag.errors.length > 50) this.diag.errors.shift();
    console.error(err);
  }

  // ------------------------------------------------------------ lifecycle

  async boot(): Promise<void> {
    const st = await storage();
    this.diag.backend = st.kind;
    const lastSlot = (localStorageSafeGet('aeon.lastSlot') as SlotId | null) ?? 'main';
    await this.loadSlot(lastSlot, true);
    this.start();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { this.rescue(); void this.save('hidden'); } else void this.catchUp();
    });
    window.addEventListener('pagehide', () => { this.rescue(); void this.save('pagehide'); });
  }

  start(): void {
    if (this.timer) return;
    this.lastReal = performance.now();
    this.timer = setInterval(() => this.loop(), 100);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private loop(): void {
    if (this.busy) return;
    const now = performance.now();
    let real = (now - this.lastReal) / 1000;
    this.lastReal = now;
    if (real > 5) {
      // tab was frozen/throttled: use the offline engine for exact catch-up
      void this.catchUp();
      return;
    }
    if (this.paused) { this.refreshRates(); return; }
    real = Math.min(real, 1);
    const t0 = performance.now();
    try {
      let remaining = real * this.speed;
      const maxStep = this.speed > 10 ? 5 : 1;
      let guard = 0;
      while (remaining > 1e-6 && guard++ < 400) {
        const dt = Math.min(maxStep, remaining);
        tick(this.state, dt);
        remaining -= dt;
        this.diag.ticks++;
      }
      this.state.meta.lastTick = Date.now();
    } catch (e) {
      this.error(e);
    }
    this.diag.tickMs = this.diag.tickMs * 0.9 + (performance.now() - t0) * 0.1;
    this.refreshRates();
    this.flushLog();
    if (Date.now() - this.lastSaveTick > 30000) void this.save('auto');
    if (Date.now() - this.lastBackup > 10 * 60 * 1000) void this.backup('Automatische Sicherung');
  }

  refreshRates(): void {
    this.rates = computeRates(this.state, 1);
  }

  private lastLogRef: unknown = null;
  private flushLog(): void {
    const l = this.state.log;
    const last = l.at(-1) ?? null;
    if (last === this.lastLogRef) return;
    let start = this.lastLogRef ? l.lastIndexOf(this.lastLogRef as (typeof l)[number]) + 1 : Math.max(0, l.length - 1);
    if (start <= 0 && this.lastLogRef) start = Math.max(0, l.length - 3);
    for (let i = start; i < l.length; i++) {
      const e = l[i]!;
      if (e.kind === 'era' || e.kind === 'prestige' || e.kind === 'achievement' || e.kind === 'challenge' || e.kind === 'project' || e.kind === 'expedition') {
        this.toast(e.text, e.kind === 'achievement' ? 'good' : 'info');
      }
    }
    this.lastLogRef = last;
    this.emit({ type: 'log' });
  }

  // ------------------------------------------------------------ offline

  async catchUp(): Promise<void> {
    if (this.busy) return;
    const elapsed = (Date.now() - this.state.meta.lastTick) / 1000;
    this.lastReal = performance.now();
    if (elapsed < 5 || this.paused) {
      this.state.meta.lastTick = Date.now();
      return;
    }
    await this.runOffline(Math.min(elapsed, 365 * 86400));
  }

  async runOffline(seconds: number, announce = true): Promise<OfflineSummary> {
    this.busy = true;
    try {
      let summary: OfflineSummary;
      if (seconds > 600 && typeof Worker !== 'undefined') {
        summary = await this.offlineInWorker(seconds);
      } else {
        summary = simulateOffline(this.state, seconds);
      }
      if (seconds >= 24 * 3600) this.state.secrets.patience = 1;
      this.state.meta.lastTick = Date.now();
      checkAchievements(this.state);
      markDirty(this.state);
      this.refreshRates();
      this.lastLogRef = this.state.log.at(-1) ?? null;
      if (announce && seconds >= 60) this.emit({ type: 'offline', summary });
      return summary;
    } finally {
      this.busy = false;
      this.lastReal = performance.now();
    }
  }

  private offlineInWorker(seconds: number): Promise<OfflineSummary> {
    return new Promise((resolve, reject) => {
      let worker: Worker;
      try {
        worker = new Worker(new URL('./workers/offline.worker.ts', import.meta.url), { type: 'module' });
      } catch {
        resolve(simulateOffline(this.state, seconds));
        return;
      }
      const id = Math.floor(Math.random() * 1e9);
      worker.onmessage = (ev) => {
        const d = ev.data as { id: number; progress?: number; done?: boolean; json?: string; summary?: OfflineSummary & { gained: Record<string, string> }; error?: string };
        if (d.id !== id) return;
        if (d.progress !== undefined) { this.emit({ type: 'offlineProgress', fraction: d.progress }); return; }
        worker.terminate();
        if (d.error) { this.error(new Error(d.error)); resolve(simulateOffline(this.state, seconds)); return; }
        try {
          this.state = deserialize(d.json!);
          const gained: Record<string, Big> = {};
          for (const [k, v] of Object.entries(d.summary!.gained)) gained[k] = Big.parse(v);
          resolve({ ...d.summary!, gained });
        } catch (e) { reject(e); }
      };
      worker.onerror = () => { worker.terminate(); resolve(simulateOffline(this.state, seconds)); };
      const msg: OfflineRequest = { id, json: serialize(this.state), seconds, now: Date.now() };
      worker.postMessage(msg);
    });
  }

  // ------------------------------------------------------------ persistence

  async save(reason = 'manual'): Promise<void> {
    try {
      const st = await storage();
      this.state.meta.lastTick = Date.now();
      const data = serialize(this.state);
      await st.putSlot({ slot: this.slot, data, savedAt: Date.now(), isTest: this.state.meta.isTest, era: this.state.era, played: this.state.time.played, name: this.state.meta.name });
      this.diag.lastSaveBytes = data.length;
      this.diag.lastSaveAt = Date.now();
      this.lastSaveTick = Date.now();
      localStorageSafeSet('aeon.lastSlot', this.slot);
      try { localStorage.removeItem(RESCUE + this.slot); } catch { /* ignore */ }
      if (reason === 'manual') this.toast('Spielstand gespeichert', 'good');
      this.emit({ type: 'saved', at: Date.now() });
    } catch (e) {
      this.error(e);
      if (reason === 'manual') this.toast('Speichern fehlgeschlagen', 'bad');
    }
  }

  /**
   * Synchronous rescue copy for the moment the page goes away: an IndexedDB
   * write started in pagehide is often cut off by the browser, which lost up
   * to 30 s of progress on reload or close. Kept per slot (the test slot never
   * touches the main save) and removed by the next regular save.
   */
  rescue(): void {
    try {
      const data = serialize(this.state);
      if (data.length < 3_000_000) localStorage.setItem(RESCUE + this.slot, JSON.stringify({ at: Date.now(), data }));
    } catch { /* storage full or unavailable: the regular save still runs */ }
  }

  /** Create a restore point (also used automatically before risky actions). */
  async backup(reason: string): Promise<void> {
    try {
      const st = await storage();
      await st.addBackup({ slot: this.slot, data: serialize(this.state), savedAt: Date.now(), reason });
      this.lastBackup = Date.now();
    } catch (e) { this.error(e); }
  }

  async loadSlot(slot: SlotId, applyOffline: boolean): Promise<boolean> {
    const st = await storage();
    let rec = await st.getSlot(slot);
    this.slot = slot;
    // a rescue copy newer than the stored slot wins (page closed before IndexedDB finished)
    try {
      const raw = localStorage.getItem(RESCUE + slot);
      const r = raw ? (JSON.parse(raw) as { at: number; data: string }) : null;
      if (r && typeof r.data === 'string' && r.at > (rec?.savedAt ?? 0)) rec = { ...(rec ?? { slot, isTest: slot === 'test', era: 1, played: 0, name: '' }), data: r.data, savedAt: r.at };
    } catch { /* ignore a broken rescue copy */ }
    if (!rec) {
      this.state = createState();
      if (slot === 'test') { this.state.meta.isTest = true; this.state.meta.testReason = 'Testslot'; }
      this.afterLoad();
      return false;
    }
    try {
      this.state = deserialize(rec.data);
      const issues = validateState(this.state);
      if (issues.length) pushLog(this.state, 'system', `Spielstand repariert: ${issues.length} Problem(e)`);
    } catch (e) {
      this.error(e);
      this.toast('Spielstand beschädigt – lade letzte Sicherung', 'bad');
      const backups = await st.listBackups(slot);
      let ok = false;
      for (const b of backups) {
        try { this.state = deserialize(b.data); ok = true; break; } catch { /* next */ }
      }
      if (!ok) this.state = createState();
    }
    this.afterLoad();
    if (applyOffline) await this.catchUp();
    return true;
  }

  replaceState(s: GameState, announce = 'Spielstand geladen'): void {
    this.state = s;
    this.afterLoad();
    this.toast(announce, 'good');
  }

  private afterLoad(): void {
    markDirty(this.state);
    getMods(this.state);
    this.refreshRates();
    this.lastLogRef = this.state.log.at(-1) ?? null;
    this.lastReal = performance.now();
    this.emit({ type: 'loaded' });
  }

  async newGame(): Promise<void> {
    await this.backup('Vor neuem Spiel');
    this.state = createState();
    if (this.slot === 'test') { this.state.meta.isTest = true; this.state.meta.testReason = 'Testslot'; }
    this.afterLoad();
    await this.save('new');
    this.emit({ type: 'reset' });
  }

  /** Mark the current state as manipulated (dev tools). */
  markTest(reason: string): void {
    if (!this.state.meta.isTest) {
      this.state.meta.isTest = true;
      this.state.meta.testReason = reason;
      pushLog(this.state, 'system', `Als Testprofil markiert: ${reason}`);
    }
  }
}

const RESCUE = 'aeon.rescue.';

function localStorageSafeGet(k: string): string | null {
  try { return localStorage.getItem(k); } catch { return null; }
}
function localStorageSafeSet(k: string, v: string): void {
  try { localStorage.setItem(k, v); } catch { /* ignore */ }
}
