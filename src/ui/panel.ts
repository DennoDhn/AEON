import type { App } from './app';
import { h } from './dom';

let lastPointer = 0;
let pointerDown = false;
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => { pointerDown = true; lastPointer = performance.now(); }, { capture: true, passive: true });
  window.addEventListener('pointerup', () => { pointerDown = false; lastPointer = performance.now(); }, { capture: true, passive: true });
  window.addEventListener('pointercancel', () => { pointerDown = false; }, { capture: true, passive: true });
  window.addEventListener('wheel', () => { lastPointer = performance.now(); }, { capture: true, passive: true });
  window.addEventListener('scroll', () => { lastPointer = performance.now(); }, { capture: true, passive: true });
}
/** the player is touching/scrolling right now (or did within the last 1.2 s) */
export function interacting(): boolean {
  return pointerDown || performance.now() - lastPointer < 1200;
}

/**
 * Panel base: rebuilds DOM only when structure() changes, otherwise runs
 * cheap binders that patch text/classes in place (4–5 Hz).
 */
export abstract class Panel {
  abstract id: string;
  abstract title: string;
  abstract icon: string;
  wide = false;
  tall = false;
  el: HTMLElement = h('div');
  protected binds: (() => void)[] = [];
  private key = '\u0000';

  constructor(protected app: App) {}

  get game() { return this.app.game; }
  get s() { return this.app.game.state; }

  visible(): boolean { return true; }
  badge(): boolean { return false; }
  structure(): string { return ''; }
  abstract build(): void;
  onShow(): void { this.invalidate(); }

  bind(f: () => void): void { this.binds.push(f); }

  refresh(force = false): void {
    const k = this.structure();
    // never rebuild (re-sort, re-layout) under the player's finger: structural
    // changes wait until the pointer has been still for a moment
    if (!force && k !== this.key && this.key !== '\u0000' && interacting()) {
      for (const b of this.binds) { try { b(); } catch (e) { this.game.error(e); } }
      return;
    }
    if (force || k !== this.key) {
      const scroll = this.el.parentElement?.scrollTop ?? 0;
      this.key = k;
      this.binds = [];
      this.el.replaceChildren();
      try { this.build(); } catch (e) { this.game.error(e); this.el.append(h('p', { class: 'bad' }, 'Fehler beim Aufbau dieses Bereichs.')); }
      if (this.el.parentElement) this.el.parentElement.scrollTop = scroll;
    }
    for (const b of this.binds) {
      try { b(); } catch (e) { this.game.error(e); }
    }
  }

  invalidate(): void { this.key = '\u0000'; }
}
