/**
 * World overlay: the play surface on top of the 3D (or 2D) world.
 *  - place bar: where am I (path), one step up, manage this place,
 *  - pins: interactive labels on building groups (site view) or places (maps),
 *    following the camera; tapping opens the detail or enters the place.
 */
import { ancestors, HOME_SITE, LEVEL_NAMES, NODE_BY_ID } from '../content/atlas';
import { BLD_BY_ID } from '../content/buildings';
import { RES_BY_ID } from '../content/resources';
import { horizon, isOpen, nodeOpenSites, reachable } from '../engine/world';
import { contextAction, runContext, type CtxAction, type CtxVerb } from '../engine/context';
import { markDirty } from '../engine/modifiers';
import type { App } from './app';
import { h, setText } from './dom';
import { ico, resGlyph } from './icons';
import { mainRes, placeStatus } from './panels/place';

export interface PinData { id: string; x: number; y: number; vis: boolean; scale: number; n?: number }

interface PinEl { el: HTMLButtonElement; label: HTMLElement; sub: HTMLElement; key: string }

export class WorldUI {
  bar: HTMLElement;
  pinsEl: HTMLElement;
  private crumbs: HTMLElement;
  private up: HTMLButtonElement;
  private title: HTMLElement;
  private sub: HTMLElement;
  private home: HTMLButtonElement;
  private pins = new Map<string, PinEl>();
  private barKey = '';
  private lastStatus = 0;
  /** context main action (one prominent next step for this place) */
  act: HTMLButtonElement;
  private actIco: HTMLElement;
  private actLabel: HTMLElement;
  private actNote: HTMLElement;
  private actBar: HTMLElement;
  private actKey = '';
  private cur: CtxAction | null = null;

  constructor(private app: App) {
    this.up = h('button', { class: 'pb-up', title: 'Eine Ebene hinaus (Herauszoomen)', 'aria-label': 'Eine Ebene hinaus', onclick: () => this.goUp() }, ico('chevron', 16));
    this.crumbs = h('div', { class: 'pb-path' });
    this.title = h('strong', { class: 'pb-t' });
    this.sub = h('small', { class: 'pb-s' });
    this.home = h('button', { class: 'pb-home', title: 'Zurück zur Ersten Basis', 'aria-label': 'Zur Basis', onclick: () => { this.app.go(HOME_SITE); this.app.audio.play('toggle'); } }, ico('home', 16));
    // path segments are links (go there); the title opens the place's management
    this.bar = h('nav', { class: 'placebar', 'aria-label': 'Ort' },
      this.up,
      h('div', { class: 'pb-main' }, this.crumbs,
        h('button', { class: 'pb-tb', title: 'Ort verwalten', onclick: () => this.app.openPlace(this.app.place) }, this.title, this.sub)),
      this.home,
      h('button', { class: 'pb-manage', title: 'Ort verwalten', 'aria-label': 'Ort verwalten', onclick: () => this.app.openPlace(this.app.place) }, ico('more', 16)));
    this.actIco = h('span', { class: 'pa-i' });
    this.actLabel = h('b', { class: 'pa-l' });
    this.actNote = h('small', { class: 'pa-n' });
    this.actBar = h('i', { class: 'pa-bar' });
    this.act = h('button', { class: 'pb-act', 'data-verb': '', onclick: () => this.runAct() }, this.actIco, h('span', { class: 'pa-t' }, this.actLabel, this.actNote), this.actBar);
    this.bar.append(this.act);
    this.pinsEl = h('div', { class: 'pins', 'aria-label': 'Orte und Anlagen in der Welt' });
  }

  canGoUp(): boolean {
    const s = this.app.game.state;
    const n = NODE_BY_ID[this.app.place];
    return !!n?.parent && this.app.place !== horizon(s) && reachable(s, n.parent);
  }

  goUp(): void {
    const n = NODE_BY_ID[this.app.place];
    if (!n?.parent) return;
    if (!this.canGoUp()) { this.app.game.toast('Weiter reicht der Horizont deiner Zivilisation noch nicht.', 'info'); return; }
    this.app.go(n.parent);
    this.app.audio.play('toggle');
  }

  /** 5 Hz: path + status */
  update(): void {
    const s = this.app.game.state;
    const id = this.app.place;
    const n = NODE_BY_ID[id];
    if (!n) return;
    const key = `${id}|${horizon(s)}`;
    if (key !== this.barKey) {
      this.barKey = key;
      const top = horizon(s);
      const path = ancestors(id).reverse().filter((a) => a.id === top || ancestors(a.id).some((x) => x.id === top) || false);
      this.crumbs.replaceChildren(...path.slice(-3).map((a) => h('button', { class: 'pb-c', title: `${LEVEL_NAMES[a.level]} ${a.name} ansehen`, onclick: () => { this.app.go(a.id); this.app.audio.play('toggle'); } }, a.name)));
      setText(this.title, n.name);
      this.bar.style.setProperty('--c', n.color);
    }
    this.up.disabled = !this.canGoUp();
    this.home.disabled = id === HOME_SITE;
    const now = performance.now();
    if (now - this.lastStatus > 500) {
      this.lastStatus = now;
      setText(this.sub, `${LEVEL_NAMES[n.level]} · ${placeStatus(s, id)}`);
      this.updateAct();
    }
  }

