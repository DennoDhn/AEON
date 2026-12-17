/**
 * Battle overlay: watches the running Frontier operation (or any finished
 * result) as a replay. The world view is paused while it is open and resumed
 * on close; Esc, the labelled "Schließen" button and the system back gesture
 * area (top-left, safe-area aware) always leave.
 *
 * Live mode follows the operation in real game time; ×4/×16 preview ahead.
 * The outcome is decided in the engine – the preview only shows it early, the
 * reward still arrives when the operation's time is up.
 */
import { approachTime, sector, type Operation } from '../engine/frontier';
import type { BattleRenderer } from '../render/battle';
import type { App } from './app';
import { fmtCount, fmtTime, h, setText } from './dom';
import { ico } from './icons';

export class BattleOverlay {
  el: HTMLElement | null = null;
  private r: BattleRenderer | null = null;
  private raf = 0;
  private pos = 0;
  private speed = 1;
  private live = true;
  private paused = false;
  private last = 0;
  private keyOff: (() => void) | null = null;

  constructor(private app: App) {}

  get open(): boolean { return !!this.el; }

  private livePos(op: Operation): number {
    const s = this.app.game.state;
    if (op.kind === 'battle') return Math.max(0, Math.min(op.result.ticks, s.time.played - op.start - approachTime(op)));
    const len = Math.max(1, op.end - op.start);
    return Math.max(0, Math.min(1, (s.time.played - op.start) / len)) * op.result.ticks;
  }

