/**
 * Navigator sheet (world navigation) and camera sheet (camera control) – two
 * clearly separated tools sharing the dock's side sheet. Economy management
 * stays in the drawer panels ("Ort verwalten").
 *
 * Navigator answers: where am I, which scale, what is reachable / locked and
 * why, what is new, how do I get back – with search, favourites and history.
 */
import { children, LEVEL_NAMES, NODE_BY_ID, HOME_SITE } from '../content/atlas';
import { freshUnlocks, isFav, ladder, markSeen, search, toggleFav, exploredSummary, eraRef } from '../engine/nav';
import { horizon, isOpen, nodeOpenSites, primarySite, reachable } from '../engine/world';
import type { App } from './app';
import { h } from './dom';
import { ico } from './icons';
import { placeStatus } from './panels/place';

export type SheetMode = 'nav' | 'cam';

export class Navigator {
  mode: SheetMode = 'nav';
  private query = '';
  private treeOpen = true;

  constructor(private app: App) {}

  get s() { return this.app.game.state; }

  render(el: HTMLElement): void {
    const keep = el.querySelector<HTMLInputElement>('.nv-q');
    const focused = keep && document.activeElement === keep;
    const caret = keep?.selectionStart ?? null;
    const scroll = el.scrollTop;
    el.replaceChildren(...(this.mode === 'cam' ? this.camera() : this.nav()));
    el.setAttribute('aria-label', this.mode === 'cam' ? 'Kamera' : 'Navigator');
    el.scrollTop = scroll;
    if (focused) {
      const q = el.querySelector<HTMLInputElement>('.nv-q');
      q?.focus();
      if (q && caret !== null) q.setSelectionRange(caret, caret);
    }
  }

  private head(title: string, sub: string): HTMLElement {
    return h('div', { class: 'ws-head' }, h('h3', null, title), h('span', { class: 'muted small ws-hs' }, sub), h('span', { class: 'spacer' }),
      h('button', { class: 'icon-btn sm', 'aria-label': 'Schließen', onclick: () => this.app.toggleWorldSheet(false) }, ico('close', 16)));
  }

  private go(id: string): void {
    this.app.go(id);
    this.app.audio.play('toggle');
  }

  private placeBtn(id: string, cls = '', extra?: string): HTMLButtonElement {
    const n = NODE_BY_ID[id]!;
    const ok = reachable(this.s, id);
    return h('button', { class: `nv-chip ${cls}${ok ? '' : ' locked'}`, style: `--c:${n.color}`, title: ok ? `${n.name} ansehen` : 'Noch nicht erreichbar', disabled: !ok, onclick: () => this.go(id) },
      h('i'), h('span', null, n.name), extra ? h('small', null, extra) : null);
  }

  // ---------------------------------------------------------------- navigator