  private static ICON: Record<CtxVerb, string> = { explore: 'target', open: 'expansion', enter: 'eye', build: 'build', expand: 'expansion', modernize: 'research', manage: 'more', wait: 'timewarp' };

  /** refresh the context action (2 Hz; DOM touched only on change) */
  updateAct(): void {
    const a = contextAction(this.app.game.state, this.app.place);
    this.cur = a;
    const key = `${a.verb}|${a.target}|${a.bid ?? ''}|${a.ok}`;
    if (key !== this.actKey) {
      this.actKey = key;
      this.act.dataset.verb = a.verb;
      this.actIco.replaceChildren(ico(WorldUI.ICON[a.verb], 16));
      setText(this.actLabel, a.label);
      this.act.classList.toggle('ok', a.ok && a.verb !== 'manage');
      this.act.classList.toggle('blocked', !a.ok && a.verb !== 'wait');
      this.act.setAttribute('aria-label', `${a.label}: ${a.note}`);
    }
    setText(this.actNote, a.note);
    this.actBar.style.width = a.progress !== undefined ? `${(a.progress * 100).toFixed(1)}%` : '0';
  }

  private runAct(): void {
    const a = this.cur ?? contextAction(this.app.game.state, this.app.place);
    const s = this.app.game.state;
    if (a.verb === 'manage' || a.verb === 'wait' || !a.ok) {
      // not possible right now: the place panel explains why and offers everything else
      this.app.openPlace(a.verb === 'wait' || !a.ok ? a.target : this.app.place);
      return;
    }
    const r = runContext(s, a);
    if (!r.ok) { this.app.audio.play('error'); return; }
    markDirty(s);
    this.app.game.refreshRates();
    this.app.audio.play(a.verb === 'open' ? 'buyBig' : a.verb === 'explore' ? 'launch' : a.verb === 'modernize' ? 'research' : a.verb === 'enter' ? 'toggle' : 'buy');
    if (a.verb === 'build') this.app.world?.pulse();
    if (r.go && r.go !== this.app.place) this.app.go(r.go);
    this.actKey = '';
    this.updateAct();
  }