  async show(op: Operation): Promise<void> {
    if (this.el) this.close();
    const s = this.app.game.state;
    const res = op.result;
    const sec = sector(s.seed, op.sector);
    const canvas = h('canvas', { class: 'bt-canvas' });
    const tt = h('span', { class: 'num bt-time' });
    const banner = h('div', { class: 'bt-banner', style: 'display:none' });
    const rows = res.stacks.map((x, i) => {
      const num = h('span', { class: 'num' });
      const bar = h('i');
      const row = h('div', { class: `bt-row s${x.side}` }, h('span', { class: 'bt-dot' }), h('span', { class: 'bt-n' }, x.design.name), num, h('span', { class: 'bt-bar' }, bar));
      return { row, num, bar, i };
    });
    const btn = (label: string, icon: string, cls: string, run: () => void) => h('button', { class: `btn sm ${cls}`, 'aria-label': label, onclick: run }, ico(icon, 15), ` ${label}`);
    const pauseBtn = btn('Pause', 'pause', 'bt-pause', () => { this.paused = !this.paused; pauseBtn.replaceChildren(ico(this.paused ? 'play' : 'pause', 15), this.paused ? ' Weiter' : ' Pause'); });
    const speeds = h('div', { class: 'seg bt-speed' }, ...[1, 4, 16].map((v) => h('button', { class: v === 1 ? 'on' : '', 'data-v': String(v), onclick: (e: Event) => {
      this.speed = v; this.live = false;
      speeds.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.currentTarget));
    } }, `×${v}`)));
    const el = h('div', { class: 'battle-ov', role: 'dialog', 'aria-label': 'Gefechtsansicht' },
      canvas,
      h('div', { class: 'bt-top' },
        h('div', { class: 'bt-title' }, h('b', null, `${op.kind === 'battle' ? 'Gefecht' : 'Expedition'} · Sektor ${op.sector} ${sec.name}`), h('small', null, `${sec.trait} · `, tt)),
        h('button', { class: 'btn bt-close', 'aria-label': 'Gefechtsansicht schließen', onclick: () => this.close() }, ico('close', 18), ' Schließen')),
      h('div', { class: 'bt-hud' }, ...rows.map((x) => x.row)),
      banner,
      h('div', { class: 'bt-ctl' },
        pauseBtn, speeds,
        btn('Live', 'follow', 'bt-live', () => { this.live = true; this.speed = 1; speeds.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.getAttribute('data-v') === '1')); }),
        btn('Zum Ende', 'skip', 'bt-end', () => { this.live = false; this.pos = res.ticks; })),
      h('div', { class: 'bt-legend tiny' },
        h('span', { class: 's0' }, '● Deine Flotte'), h('span', { class: 's1' }, '● Gegner'),
        h('span', { class: 'e' }, '— Laser'), h('span', { class: 'k' }, '— Railgun'), h('span', { class: 'x' }, '— Raketen')));
    this.el = el;
    document.body.append(el);
    this.app.world?.stop();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); } };
    window.addEventListener('keydown', onKey, { capture: true });
    this.keyOff = () => window.removeEventListener('keydown', onKey, { capture: true });
    // renderer: 3D when the world itself runs in 3D, otherwise the 2D view
    const mod = await import('../render/battle');
    if (this.el !== el) return;
    const phone = matchMedia('(pointer: coarse)').matches || innerWidth < 700;
    try {
      if (this.app.world?.kind === '2d') throw new Error('2d');
      this.r = new mod.Battle3D(canvas, res, op.formation, phone);
    } catch {
      const c2 = h('canvas', { class: 'bt-canvas' });
      canvas.replaceWith(c2);
      this.r = new mod.Battle2D(c2, res, op.formation);
    }
    el.setAttribute('data-kind', this.r.kind);
    const ro = new ResizeObserver(() => this.r?.resize());
    ro.observe(el);
    this.pos = this.livePos(op);
    this.last = performance.now();
    const len = Math.max(1, op.end - op.start);
    const loop = () => {
      if (this.el !== el) { ro.disconnect(); return; }
      this.raf = requestAnimationFrame(loop);
      const now = performance.now();
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      if (this.live) this.pos = this.livePos(op);
      // preview: one simulated second per second (×speed); expeditions are compressed into their duration
      else if (!this.paused) this.pos = Math.min(res.ticks, this.pos + dt * (op.kind === 'battle' ? 1 : res.ticks / len) * this.speed);
      try { this.r?.draw(this.pos, this.paused ? 0 : dt); } catch (e) { this.app.game.error(e); }
      const fi = Math.min(res.frames.length - 1, Math.max(0, Math.floor(this.pos) - 1));
      const fr = res.frames[fi];
      for (const x of rows) {
        const st = res.stacks[x.i]!;
        const n = this.pos < 1 || !fr ? st.n0 : fr.alive[x.i] ?? 0;
        setText(x.num, `${fmtCount(n)}/${fmtCount(st.n0)}`);
        x.bar.style.width = `${(n / Math.max(1, st.n0)) * 100}%`;
      }
      const st = this.app.game.state;
      const left = Math.max(0, op.end - st.time.played);
      const appr = this.live && op.kind === 'battle' ? Math.max(0, op.start + approachTime(op) - st.time.played) : 0;
      const phase = appr > 0 ? `Anflug – Feindkontakt in ${fmtTime(appr)}` : `Gefecht ${fmtTime(op.kind === 'battle' ? this.pos : (this.pos / Math.max(1, res.ticks)) * len)} / ${fmtTime(op.kind === 'battle' ? res.ticks : len)}`;
      setText(tt, `${this.live ? 'Live' : `Vorschau ×${this.speed}`} · ${phase}${left > 0 ? ` · Ende in ${fmtTime(left)}` : ' · abgeschlossen'}`);
      const atEnd = this.pos >= res.ticks - 1e-6;
      banner.style.display = atEnd ? '' : 'none';
      if (atEnd) {
        banner.className = `bt-banner ${res.won ? 'win' : 'loss'}`;
        setText(banner, res.won
          ? (left > 0 ? `Sieg – die Belohnung wird bei Einsatzende gutgeschrieben (${fmtTime(left)}).` : 'Sieg – Belohnung gutgeschrieben.')
          : 'Rückzug – die Überlebenden kehren zurück. Dein Fortschritt bleibt unberührt.');
      }
    };
    loop();
  }

  close(): void {
    if (!this.el) return;
    cancelAnimationFrame(this.raf);
    this.keyOff?.();
    this.keyOff = null;
    try { this.r?.dispose(); } catch { /* ignore */ }
    this.r = null;
    this.el.remove();
    this.el = null;
    this.app.world?.start();
  }
}