  private nav(): HTMLElement[] {
    const s = this.s;
    const here = this.app.place;
    const n = NODE_BY_ID[here]!;
    const fav = isFav(s, here);
    const out: HTMLElement[] = [this.head('Navigator', `${LEVEL_NAMES[n.level]}: ${n.name}`)];

    // where am I + quick actions
    const front = primarySite(s, s.era);
    out.push(h('div', { class: 'nv-quick' },
      h('button', { class: 'btn sm nv-home', onclick: () => this.go(HOME_SITE), disabled: here === HOME_SITE }, ico('home', 15), ' Zur Basis'),
      h('button', { class: 'btn sm nv-front', onclick: () => { if (this.app.world) this.app.world.followEra(); else this.go(front); }, disabled: here === front }, ico('follow', 15), ' Zur Front'),
      h('button', { class: 'btn sm nv-up', onclick: () => this.app.wui.goUp(), disabled: !this.app.wui.canGoUp() }, ico('up', 15), ' Ebene hinauf'),
      h('button', { class: `btn sm nv-fav${fav ? ' on' : ''}`, 'aria-pressed': String(fav), onclick: () => {
        const was = isFav(s, here);
        const now = toggleFav(s, here);
        if (!was && !now) this.app.toast('Höchstens 12 Favoriten – entferne zuerst einen.', 'info');
        this.app.renderWorldSheet();
      } }, ico('star', 15), fav ? ' Favorit' : ' Merken'),
      h('button', { class: 'btn sm primary nv-manage', onclick: () => this.app.openPlace(here) }, ico('more', 15), ' Ort verwalten')));

    // search
    const q = h('input', { class: 'nv-q', type: 'search', placeholder: 'Ort oder Anlage suchen …', 'aria-label': 'Ort oder Anlage suchen', value: this.query, enterkeyhint: 'search' }) as HTMLInputElement;
    q.addEventListener('input', () => { this.query = q.value; this.app.renderWorldSheet(); });
    out.push(h('label', { class: 'nv-search' }, ico('search', 15), q));
    if (this.query.trim()) {
      const hits = search(s, this.query);
      out.push(h('div', { class: 'nv-hits' }, ...(hits.length ? hits.map((x) => h('button', { class: `nv-hit${x.locked ? ' locked' : ''}`, disabled: x.locked, onclick: () => {
        if (x.kind === 'facility') { this.go(x.site!); this.app.openFacility(x.site!, x.id); } else this.go(x.id);
      } }, ico(x.locked ? 'lock' : x.kind === 'facility' ? 'build' : 'map', 14), h('span', null, x.title), h('small', null, x.sub)))
        : [h('p', { class: 'tiny muted' }, 'Nichts gefunden.')])));
    }

    // new unlocks
    const fresh = freshUnlocks(s);
    if (fresh.length) {
      out.push(h('div', { class: 'ws-sub nv-newh' }, ico('spark', 12), ` Neu freigeschaltet (${fresh.length})`, h('span', { class: 'spacer' }),
        h('button', { class: 'link tiny', onclick: () => { markSeen(s); this.app.renderWorldSheet(); this.app.markNavBadge(); } }, 'Alle gesehen')));
      out.push(h('div', { class: 'nv-new' }, ...fresh.slice(0, 8).map((u) => h('button', { class: 'nv-hit new', onclick: () => {
        markSeen(s, [u.key]);
        this.app.markNavBadge();
        if (u.kind === 'gov') { this.go(u.node); this.app.openPlace(u.node); } else this.go(u.node);
      } }, ico(u.kind === 'gov' ? 'automation' : u.kind === 'site' ? 'check' : 'spark', 14), h('span', null, u.title), h('small', null, u.text)))));
    }

    // favourites + recent
    const favs = s.nav.fav.filter((id) => NODE_BY_ID[id]);
    out.push(h('div', { class: 'ws-sub' }, 'Favoriten'));
    out.push(favs.length ? h('div', { class: 'nv-row' }, ...favs.map((id) => this.placeBtn(id, id === here ? 'on' : ''))) : h('p', { class: 'tiny muted' }, 'Noch keine – „Merken“ speichert den aktuellen Ort.'));
    const rec = s.nav.recent.filter((id) => id !== here && NODE_BY_ID[id]);
    if (rec.length) {
      out.push(h('div', { class: 'ws-sub' }, 'Zuletzt besucht'));
      out.push(h('div', { class: 'nv-row' }, ...rec.map((id) => this.placeBtn(id))));
    }

    // scale ladder
    out.push(h('div', { class: 'ws-sub' }, 'Maßstab'));
    // only the next locked level is relevant; the ones beyond collapse into one line
    const steps = ladder(s, here);
    const firstLocked = steps.findIndex((x) => x.state === 'locked');
    const hidden = firstLocked >= 0 ? steps.length - firstLocked - 1 : 0;
    const shown = (hidden > 0 ? steps.slice(0, firstLocked + 1) : steps).reverse();
    if (hidden > 0) out.push(h('p', { class: 'tiny muted nv-more' }, `+ ${hidden} ${hidden === 1 ? 'weitere Ebene' : 'weitere Ebenen'} im späteren Spielverlauf`));
    out.push(h('ol', { class: 'nv-ladder' }, ...shown.map((st) => h('li', null,
      h('button', { class: `nv-step ${st.state}`, disabled: !st.node || st.state === 'here', onclick: () => st.node && this.go(st.node) },
        h('b', null, LEVEL_NAMES[st.level]), h('span', null, st.state === 'locked' ? '' : st.name),
        h('small', null, st.state === 'locked' ? st.note : st.state === 'here' ? `Hier · ${st.note}` : st.note),
        st.state === 'locked' ? ico('lock', 12) : null)))));

    // hierarchy tree with status
    const sum = exploredSummary(s);
    out.push(h('div', { class: 'ws-sub' }, h('button', { class: 'link', 'aria-expanded': String(this.treeOpen), onclick: () => { this.treeOpen = !this.treeOpen; this.app.renderWorldSheet(); } }, `Regionen & Standorte ${this.treeOpen ? '▾' : '▸'}`),
      h('span', { class: 'spacer' }), h('small', { class: 'muted' }, `${sum.open} erschlossen · ${sum.known} erkundet · ${sum.total} sichtbar`)));
    if (this.treeOpen) out.push(this.tree(here));
    out.push(h('p', { class: 'tiny muted' }, 'Tippen = ansehen. Wirtschaft, Erkundung und Ausbau eines Orts: „Ort verwalten“.'));
    return out;
  }