  /** ~20 Hz from the renderer */
  setPins(list: PinData[]): void {
    const s = this.app.game.state;
    const place = NODE_BY_ID[this.app.place];
    const site = place?.level === 'site';
    const seen = new Set<string>();
    const safe = this.safeArea();
    // at most ~12 building pins: biggest groups
    const phone = window.innerWidth < 600;
    let items = list;
    if (site) items = [...list].sort((a, b) => (b.n ?? 0) - (a.n ?? 0)).slice(0, phone ? 8 : 12);
    else {
      const w = (id: string) => { const n = NODE_BY_ID[id]; return n ? (n.level === 'site' ? (isOpen(s, id) ? 2 : s.world.known[id] ? 1 : 0) : nodeOpenSites(s, id) > 0 ? 2 : 0) : 0; };
      items = [...list].sort((a, b) => w(b.id) - w(a.id));
    }
    // declutter: a pin that would cover a more important one stays hidden this frame
    const placed: { x: number; y: number; w: number; hgt: number }[] = [];
    const overlaps = (x: number, y: number, w: number, hgt: number) => placed.some((b) => Math.abs(b.x - x) < (b.w + w) / 2 - 4 && Math.abs(b.y - y) < (b.hgt + hgt) / 2 - 2);
    for (const p of items) {
      seen.add(p.id);
      let pe = this.pins.get(p.id);
      if (!pe) {
        pe = this.makePin(p.id, site);
        this.pins.set(p.id, pe);
        this.pinsEl.append(pe.el);
      }
      const sc = site ? Math.max(phone ? 0.92 : 0.8, p.scale) : Math.max(0.9, Math.min(1.1, p.scale * 1.5));
      // keep pins inside the free play area (not under bars and panels): clamp to its edge
      const x = Math.max(safe.l, Math.min(safe.r, p.x)), y = Math.max(safe.t, Math.min(safe.b, p.y));
      const w = (site ? 62 : 150) * sc, hgt = 30 * sc;
      const show = p.vis && !document.body.classList.contains('cinematic') && !overlaps(x, y - hgt / 2, w, hgt);
      pe.el.style.display = show ? '' : 'none';
      if (!show) continue;
      placed.push({ x, y: y - hgt / 2, w, hgt });
      pe.el.classList.toggle('edge', x !== p.x || y !== p.y);
      pe.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%) scale(${sc.toFixed(2)})`;
      pe.el.style.zIndex = String(Math.round(sc * 100));
      // label text (cheap: only on change)
      let k: string;
      if (site) {
        const st = s.world.sites[this.app.place];
        const cnt = st?.b[p.id] ?? 0;
        const off = !!st?.off[p.id];
        const mode = st?.mode[p.id] ?? 0;
        const short = (this.app.game.rates.eff[p.id] ?? 1) < 0.995;
        k = `${cnt}|${off}|${mode}|${short}|${st?.lv[p.id] ?? 0}`;
        if (k !== pe.key) {
          pe.key = k;
          setText(pe.sub, `×${cnt}${st?.lv[p.id] ? ` · St. ${st.lv[p.id]}` : ''}`);
          pe.el.classList.toggle('off', off);
          pe.el.classList.toggle('short', short && !off);
          pe.el.classList.toggle('over', mode === 1);
          pe.el.classList.toggle('eco', mode === -1);
        }
      } else {
        const stTxt = placeStatus(s, p.id);
        const n = NODE_BY_ID[p.id];
        const open = n ? (n.level === 'site' ? isOpen(s, p.id) : nodeOpenSites(s, p.id) > 0) : false;
        k = `${stTxt}|${open}`;
        if (k !== pe.key) {
          pe.key = k;
          setText(pe.sub, stTxt);
          pe.el.classList.toggle('open', open);
          pe.el.classList.toggle('locked', !open && /ab Zeitalter/.test(stTxt));
          pe.el.classList.toggle('scan', /Erkundung/.test(stTxt));
          pe.el.classList.toggle('ready', /erschließbar/.test(stTxt));
        }
      }
    }
    for (const [id, pe] of this.pins) if (!seen.has(id)) { pe.el.remove(); this.pins.delete(id); }
  }

  private safeCache = { t: 0, v: { l: 0, r: 0, t: 0, b: 0 } };
  /** screen rectangle not covered by bars, dock and drawer (cached 1 s) */
  private safeArea(): { l: number; r: number; t: number; b: number } {
    const now = performance.now();
    if (now - this.safeCache.t < 1000) return this.safeCache.v;
    const W = window.innerWidth, H = window.innerHeight;
    let t = 70, b = H - 20, l = 16, r = W - 16;
    const bar = this.bar.getBoundingClientRect();
    if (bar.height) t = Math.max(t, bar.bottom + 34);
    const vt = document.querySelector('.view-tag') as HTMLElement | null;
    if (vt && vt.style.display !== 'none') t = Math.max(t, vt.getBoundingClientRect().bottom + 34);
    const tab = document.querySelector('.tabbar')?.getBoundingClientRect();
    if (tab?.height) b = Math.min(b, tab.top - 8);
    const dr = document.querySelector('.drawer.open')?.getBoundingClientRect();
    if (dr?.height) { if (dr.left > W * 0.4) r = Math.min(r, dr.left - 70); else b = Math.min(b, dr.top - 8); }
    const dock = document.querySelector('.wdock')?.getBoundingClientRect();
    if (dock?.width && !dr?.height) r = Math.min(r, dock.left - 60);
    const rs = document.querySelector('.res-strip')?.getBoundingClientRect();
    if (rs?.height && rs.height > 120) l = Math.max(l, rs.right + 70);
    this.safeCache = { t: now, v: { l, r: Math.max(l + 40, r), t, b: Math.max(t + 40, b) } };
    return this.safeCache.v;
  }

  /** the view changed: drop all pins (they are rebuilt from the next frame) */
  reset(): void {
    this.pinsEl.replaceChildren();
    this.pins.clear();
    this.barKey = '';
    this.update();
  }

  private makePin(id: string, site: boolean): PinEl {
    const sub = h('small');
    let label: HTMLElement;
    let el: HTMLButtonElement;
    if (site) {
      const b = BLD_BY_ID[id];
      const r = b ? mainRes(b) : 'energy';
      label = h('span', { class: 'pn' }, b?.name ?? id);
      el = h('button', { class: 'pin bpin', style: `--c:${RES_BY_ID[r]?.color ?? '#fff'}`, 'data-id': id, 'aria-label': b?.name ?? id },
        h('span', { class: 'pg' }, resGlyph(r, 14)), h('span', { class: 'pt' }, label, sub));
      el.addEventListener('click', (e) => { e.stopPropagation(); this.app.openFacility(this.app.place, id); });
    } else {
      const n = NODE_BY_ID[id];
      label = h('span', { class: 'pn' }, n?.name ?? id);
      el = h('button', { class: 'pin npin', style: `--c:${n?.color ?? '#fff'}`, 'data-id': id, 'aria-label': n?.name ?? id },
        h('span', { class: 'pd' }), h('span', { class: 'pt' }, label, sub));
      el.addEventListener('click', (e) => { e.stopPropagation(); this.app.selectNode(id); });
    }
    return { el, label, sub, key: '' };
  }
}
