/**
 * Cinematic sequences for milestones: era evolution, research breakthroughs,
 * megaproject completion, first colony, prestige layers, reality reset and
 * the first Infinity. Each one couples a camera flight in the 3D world with a
 * letterboxed title card and a list of what has just become possible.
 *
 * Every sequence can be skipped (button, Esc, tap on "Überspringen"), and the
 * player can reduce them to short title cards or switch them off entirely.
 * Bursts (e.g. automated prestiges) are throttled so the game never becomes
 * a slideshow.
 */
import { BUILDINGS } from '../content/buildings';
import { ERAS } from '../content/eras';
import { RESOURCES } from '../content/resources';
import { PROJECTS } from '../content/projects';
import { h } from './dom';
import { ico, resGlyph } from './icons';
import { prefs } from './prefs';
import type { App } from './app';

export type SeqKind = 'evolution' | 'breakthrough' | 'project' | 'colony' | 'prestige' | 'reality' | 'infinity' | 'relic';

export interface SeqItem { icon?: string; res?: string; color?: string; text: string }
export interface SeqDef { kind: SeqKind; kicker: string; title: string; subtitle?: string; items?: SeqItem[]; era?: number; color?: string }

const MIN_GAP_MS: Record<SeqKind, number> = { evolution: 0, breakthrough: 45000, project: 20000, colony: 0, prestige: 60000, reality: 0, infinity: 0, relic: 0 };

export class Sequences {
  private queue: SeqDef[] = [];
  private active: { el: HTMLElement; def: SeqDef; done: () => void } | null = null;
  private last: Partial<Record<SeqKind, number>> = {};
  played = 0;

  constructor(private app: App) {
    // in the cinematic mode, Escape first leaves that mode (handled by the app)
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.active && !this.app.cinematic) { e.stopPropagation(); this.skip(); } }, true);
  }

  get running(): boolean { return !!this.active; }

  /** request a sequence; returns false if throttled/disabled (caller may toast instead) */
  play(def: SeqDef, force = false): boolean {
    const now = Date.now();
    if (prefs.sequences === 'off') return false; // the player's choice always wins
    if (!force) {
      const gap = MIN_GAP_MS[def.kind];
      if (gap && now - (this.last[def.kind] ?? 0) < gap) return false;
      if (this.queue.length >= 3) return false;
    }
    this.last[def.kind] = now;
    this.queue.push(def);
    if (!this.active) this.next();
    return true;
  }

  skip(): void {
    if (!this.active) return;
    this.app.world?.skipSequence();
    this.finish();
  }

  private next(): void {
    const def = this.queue.shift();
    if (!def) return;
    const short = prefs.sequences === 'short' || prefs.reducedMotion || !this.app.world;
    const color = def.color ?? (def.era ? ERAS[def.era - 1]!.palette.accent : 'var(--accent)');
    let li = 0;
    const longest = Math.max(...def.title.split(' ').map((w) => w.length));
    const title = h('h1', { class: `seq-title${longest > 13 ? ' xlong' : longest > 9 ? ' long' : ''}` }, ...def.title.split(' ').flatMap((word, wi) => [...(wi ? [' '] : []), h('span', { class: 'w' }, ...[...word].map((ch) => h('span', { style: `animation-delay:${0.35 + li++ * 0.045}s` }, ch)))]));
    const items = def.items?.length ? h('ul', { class: 'seq-items' }, ...def.items.slice(0, 6).map((it, i) => h('li', { style: `animation-delay:${(short ? 0.8 : 2.4) + i * 0.12}s` },
      it.res ? resGlyph(it.res, 18) : ico(it.icon ?? 'check', 18), h('span', null, it.text)))) : null;
    const skipBtn = h('button', { class: 'seq-skip', 'aria-label': 'Sequenz überspringen', onclick: () => this.skip() }, h('span', null, 'Überspringen'), ico('skip', 16));
    const el = h('div', { class: `seq seq-${def.kind}${short ? ' short' : ''}`, role: 'dialog', 'aria-label': def.title, style: `--seq:${color}` },
      h('div', { class: 'seq-bar top' }), h('div', { class: 'seq-bar bottom' }),
      h('div', { class: 'seq-center' }, h('p', { class: 'seq-kicker' }, def.kicker), title, def.subtitle ? h('p', { class: 'seq-sub' }, def.subtitle) : null, items),
      skipBtn);
    document.body.append(el);
    document.body.classList.add('in-seq');
    this.played++;
    const done = () => this.finish();
    this.active = { el, def, done };
    this.app.audio.play(def.kind === 'evolution' ? 'era' : def.kind === 'prestige' || def.kind === 'reality' || def.kind === 'infinity' ? 'prestige' : 'research');
    this.app.audio.cue?.(def.kind);
    const w = this.app.world;
    const minShow = short ? 3200 : def.kind === 'evolution' ? 9500 : 6500;
    const t0 = performance.now();
    const close = () => setTimeout(() => { if (this.active?.el === el) this.finish(); }, Math.max(0, minShow - (performance.now() - t0)));
    if (!short && w) {
      const p = def.kind === 'evolution' && def.era ? w.playEvolution(def.era) : w.flourish(def.kind === 'colony' ? 'colony' : def.kind === 'project' ? 'project' : def.kind === 'breakthrough' || def.kind === 'relic' ? 'breakthrough' : (def.kind as 'prestige' | 'reality' | 'infinity'));
      void p.then(close);
      setTimeout(() => { if (this.active?.el === el) this.finish(); }, 16000); // safety net
    } else {
      if (def.kind === 'evolution' && def.era && w && !w.manual) w.showEra(def.era, false, 'instant');
      close();
    }
  }

  private finish(): void {
    const a = this.active;
    if (!a) return;
    this.active = null;
    a.el.classList.add('out');
    setTimeout(() => a.el.remove(), 600);
    if (!this.queue.length) document.body.classList.remove('in-seq');
    setTimeout(() => this.next(), 400);
  }
}

// ------------------------------------------------------------------ content builders

export function evolutionDef(era: number): SeqDef {
  const e = ERAS[era - 1]!;
  const items: SeqItem[] = [];
  for (const r of RESOURCES.filter((x) => x.era === era && !x.meta)) items.push({ res: r.id, text: `Neue Ressource: ${r.name}` });
  const bs = BUILDINGS.filter((b) => b.era === era);
  if (bs.length) items.push({ icon: 'build', text: `${bs.length} neue Bauwerke – ${bs.slice(0, 2).map((b) => b.name).join(', ')} …` });
  const pr = PROJECTS.find((p) => p.era === era);
  if (pr) items.push({ icon: 'target', text: `Megaprojekt: ${pr.name}` });
  items.push({ icon: 'research', text: 'Neue Forschungszweige im Technologiebaum' });
  return { kind: 'evolution', kicker: `Zeitalter ${era} von 12`, title: e.name, subtitle: e.subtitle, items, era };
}