  private tree(here: string): HTMLElement {
    const s = this.s;
    const tree = h('div', { class: 'ws-tree', role: 'tree' });
    const path = new Set([...(NODE_BY_ID[here] ? [here] : []), ...this.ancestorIds(here)]);
    const walk = (id: string, depth: number) => {
      const n = NODE_BY_ID[id]!;
      const open = n.level === 'site' ? isOpen(s, id) : nodeOpenSites(s, id) > 0;
      const st = placeStatus(s, id);
      const tag = n.level === 'site'
        ? open ? 'erschlossen' : s.world.scan?.id === id ? 'Erkundung' : s.world.known[id] ? 'erkundet' : s.era < n.era ? 'gesperrt' : 'unerforscht'
        : open ? '' : 'unerforscht';
      tree.append(h('button', { class: `ws-node${id === here ? ' on' : ''}${open ? '' : ' dim'}${id !== here && path.has(id) ? ' path' : ''}`, role: 'treeitem', style: `--d:${depth};--c:${n.color}`,
        title: s.era < n.era ? `Gesperrt bis ${eraRef(n.era)}` : st,
        onclick: () => {
          this.go(id);
          this.app.zoomSeen.add(n.era); if (this.app.zoomSeen.size >= 8) s.secrets.zoom = 1;
        } },
        h('i'), h('span', null, n.name), tag ? h('em', { class: `tag t-${tag.replace(/\s/g, '')}` }, tag) : null, h('small', null, n.level === 'site' ? (open ? st : LEVEL_NAMES[n.level]) : st)));
      for (const c of children(id)) if (reachable(s, c.id)) walk(c.id, depth + 1);
    };
    walk(horizon(s), 0);
    return tree;
  }

  private ancestorIds(id: string): string[] {
    const out: string[] = [];
    let p = NODE_BY_ID[id]?.parent ?? null;
    while (p) { out.push(p); p = NODE_BY_ID[p]?.parent ?? null; }
    return out;
  }

  // ---------------------------------------------------------------- camera

  private camera(): HTMLElement[] {
    const w = this.app.world;
    const out: HTMLElement[] = [this.head('Kamera', w ? w.sceneTitle() : '')];
    if (!w) {
      out.push(h('p', { class: 'small muted' }, '3D-Darstellung nicht verfügbar – die 2D-Karte hat keine frei steuerbare Kamera.'));
      return out;
    }
    out.push(h('div', { class: 'ws-sub' }, 'Blickwinkel'));
    out.push(h('div', { class: 'ws-presets' }, ...w.presetNames().map((name, i) => h('button', { class: 'chip', onclick: () => { w.flyPreset(i); this.app.audio.play('toggle'); } }, name || `Ansicht ${i + 1}`))));
    const item = (icon: string, title: string, desc: string, run: () => void, cls: string) =>
      h('button', { class: `nv-cam ${cls}`, onclick: () => { run(); this.app.audio.play('toggle'); } }, ico(icon, 18), h('span', null, h('b', null, title), h('small', null, desc)));
    out.push(h('div', { class: 'ws-sub' }, 'Steuerung'));
    out.push(h('div', { class: 'nv-cams' },
      item('focus', 'Bauwerk fokussieren', 'Die Kamera fährt zur nächsten großen Anlage.', () => w.focusNext(), 'c-focus'),
      item('camera', 'Nächster Blickwinkel', 'Wechselt durch die Ansichten oben.', () => this.app.nextPreset(), 'c-next'),
      item('cinema', 'Kinomodus', 'Oberfläche aus, Kamera fliegt selbst. Beenden: Knopf oben rechts oder Esc.', () => { this.app.toggleWorldSheet(false); this.app.setCinematic(true); }, 'c-cine'),
      document.fullscreenEnabled ? item('fullscreen', document.fullscreenElement ? 'Vollbild verlassen' : 'Vollbild', 'Nur die Browserleisten verschwinden – das Spiel bleibt bedienbar.', () => this.app.toggleFullscreen(), 'c-fs') : null));
    out.push(h('p', { class: 'tiny muted' }, 'Ziehen dreht, zwei Finger / Mausrad zoomen. Weit herauszoomen wechselt auf die nächsthöhere Ebene.'));
    return out;
  }
}
