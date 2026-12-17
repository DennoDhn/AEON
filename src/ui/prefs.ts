/** Device-local preferences (not part of the save game). */
import type { Notation } from '../core/bignum';
import { settings as fmtSettings } from './dom';

export type Quality = 'auto' | 'eco' | 'low' | 'medium' | 'high' | 'ultra' | 'cinematic';

export interface Prefs {
  notation: Notation;
  quality: Quality;
  resolution: number; // 0.5..1
  fpsCap: 30 | 60 | 0;
  reducedMotion: boolean;
  powerSave: boolean;
  vol: { master: number; music: number; ambient: number; ui: number; sfx: number };
  muted: boolean;
  buyAmount: number | 'max';
  customBuy: number;
  confirmPrestige: boolean;
  floaters: boolean;
  devUnlocked: boolean;
  /** cinematic sequences: full, short title cards, or off */
  sequences: 'full' | 'short' | 'off';
  advisor: boolean;
  /** world renderer: 3D where possible, or the 2D map */
  renderer: 'auto' | '2d';
  /** interface depth: auto = beginner view until era 3 or the first prestige */
  uiMode: 'auto' | 'simple' | 'expert';
}

const DEFAULTS: Prefs = {
  notation: 'compact',
  quality: 'auto',
  resolution: 1,
  fpsCap: 60,
  reducedMotion: typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  powerSave: false,
  vol: { master: 0.8, music: 0.55, ambient: 0.5, ui: 0.6, sfx: 0.7 },
  muted: false,
  buyAmount: 1,
  customBuy: 25,
  confirmPrestige: true,
  floaters: true,
  devUnlocked: false,
  sequences: 'full',
  advisor: true,
  renderer: 'auto',
  uiMode: 'auto',
};

function load(): Prefs {
  try {
    const raw = localStorage.getItem('aeon.prefs');
    if (raw) {
      const p = JSON.parse(raw) as Partial<Prefs>;
      return { ...DEFAULTS, ...p, vol: { ...DEFAULTS.vol, ...(p.vol ?? {}) } };
    }
  } catch { /* ignore */ }
  return { ...DEFAULTS, vol: { ...DEFAULTS.vol } };
}

export const prefs: Prefs = load();
fmtSettings.notation = prefs.notation;

const listeners = new Set<(p: Prefs) => void>();
export function onPrefs(f: (p: Prefs) => void): void {
  listeners.add(f);
}
export function savePrefs(): void {
  fmtSettings.notation = prefs.notation;
  try { localStorage.setItem('aeon.prefs', JSON.stringify(prefs)); } catch { /* ignore */ }
  document.documentElement.classList.toggle('reduced-motion', prefs.reducedMotion);
  for (const f of listeners) f(prefs);
}
