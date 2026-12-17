/**
 * Main UI shell. The 3D world is the centre of the screen; the interface sits
 * around it in calm, compact layers:
 *  - top bar: era badge with progress ring, resources (left rail on desktop),
 *  - guide banner: the most important advisor hint from the live state,
 *  - world dock: era views, camera presets, focus, cinematic mode, fullscreen,
 *  - action cluster: energy pulse and abilities (thumb zone on phones),
 *  - tab bar with progressive disclosure and a drawer for the panels,
 *  - cinematic sequences, event cards, toasts and modal flows.
 */
import { Big } from '../core/bignum';
import { BLD_BY_ID } from '../content/buildings';
import { ERAS } from '../content/eras';
import { EVENT_BY_ID } from '../content/events';
import { LAYERS } from '../content/prestige';
import { PROJECTS } from '../content/projects';
import { PRODUCIBLE, RES_BY_ID } from '../content/resources';
import { TECH_BY_ID } from '../content/techs';
import { buyBuilding, canAfford } from '../engine/economy';
import { resolveEvent, EVENT_TTL } from '../engine/events';
import { hasFeature } from '../engine/modifiers';
import type { OfflineSummary } from '../engine/offline';
import { isLayerUnlocked } from '../engine/prestige';
import { advanceEra, availableTechs, canAdvanceEra, eraProgress, eraRequirements, techCost } from '../engine/progression';
import { ABILITIES, abilityReady, click, useAbility } from '../engine/sim';
import type { AbilityId, GameState } from '../engine/state';
import type { Game } from '../game';
import { advise, type Hint } from './advisor';
import { fmt, fmtCount, fmtRate, fmtTime, h, resName, setText } from './dom';
import { ico, resGlyph } from './icons';
import { modal } from './modal';
import { simpleUi, type Panel } from './panel';
import { prefs, savePrefs } from './prefs';
import { evolutionDef, Sequences } from './sequences';
import { BuildPanel } from './panels/build';
import { ResearchPanel } from './panels/research';
import { AutomationPanel } from './panels/automation';
import { ExpansionPanel } from './panels/expansion';
import { PrestigePanel } from './panels/prestige';
import { MorePanel } from './panels/more';
import { SettingsPanel } from './panels/settings';
import { ChallengesPanel } from './panels/challenges';
import { AchievementsPanel } from './panels/achievements';
import { StatsPanel } from './panels/stats';
import { ArchivePanel } from './panels/archive';
import { DevPanel } from './panels/dev';
import { FacilityPanel, PlacePanel } from './panels/place';
import { CampaignPanel } from './panels/campaign';
import { FrontierPanel } from './panels/frontier';
import { fxText, RelicsPanel } from './panels/relics';
import { ChainsPanel } from './panels/chains';
import { RARITIES } from '../content/relics';
import { rarityOf, relicDef } from '../engine/relicfx';
import { ARTIFACT_BY_ID } from '../engine/artifacts';

const relicName = (id: string): string => relicDef(id)?.name ?? ARTIFACT_BY_ID[id]?.name ?? id;
import { BattleOverlay } from './battle';
import { currentChapter, currentMission, evaluateCampaign, nextTechStep, progressOf, type ChapterDef, type MissionDef } from '../engine/campaign';
import { WorldUI } from './worldui';
import { Navigator, type SheetMode } from './navigator';
import { freshUnlocks, markSeen, visit } from '../engine/nav';
import { NODE_BY_ID, children } from '../content/atlas';
import { isOpen, nodeOpenSites, primarySite, reachable } from '../engine/world';
import type { World } from '../render/world';
import type { WorldView } from '../render/api';

export type WorldApi = WorldView;
export interface AudioApi {
  unlock(): void;
  play(id: SfxId): void;
  setEra(era: number): void;
  applyVolumes(): void;
  state(): string;
  /** cinematic swell for sequences (optional) */
  cue?(kind: string): void;
  /** 0..1 game intensity for layered music (optional) */
  setIntensity?(x: number): void;
  /** dev: audition an era soundscape */
  previewEra?(era: number): void;
}
export type SfxId = 'click' | 'pulse' | 'buy' | 'buyBig' | 'research' | 'era' | 'prestige' | 'error' | 'event' | 'toggle' | 'achievement' | 'open' | 'close' | 'discharge' | 'launch';

const HINT_ICON: Record<Hint['kind'], string> = { world: 'world', goal: 'target', problem: 'info', build: 'build', research: 'research', prestige: 'prestige', automation: 'automation', ability: 'overdrive', project: 'expansion' };

/** phone-style layout (bottom sheet) vs. side drawer */
const sheetMQ = typeof matchMedia !== 'undefined' ? matchMedia('(max-width: 899px) and (min-height: 521px)') : null;
export const isSheetLayout = (): boolean => sheetMQ?.matches ?? false;

/** milestone snapshot for sequence triggers */
interface Marks { era: number; keyTechs: number; projDone: Set<string>; colonies: number; prestige: Record<string, number> }

export class App {
  root: HTMLElement;
  panels: Panel[] = [];
  tabs: Panel[] = [];
  current: Panel | null = null;
  seq: Sequences;
  hints: Hint[] = [];
  private drawer!: HTMLElement;
  private drawerBody!: HTMLElement;
  private drawerTitle!: HTMLElement;
  private drawerIcon!: HTMLElement;
  private tabbar!: HTMLElement;
  private resStrip!: HTMLElement;
  private chips = new Map<string, { el: HTMLElement; v: HTMLElement; r: HTMLElement; have: Big; net: Big; cap: Big | null; t: number; last: string }>();
  private eraBadge!: HTMLElement;
  private guideEl!: HTMLElement;
  private dockEl!: HTMLElement;
  private wsheet!: HTMLElement;
  private actionsEl!: HTMLElement;
  private toastsEl!: HTMLElement;
  private cineBars!: HTMLElement;
  private cineExit!: HTMLButtonElement;
  private cineDim = 0;
  private cineHinted = false;
  private viewTag!: HTMLElement;
  private focusTag!: HTMLElement;
  private eventEl: HTMLElement | null = null;
  private eventId = '';
  private lastEra = 0;
  private testFlag!: HTMLElement;
  private tabSeen = new Set<string>();
  private originClicks = 0;
  zoomSeen = new Set<number>();
  nav = new Navigator(this);
  private marks: Marks | null = null;
  private hintAt = 0;
  private _world: WorldApi | null = null;
  wui!: WorldUI;
  private tick5 = 0;
  readonly battle = new BattleOverlay(this);

  constructor(public game: Game, world: WorldApi | null, public audio: AudioApi) {
    this.root = document.getElementById('ui')!;
    this.seq = new Sequences(this);
    const more = new MorePanel(this);
    this.panels = [
      new BuildPanel(this), new ResearchPanel(this), new AutomationPanel(this), new ExpansionPanel(this), new PrestigePanel(this), more,
      new CampaignPanel(this), new FrontierPanel(this), new RelicsPanel(this), new ChainsPanel(this), new ChallengesPanel(this), new AchievementsPanel(this), new StatsPanel(this), new ArchivePanel(this), new SettingsPanel(this), new DevPanel(this),
      new PlacePanel(this), new FacilityPanel(this),
    ];
    this.tabs = this.panels.slice(0, 6);
    try { for (const t of JSON.parse(localStorage.getItem('aeon.tabsSeen') ?? '[]') as string[]) this.tabSeen.add(t); } catch { /* ignore */ }
    this.build();
    this.world = world;
    this.seedNav();
    game.on((e) => {
      if (e.type === 'toast') this.toast(e.text, e.kind);
      else if (e.type === 'offline') void this.showOffline(e.summary);
      else if (e.type === 'loaded' || e.type === 'reset') { this.seedNav(); this.campSilent = true; this.lastEra = this.game.state.era; this.marks = null; this.rebuildChips(); this.current?.invalidate(); this.audio.setEra(this.game.state.era); }
      else if (e.type === 'log') this.onLog();
    });
    this.lastEra = game.state.era;
    setInterval(() => this.update(), 200);
    this.update();
    this.animateValues();
    document.addEventListener('pointerdown', () => this.audio.unlock(), { once: false, passive: true });
    document.addEventListener('keydown', (e) => this.onKey(e));
    document.addEventListener('fullscreenchange', () => document.body.classList.toggle('is-fs', !!document.fullscreenElement));
  }

  get world(): WorldApi | null { return this._world; }
  /** the WebGL world (dev tools that need the 3D camera, effects, screenshots) */
  get world3d(): World | null { return this._world?.kind === '3d' ? (this._world as World) : null; }
  set world(w: WorldApi | null) {
    this._world = w;
    if (!w) return;
    w.onFocus = (name) => this.showFocus(name);
    w.onScene = () => this.renderWorldSheet();
    w.onPins = (p) => this.wui.setPins(p);
    w.onSelect = (sel) => { if (this.cinematic) { this.wakeCineExit(); return; } if (sel.kind === 'building') this.openFacility(sel.site, sel.id); else this.selectNode(sel.id); };
    w.onZoomOut = () => this.wui.goUp();
    w.onNode = () => this.onPlaceChanged();
    this.onPlaceChanged();
  }

  // ------------------------------------------------------------ places (world navigation)

  /** the atlas node the world shows */
  get place(): string {
    return this._world?.node ?? this.game.state.world.view;
  }

  /** navigate the world to a place (site or map) */
  go(id: string): void {
    const s = this.game.state;
    if (!NODE_BY_ID[id]) return;
    if (!reachable(s, id)) { this.toast('Dieser Ort liegt noch jenseits des Bekannten.', 'info'); return; }
    if (this._world) this._world.showNode(id, true);
    else { s.world.view = id; this.onPlaceChanged(); }
  }

  /** a place was tapped: enter it if something is built there, otherwise show what can be done */
  selectNode(id: string): void {
    const s = this.game.state;
    const n = NODE_BY_ID[id];
    if (!n) return;
    const open = n.level === 'site' ? isOpen(s, id) : nodeOpenSites(s, id) > 0;
    if (open || (n.level !== 'site' && reachable(s, id) && children(id).length)) { this.go(id); this.audio.play('toggle'); }
    else this.openPlace(id);
  }

  openPlace(id: string): void {
    const p = this.panel<PlacePanel>('place');
    p.node = id === this.place ? null : id;
    p.invalidate();
    this.open('place');
  }

  openFacility(site: string, bid: string): void {
    const p = this.panel<FacilityPanel>('facility');
    p.site = site; p.bid = bid;
    p.invalidate();
    this.open('facility');
  }

  private onPlaceChanged(): void {
    this.wui?.reset();
    visit(this.game.state, this.place);
    const pp = this.panel<PlacePanel>('place');
    if (this.current === pp) { pp.node = null; pp.invalidate(); }
    if (this.wsheet?.classList.contains('open')) this.renderWorldSheet();
  }

  panel<T extends Panel>(id: string): T { return this.panels.find((p) => p.id === id) as T; }

  buildingName(id: string): string { return BLD_BY_ID[id]?.name ?? id; }

  prestigeFlash(_color: string): void { this.world?.pulse(); }

  // ------------------------------------------------------------ layout

  private build(): void {
    const top = h('header', { class: 'topbar' });
    this.eraBadge = h('button', { class: 'era-badge', onclick: () => this.showEraInfo(), title: 'Zeitalter-Details', 'aria-label': 'Zeitalter-Details' },
      h('div', { class: 'era-ring' }, h('div', { html: '<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15.5" fill="none" stroke="rgba(255,255,255,.1)" stroke-width="2.4"/><circle class="arc" cx="18" cy="18" r="15.5" fill="none" stroke="var(--accent)" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="97.4" stroke-dashoffset="97.4"/></svg>' }), h('b', { class: 'eranum' }, '1')),
      h('div', { class: 'era-name' }, h('strong', { class: 'en' }, ''), h('small', { class: 'es' }, '')));
    const logo = h('button', { class: 'logo', title: 'Aeon', 'aria-label': 'Aeon-Symbol', onclick: () => this.originTap(), html: '<svg viewBox="0 0 32 32" width="22" height="22" aria-hidden="true"><path d="M16 3 28 26H4z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9.5 19.5h13" stroke="currentColor" stroke-width="1.6"/><circle cx="16" cy="15" r="2.2" fill="currentColor"/></svg>' });
    this.resStrip = h('div', { class: 'res-strip', role: 'list', 'aria-label': 'Ressourcen' });
    const gear = h('button', { class: 'icon-btn', title: 'Einstellungen', 'aria-label': 'Einstellungen', onclick: () => this.open('settings') }, ico('settings', 19));
    top.append(logo, this.eraBadge, this.resStrip, gear);
    this.testFlag = h('div', { class: 'test-flag', style: 'display:none' }, 'Testprofil · Speicherstand geschützt');

    // guide banner (advisor's top hint)
    // guide band: the current mission (tap = go there) or the advisor's top hint; the side
    // button opens campaign + advisor overview
    this.guideEl = h('div', { class: 'guide' },
      h('button', { class: 'g-main', onclick: () => this.guideTap() }, h('span', { class: 'gi' }), h('span', { class: 'gt' }), h('span', { class: 'bar' }, h('i')), h('span', { class: 'gn num' })),
      h('button', { class: 'g-more', title: 'Kampagne und Berater', 'aria-label': 'Kampagne und Berater', onclick: () => this.open('campaign') }, ico('chevron', 14)));

    // world dock
    this.dockEl = h('nav', { class: 'wdock', 'aria-label': 'Welt-Steuerung' });
    // labelled: world navigation, camera, cinema – three distinct tools
    const dockBtn = (icon: string, label: string, title: string, run: () => void, cls = '') => h('button', { class: `dbtn ${cls}`, title, 'aria-label': title, onclick: () => { run(); this.audio.play('toggle'); } }, ico(icon, 18), h('span', { class: 'dl' }, label));
    this.dockEl.append(
      dockBtn('map', 'Karte', 'Navigator: Orte, Suche, Favoriten', () => this.toggleWorldSheet(undefined, 'nav'), 'd-world'),
      dockBtn('camera', 'Kamera', 'Kamera: Blickwinkel, Fokus, Vollbild', () => this.toggleWorldSheet(undefined, 'cam'), 'd-cam'),
      dockBtn('cinema', 'Kino', 'Kinomodus (Oberfläche aus)', () => this.setCinematic(true), 'd-cine'),
    );
    this.navBadge = h('b', { class: 'nbadge num', style: 'display:none' });
    this.dockEl.querySelector('.d-world')!.append(this.navBadge);
    this.wsheet = h('section', { class: 'wsheet', 'aria-label': 'Navigator' });
    this.viewTag = h('button', { class: 'view-tag', style: 'display:none', onclick: () => { if (this.world) this.world.followEra(); else this.go(primarySite(this.game.state, this.game.state.era)); this.renderWorldSheet(); } });
    this.focusTag = h('div', { class: 'focus-tag' });

    // actions
    this.actionsEl = h('div', { class: 'actions' });
    const pulse = h('button', { class: 'pulse', 'aria-label': 'Energieimpuls', title: 'Energieimpuls (Leertaste)' }, h('span', { class: 'pr' }), ico('pulse', 28), h('small', { class: 'pv num' }, ''));
    pulse.addEventListener('pointerdown', (e) => this.doPulse(e.clientX, e.clientY));
    this.actionsEl.append(pulse);
    for (const id of ['overdrive', 'surge', 'timewarp'] as AbilityId[]) {
      const def = ABILITIES[id];
      const b = h('button', { class: 'ability', 'data-ab': id, title: `${def.name}: ${def.desc}`, 'aria-label': def.name, onclick: () => this.doAbility(id) }, h('div', { class: 'cd', style: 'transform:scaleY(0)' }), ico(id, 20), h('small', { class: 'num' }, ''));
      this.actionsEl.append(b);
    }

    // tabs + drawer
    this.tabbar = h('nav', { class: 'tabbar', role: 'tablist' });
    for (const p of this.tabs) {
      const b = h('button', { role: 'tab', 'data-tab': p.id, onclick: () => this.toggle(p.id) }, h('span', { class: 'ti' }, ico(p.icon, 21)), h('span', { class: 'tl' }, p.title));
      this.tabbar.append(b);
    }
    this.drawerTitle = h('h2');
    this.drawerIcon = h('span', { class: 'dh-ico' });
    this.drawerBody = h('div', { class: 'drawer-body' });
    this.drawer = h('section', { class: 'drawer', 'aria-live': 'polite' },
      h('div', { class: 'drawer-grip', onclick: () => this.close() }),
      h('div', { class: 'drawer-head' }, this.drawerIcon, this.drawerTitle, h('button', { class: 'icon-btn sm', 'aria-label': 'Schließen', onclick: () => this.close() }, ico('close', 16))),
      this.drawerBody);
    this.toastsEl = h('div', { class: 'toasts', 'aria-live': 'polite' });
    // cinematic mode chrome lives outside #ui (which it hides): letterbox bars
    // below, the exit button above everything – never covered, always tappable
    this.cineBars = h('div', { class: 'cine-bars', 'aria-hidden': 'true' }, h('i', { class: 'top' }), h('i', { class: 'bottom' }));
    this.cineExit = h('button', { class: 'cine-exit', onclick: () => this.setCinematic(false), 'aria-label': 'Kinomodus beenden', title: 'Kinomodus beenden (Esc)' },
      ico('close', 18), h('span', { class: 'ce-l' }, 'Kinomodus beenden'), h('kbd', { class: 'ce-k' }, 'Esc'));
    document.body.append(this.cineBars, this.cineExit);
    // any touch while cinematic brightens the (always visible) exit button
    window.addEventListener('pointerdown', (e) => { if (this.cinematic && e.target !== this.cineExit) this.wakeCineExit(); }, { capture: true, passive: true });
    this.wui = new WorldUI(this);
    this.root.append(this.wui.pinsEl, top, this.wui.bar, this.testFlag, this.guideEl, this.dockEl, this.wsheet, this.viewTag, this.focusTag, this.actionsEl, this.drawer, this.tabbar, this.toastsEl);
    this.rebuildChips();
    this.renderWorldSheet();
    // swipe down on grip to close
    let y0 = 0;
    this.drawer.addEventListener('touchstart', (e) => { y0 = e.touches[0]!.clientY; }, { passive: true });
    this.drawer.addEventListener('touchend', (e) => {
      const dy = e.changedTouches[0]!.clientY - y0;
      if (dy > 90 && this.drawerBody.scrollTop <= 0) this.close();
    }, { passive: true });
    sheetMQ?.addEventListener('change', () => this.placeActions());
  }

  private rebuildChips(): void {
    this.resStrip.replaceChildren();
    this.chips.clear();
  }

  private ensureChip(id: string) {
    let c = this.chips.get(id);
    if (!c) {
      const r = RES_BY_ID[id]!;
      const v = h('span', { class: 'v num' }, '0');
      const rr = h('span', { class: 'r num' }, '');
      const el = h('button', { class: `res-chip${r.meta ? ' meta' : ''}`, role: 'listitem', title: `${r.name} – ${r.desc}`, 'aria-label': r.name, onclick: () => this.showResource(id) },
        h('span', { class: 'ic', style: `color:${r.color}` }, resGlyph(id, 16)), h('span', { class: 'nm' }, r.name), h('span', { class: 'vals' }, v, rr));
      c = { el, v, r: rr, have: Big.ZERO, net: Big.ZERO, cap: null, t: 0, last: '' };
      this.chips.set(id, c);
      const order = PRODUCIBLE.map((x) => x.id).concat(['echoes', 'sparks', 'cores', 'shards', 'ip']);
      const after = [...this.chips.keys()].sort((a, b) => order.indexOf(a) - order.indexOf(b));
      this.resStrip.replaceChildren(...after.map((k) => this.chips.get(k)!.el));
    }
    return c;
  }

  /** smooth counters between the 5 Hz UI ticks: have + net·dt, clamped to capacity */
  private animateValues(): void {
    let lastFrame = 0;
    const step = (t: number) => {
      requestAnimationFrame(step);
      if (t - lastFrame < 66 || document.hidden || prefs.reducedMotion || prefs.powerSave) return;
      lastFrame = t;
      const now = performance.now();
      for (const c of this.chips.values()) {
        if (c.el.style.display === 'none' || c.net.isZero()) continue;
        const dt = Math.min(0.4, (now - c.t) / 1000);
        let v = c.have.add(c.net.mul(dt));
        if (v.isNeg()) v = Big.ZERO;
        if (c.cap && v.gt(c.cap)) v = c.cap;
        const txt = fmt(v);
        if (txt !== c.last) { c.v.textContent = txt; c.last = txt; }
      }
    };
    requestAnimationFrame(step);
  }

  // ------------------------------------------------------------ world dock

  toggleWorldSheet(force?: boolean, mode?: SheetMode): void {
    const isOpenNow = this.wsheet.classList.contains('open');
    const switching = !!mode && isOpenNow && mode !== this.nav.mode;
    const open = force ?? (switching ? true : !isOpenNow);
    if (mode) this.nav.mode = mode;
    if (open && this.cinematic) this.setCinematic(false);
    if (open) { this.renderWorldSheet(); if (isSheetLayout()) this.close(); }
    this.wsheet.classList.toggle('open', open);
    this.wsheet.classList.toggle('cam', this.nav.mode === 'cam');
    this.dockEl.querySelector('.d-world')?.classList.toggle('on', open && this.nav.mode === 'nav');
    this.dockEl.querySelector('.d-cam')?.classList.toggle('on', open && this.nav.mode === 'cam');
  }

  renderWorldSheet(): void {
    if (!this.wsheet) return;
    this.nav.render(this.wsheet);
    this.markNavBadge();
  }

  private navBadge!: HTMLElement;
  private navBadgeN = -1;
  /** count of unlocks the player has not looked at yet, on the "Karte" button */
  markNavBadge(): void {
    if (!this.navBadge) return;
    const n = freshUnlocks(this.game.state).length;
    if (n === this.navBadgeN) return;
    this.navBadgeN = n;
    this.navBadge.textContent = n > 9 ? '9+' : String(n);
    this.navBadge.style.display = n ? '' : 'none';
  }

  /** a save without navigation memory (new game, migrated save): current unlocks count as seen */
  private seedNav(): void {
    const s = this.game.state;
    if (!Object.keys(s.nav.seen).length) markSeen(s);
    this.navBadgeN = -1;
    this.markNavBadge();
  }

  nextPreset(): void {
    const w = this.world;
    if (!w) return;
    const n = w.presetNames().length;
    if (!n) return;
    this.presetIdx = (this.presetIdx + 1) % n;
    w.flyPreset(this.presetIdx);
    this.showFocus(w.presetNames()[this.presetIdx] || `Ansicht ${this.presetIdx + 1}`);
  }
  private presetIdx = 0;

  private focusTimer = 0;
  private showFocus(name: string): void {
    if (!name) return;
    setText(this.focusTag, name);
    this.focusTag.classList.add('on');
    clearTimeout(this.focusTimer);
    this.focusTimer = window.setTimeout(() => this.focusTag.classList.remove('on'), 2600);
  }

  get cinematic(): boolean { return document.body.classList.contains('cinematic'); }

  /**
   * Cinematic mode (UI hidden, letterbox, camera autopilot) – distinct from
   * fullscreen, which only hides the browser chrome and keeps the game UI.
   * Idempotent; leaving restores the UI and the previous camera pose.
   */
  setCinematic(on: boolean): void {
    if (on === this.cinematic) return;
    document.body.classList.toggle('cinematic', on);
    this.world?.setCinematic(on);
    clearTimeout(this.cineDim);
    if (on) {
      this.close();
      this.toggleWorldSheet(false);
      this.wakeCineExit();
      if (!this.cineHinted) { this.cineHinted = true; this.toast(matchMedia('(pointer: coarse)').matches ? 'Kinomodus – oben rechts auf „Beenden“ tippen, um zurückzukehren.' : 'Kinomodus – Esc oder „Beenden“ oben rechts kehrt zurück.', 'info'); }
    } else {
      this.cineExit.classList.remove('wake');
      this.update();
    }
  }

  /** the exit button is always visible; after a few seconds it dims, any touch brightens it again */
  wakeCineExit(): void {
    if (!this.cinematic) return;
    this.cineExit.classList.add('wake');
    clearTimeout(this.cineDim);
    this.cineDim = window.setTimeout(() => this.cineExit.classList.remove('wake'), 4000);
  }

  toggleFullscreen(): void {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => undefined);
  }

  // ------------------------------------------------------------ drawer

  open(id: string): void {
    const p = this.panels.find((x) => x.id === id);
    if (!p) return;
    if (this.cinematic) this.setCinematic(false); // any UI request ends the cinematic mode
    if (this.current !== p) {
      this.current = p;
      this.drawerBody.replaceChildren(p.el);
      p.onShow();
    }
    this.drawerIcon.replaceChildren(ico(p.icon, 18));
    this.drawer.classList.add('open');
    document.body.classList.add('drawer-open');
    this.drawer.classList.toggle('wide', p.wide);
    this.drawer.classList.toggle('tall', p.tall);
    this.tabSeen.add(p.id);
    try { localStorage.setItem('aeon.tabsSeen', JSON.stringify([...this.tabSeen])); } catch { /* ignore */ }
    this.markTabs();
    p.refresh();
    setText(this.drawerTitle, p.title);
    this.audio.play('open');
    if (isSheetLayout()) this.toggleWorldSheet(false);
    this.placeActions();
  }

  close(): void {
    if (!this.drawer.classList.contains('open')) return;
    this.drawer.classList.remove('open');
    document.body.classList.remove('drawer-open');
    this.current = null;
    this.markTabs();
    this.audio.play('close');
    this.placeActions();
  }

  /** on phones the action cluster rides on top of the open sheet (or hides for tall panels) */
  private placeActions(): void {
    const open = this.drawer.classList.contains('open');
    const sheet = isSheetLayout();
    this.actionsEl.style.bottom = open && sheet ? 'calc(58vh + var(--tabbar-h) + var(--safe-bottom) + 12px)' : '';
    this.actionsEl.style.display = open && sheet && this.current?.tall ? 'none' : '';
  }

  toggle(id: string): void {
    if (this.current?.id === id && this.drawer.classList.contains('open')) this.close();
    else this.open(id);
  }

  private markTabs(): void {
    const moreIds = ['more', 'campaign', 'frontier', 'challenges', 'achievements', 'stats', 'archive', 'settings', 'dev'];
    this.tabbar.querySelectorAll('button').forEach((b) => {
      const t = b.getAttribute('data-tab')!;
      const on = !!this.current && (this.current.id === t || (t === 'more' && moreIds.includes(this.current.id)));
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
    });
  }

  // ------------------------------------------------------------ update loop

  /** body class for the beginner/expert view (CSS hides .x-only) */
  applyUiMode(): void {
    document.body.classList.toggle('ui-simple', simpleUi(this.game.state));
  }

  update(): void {
    const s = this.game.state;
    this.applyUiMode();
    const rates = this.game.rates;
    // era badge
    const era = ERAS[s.era - 1]!;
    const de = document.documentElement.style;
    de.setProperty('--accent', era.palette.accent);
    de.setProperty('--glow', era.palette.glow);
    setText(this.eraBadge.querySelector('.eranum')!, String(s.era));
    setText(this.eraBadge.querySelector('.en')!, era.name);
    setText(this.eraBadge.querySelector('.es')!, era.subtitle);
    const prog = eraProgress(s);
    (this.eraBadge.querySelector('.arc') as SVGCircleElement).setAttribute('stroke-dashoffset', String(97.4 * (1 - prog)));
    this.testFlag.style.display = s.meta.isTest ? '' : 'none';
    // resources: show unlocked ones with any amount or rate
    const now = performance.now();
    for (const r of PRODUCIBLE) {
      const have = s.res[r.id] ?? Big.ZERO;
      const net = rates.net[r.id] ?? Big.ZERO;
      // once shown, a chip stays (no strip reflow when a value touches zero)
      const show = r.era <= s.era && (!have.isZero() || !net.isZero() || r.id === 'energy' || this.chips.has(r.id));
      if (!show) { const c = this.chips.get(r.id); if (c) c.el.style.display = 'none'; continue; }
      const c = this.ensureChip(r.id);
      c.el.style.display = '';
      c.have = have; c.net = net; c.t = now; c.cap = rates.caps[r.id] ?? null;
      c.last = fmt(have);
      c.v.textContent = c.last;
      setText(c.r, net.isZero() ? '\u00a0' : fmtRate(net));
      c.r.classList.toggle('neg', net.isNeg());
      c.el.classList.toggle('capped', !!c.cap && have.gte(c.cap.mul(0.999)));
      c.el.classList.toggle('short', rates.bottlenecks.includes(r.id));
    }
    for (const l of ['echoes', 'sparks', 'cores', 'shards', 'ip']) {
      const v = s.res[l] ?? Big.ZERO;
      if (v.isZero() && !this.chips.has(l)) continue;
      const c = this.ensureChip(l);
      c.el.style.display = '';
      c.have = v; c.net = Big.ZERO;
      setText(c.v, fmt(v));
    }
    // advisor: recompute ~1 Hz (cheap, but no need for 5 Hz)
    if (now - this.hintAt > 1000) { this.hintAt = now; this.hints = advise(s, rates); }
    this.updateGuide();
    this.updateCampaign();
    // world view tag (manual view of another era)
    const w = this.world;
    {
      const front = primarySite(s, s.era);
      const away = this.place !== front && (!w || w.manual);
      this.viewTag.style.display = away ? '' : 'none';
      if (away) setText(this.viewTag, `Zur Front: ${NODE_BY_ID[front]?.name ?? ''}`);
    }
    // abilities
    this.actionsEl.querySelectorAll<HTMLElement>('.ability').forEach((b) => {
      const id = b.getAttribute('data-ab') as AbilityId;
      const def = ABILITIES[id];
      const unlocked = hasFeature(s, def.feature);
      b.style.display = unlocked ? '' : 'none';
      if (!unlocked) return;
      const a = s.abilities[id];
      (b.querySelector('.cd') as HTMLElement).style.transform = `scaleY(${a.cd > 0 ? a.cd / def.cd : 0})`;
      setText(b.querySelector('small')!, a.active > 0 ? `${Math.ceil(a.active)}s` : a.cd > 0 ? `${Math.ceil(a.cd)}s` : '');
      b.classList.toggle('active', a.active > 0);
      b.classList.toggle('ready', abilityReady(s, id));
      (b as HTMLButtonElement).disabled = !abilityReady(s, id);
    });
    // tabs visibility + badges
    this.tabbar.querySelectorAll('button').forEach((b) => {
      const p = this.panels.find((x) => x.id === b.getAttribute('data-tab'))!;
      const vis = p.visible();
      (b as HTMLElement).style.display = vis ? '' : 'none';
      const showDot = vis && p.badge();
      let dot = b.querySelector('.dot');
      if (showDot && !dot) { dot = h('i', { class: 'dot' }); b.append(dot); }
      if (!showDot && dot) dot.remove();
      b.classList.toggle('new', vis && !this.tabSeen.has(p.id));
    });
    this.updateEvent();
    // era change
    if (s.era !== this.lastEra) {
      const up = s.era > this.lastEra;
      this.lastEra = s.era;
      this.audio.setEra(s.era);
      if (up) this.eraFlash(s.era);
      if (this.wsheet.classList.contains('open') && !this.wsheet.contains(document.activeElement)) this.renderWorldSheet();
    }
    if ((this.tick5 = (this.tick5 + 1) % 5) === 0) this.markNavBadge();
    // music intensity: era progress, active abilities, evolution ready
    const anyActive = (['overdrive', 'surge', 'timewarp'] as AbilityId[]).some((id) => s.abilities[id].active > 0);
    this.audio.setIntensity?.(canAdvanceEra(s) ? 1 : Math.min(0.95, 0.15 + prog * 0.75 + (anyActive ? 0.25 : 0)));
    this.checkMilestones(s);
    this.presentFinds(s);
    if (this.current && this.drawer.classList.contains('open')) { this.current.refresh(); setText(this.drawerTitle, this.current.title); }
    this.wui.update();
  }

  /** the mission the guide shows (null: campaign hidden or complete) */
  get mission(): MissionDef | null {
    const s = this.game.state;
    return s.campaign.hidden ? null : currentMission(s);
  }

  private guideTap(): void {
    const m = this.mission;
    if (m) this.goMission(m); else this.showAdvisor();
  }

  private updateGuide(): void {
    const s = this.game.state;
    const g = this.guideEl;
    const m = this.mission;
    const gi = g.querySelector('.gi')!;
    const gn = g.querySelector('.gn')!;
    const bar = g.querySelector('.bar i') as HTMLElement;
    if (m) {
      const c = currentChapter(s)!;
      if (g.dataset.k !== `m:${m.id}`) {
        g.dataset.k = `m:${m.id}`;
        g.className = 'guide k-mission';
        gi.replaceChildren(h('b', { class: 'gch num' }, String(c.n)));
        setText(g.querySelector('.gt')!, m.title);
        (g.querySelector('.g-main') as HTMLElement).title = `Kapitel ${c.n}: ${c.title} – ${m.text}`;
      }
      const p = m.goal(s);
      const f = progressOf(s, m);
      setText(gn, p.log ? `${Math.round(f * 100)} %` : `${fmtCount(Math.min(p.have, p.need))}/${fmtCount(p.need)}`);
      bar.style.width = `${(f * 100).toFixed(1)}%`;
      this.markMissionTab(m);
      return;
    }
    this.markMissionTab(null);
    const off = !prefs.advisor;
    // with the advisor off, only the era goal / evolution is shown
    const top = (off ? this.hints.filter((x) => x.kind === 'goal') : this.hints)[0];
    const req = eraRequirements(s);
    let frac = eraProgress(s);
    if (!req) frac = Math.min(1, Math.max(0, (s.res.existence ?? Big.ZERO).add(1).log10() / 18));
    const text = top ? top.title : req ? '' : isLayerUnlocked(s, 'infinity') ? 'Die Unendlichkeit liegt in Reichweite.' : 'Erreiche die Omega-Schwelle der Existenzenergie (1e18).';
    const key = top?.kind ?? 'none';
    if (g.dataset.k !== key) {
      g.dataset.k = key;
      g.className = `guide k-${key}${top?.id === 'advance' ? ' ready' : ''}`;
      gi.replaceChildren(top?.res ? resGlyph(top.res, 15, RES_BY_ID[top.res]?.color) : ico(top ? HINT_ICON[top.kind] : 'target', 15));
      (g.querySelector('.g-main') as HTMLElement).title = 'Berater';
    }
    g.classList.toggle('ready', top?.id === 'advance');
    setText(g.querySelector('.gt')!, text);
    const extra = off ? 0 : this.hints.length - 1;
    setText(gn, extra > 0 ? `+${extra}` : '');
    bar.style.width = `${(frac * 100).toFixed(1)}%`;
  }

  private mtTab = '';
  /** the tab where the current mission is done carries a marker */
  private markMissionTab(m: MissionDef | null): void {
    const p = m?.go?.panel;
    const tab = p ? (this.tabs.some((t) => t.id === p) ? p : 'more') : '';
    if (tab === this.mtTab) return;
    this.mtTab = tab;
    this.tabbar.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.classList.toggle('mt', b.dataset.tab === tab));
  }

  /** close-up of a megaproject: go to the site where it stands, then fly to it */
  viewProject(id: string): void {
    const p = PROJECTS.find((x) => x.id === id);
    if (!p) return;
    const site = primarySite(this.game.state, p.era);
    this.close();
    const here = this.place === site;
    if (!here) this.go(site);
    window.setTimeout(() => this.world?.focusOn(id), here ? 0 : 1800);
  }

  /** take the player to where a mission is done and highlight the control */
  goMission(m: MissionDef): void {
    const t = m.go;
    if (!t) return;
    if (this.cinematic) this.setCinematic(false);
    if (t.pulse) { this.close(); this.toggleWorldSheet(false); this.highlight(this.actionsEl.querySelector('.pulse')); return; }
    if (t.era) { this.close(); this.highlight(this.eraBadge); this.showEraInfo(); return; }
    if (t.nav) { this.toggleWorldSheet(true, 'nav'); this.highlight(this.dockEl.querySelector('.d-world')); return; }
    if (t.place) { this.go(t.place); return; }
    // the control needs a research first: lead to the next researchable step instead of a locked panel
    if (t.tech && !this.game.state.techs[t.tech]) {
      const step = nextTechStep(this.game.state, t.tech) ?? t.tech;
      this.goMission({ ...m, go: { panel: 'research', sel: `[data-tech="${step}"]` } });
      return;
    }
    if (t.panel) {
      const p = this.panels.find((x) => x.id === t.panel);
      if (!p || !p.visible()) { this.toast(`${m.title}: ${m.text}`, 'info'); return; }
      this.open(t.panel);
      if (!t.sel) { this.highlight(this.tabbar.querySelector(`[data-tab="${t.panel}"]`)); return; }
      // after the panel has (re)built
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const el = this.drawerBody.querySelector<HTMLElement>(t.sel!);
        if (el) { el.scrollIntoView({ block: 'center', behavior: prefs.reducedMotion ? 'auto' : 'smooth' }); this.highlight(el.querySelector('.bbtn, .btn.primary, .btn.gold') ?? el.querySelector('.btn') ?? el); }
        else this.toast(m.text, 'info');
      }));
    }
  }

  private hlTimer = 0;
  private hlEl: Element | null = null;
  highlight(el: Element | null): void {
    this.hlEl?.classList.remove('mhl');
    clearTimeout(this.hlTimer);
    if (!el) return;
    el.classList.remove('mhl');
    void (el as HTMLElement).offsetWidth;
    el.classList.add('mhl');
    this.hlEl = el;
    this.hlTimer = window.setTimeout(() => el.classList.remove('mhl'), 4200);
  }

  private campSilent = true;
  private campAt = 0;
  /** 1 Hz: mark fulfilled missions, pay rewards, announce, open new chapter cards */
  private updateCampaign(): void {
    const s = this.game.state;
    const now = performance.now();
    if (now - this.campAt < 1000) return;
    this.campAt = now;
    const silent = this.campSilent;
    this.campSilent = false;
    const evs = evaluateCampaign(s, silent);
    if (!silent && evs.length) {
      for (const e of evs.slice(0, 3)) {
        if (e.kind === 'chapter') { this.toast(`${e.title} abgeschlossen`, 'good'); this.audio.play('achievement'); }
        else if (!s.campaign.hidden || e.side) this.toast(`${e.side ? 'Nebenziel' : 'Mission'} erfüllt: ${e.title}${e.reward ? ` · ${e.reward}` : ''}`, 'good');
      }
      if (!s.campaign.hidden) this.audio.play('buy');
    }
    // a new chapter begins: short story card (once per chapter, not while something else is shown)
    const c = currentChapter(s);
    if (c && c.n > s.campaign.seenCh) {
      // a brand-new game opens with the chapter-1 card (start explanation); later chapters
      // announce themselves without blocking; saves from before the campaign just catch up
      const fresh = c.n === 1 && s.campaign.seenCh === 0;
      if (fresh && !s.campaign.hidden) {
        if (!this.cinematic && !document.body.classList.contains('in-seq') && !document.querySelector('.modal-back')) { s.campaign.seenCh = 1; this.showChapterCard(c, false); }
      } else if (s.campaign.hidden || silent) s.campaign.seenCh = c.n;
      else {
        s.campaign.seenCh = c.n;
        this.toast(`Neues Kapitel ${c.n}: ${c.title} – ${c.story}`, 'info');
      }
    }
  }

  /** chapter card: story, goals, start / hide campaign (replay = only reading) */
  showChapterCard(c: ChapterDef, replay: boolean): void {
    const s = this.game.state;
    const body: Node[] = [
      h('p', { class: 'muted small' }, `Kapitel ${c.n} von 15 · ${c.sub}`),
      h('p', { class: 'lead' }, c.story),
      h('ol', { class: 'cgoals' }, ...c.missions.map((m) => h('li', null, h('b', null, m.title), h('span', { class: 'small muted' }, ` – ${m.text}`)))),
    ];
    if (c.n === 1 && !replay) body.push(h('p', { class: 'small' }, 'Die Leiste oben zeigt immer die aktuelle Mission – antippen führt direkt dorthin. Alle Kapitel, Nebenziele und der Berater: Pfeil rechts daneben oder „Mehr → Kampagne“.'));
    const btns = replay ? [{ label: 'Schließen', cls: 'primary', value: '' }]
      : [{ label: 'Kampagne ausblenden', cls: 'ghost', value: 'hide' }, { label: 'Los geht\u2019s', cls: 'primary', value: 'go' }];
    void modal(`${c.title}`, body, btns).then((v) => {
      if (v === 'hide') { s.campaign.hidden = true; this.toast('Kampagne ausgeblendet – jederzeit unter „Mehr → Kampagne“ wieder einblendbar.', 'info'); }
      else if (v === 'go') { const m = currentMission(s); if (m) this.goMission(m); }
    });
  }

  /** advisor sheet: all current hints with a reason and a direct action */
  showAdvisor(): void {
    if (this.cinematic) this.setCinematic(false);
    const s = this.game.state;
    const hints = advise(s, this.game.rates);
    let close: (v: string) => void = () => undefined;
    const list = h('div', { class: 'advice' }, ...hints.map((x) => h('div', { class: `hint k-${x.kind}` },
      h('span', { class: 'hi' }, x.res ? resGlyph(x.res, 18, RES_BY_ID[x.res]?.color) : ico(HINT_ICON[x.kind], 18)),
      h('div', { class: 'hb' }, h('b', null, x.title), h('p', null, x.why)),
      x.action ? h('button', { class: `btn sm ${x.id === 'advance' ? 'gold' : ''}`, onclick: () => { close(''); this.runHint(x); } }, x.action.label) : null)));
    const body: Node[] = [h('p', { class: 'lead' }, 'Abgeleitet aus deiner aktuellen Produktion, deinen Engpässen und Zielen – aktualisiert sich laufend.'), list];
    void modal('Berater', body, [{ label: 'Schließen', cls: 'primary', value: '' }], { ref: (c) => { close = c; } });
  }

  runHint(x: Hint): void {
    const a = x.action;
    if (!a) return;
    const s = this.game.state;
    if (a.run === 'advance') { if (advanceEra(s)) this.audio.play('era'); return; }
    if (a.run.startsWith('ability:')) { this.doAbility(a.run.slice(8) as AbilityId); return; }
    if (a.run.startsWith('place:')) {
      const id = a.run.slice(6);
      const par = NODE_BY_ID[id]?.parent;
      if (NODE_BY_ID[id]?.level === 'site' && !isOpen(s, id) && par && reachable(s, par)) this.go(par);
      this.openPlace(id);
      return;
    }
    if (a.run.startsWith('buy:')) {
      const id = a.run.slice(4);
      const n = buyBuilding(s, id, 1);
      if (n > 0) { this.audio.play('buy'); this.toast(`${this.buildingName(id)} gebaut`, 'good'); }
      else { this.open('build'); }
      return;
    }
    this.open(a.run);
  }

  /** find sequence for new artefacts: Episch and better get a (skippable) sequence, the rest a toast */
  private presentFinds(s: GameState): void {
    const R = s.relics;
    if (!R.fresh.length || this.cinematic || this.seq.running || document.querySelector('.modal-back')) return;
    const ids = R.fresh.splice(0, R.fresh.length);
    // after a long absence: one summary instead of a cascade
    if (ids.length > 2) {
      const best = ids.reduce((a, b) => (rarityOf(b) > rarityOf(a) ? b : a));
      this.seq.play({ kind: 'relic', kicker: `${ids.length} neue Artefakte`, title: relicName(best), subtitle: 'Während deiner Abwesenheit gefunden – alle im Artefaktarchiv.',
        color: RARITIES[rarityOf(best)]!.color, items: ids.slice(0, 6).map((id) => ({ icon: 'relic', color: RARITIES[rarityOf(id)]!.color, text: `${relicName(id)} · ${RARITIES[rarityOf(id)]!.name}` })) }, true)
        || this.toast(`${ids.length} neue Artefakte – siehe Artefaktarchiv`, 'good');
      return;
    }
    for (const id of ids) {
      const r = rarityOf(id);
      const d = relicDef(id);
      if (r >= 3 && d) {
        const ok = this.seq.play({ kind: 'relic', kicker: `Artefakt gefunden · ${RARITIES[r]!.name}`, title: d.name, subtitle: d.story, color: RARITIES[r]!.color,
          items: d.fx.map((f) => ({ icon: f.k === 'ability' ? 'spark' : 'relic', text: fxText(f) })) }, true);
        if (!ok) this.toast(`Artefakt gefunden (${RARITIES[r]!.name}): ${d.name}`, 'good');
      } else {
        this.toast(`Artefakt gefunden (${RARITIES[r]!.name}): ${relicName(id)}`, 'good');
        this.audio.play('research');
      }
    }
  }

  /** detect milestones and start the matching cinematic sequence */
  private checkMilestones(s: GameState): void {
    const keyTechs = Object.keys(s.techs).filter((t) => TECH_BY_ID[t]?.kind === 'key');
    const projDone = new Set(PROJECTS.filter((p) => (s.projects[p.id]?.stage ?? 0) >= p.stages).map((p) => p.id));
    const colonies = s.exp.colonized.length;
    const prestige: Record<string, number> = {};
    for (const l of LAYERS) prestige[l.id] = s.prestige[l.id].count;
    const m = this.marks;
    this.marks = { era: s.era, keyTechs: keyTechs.length, projDone, colonies, prestige };
    if (!m) return;
    if (keyTechs.length > m.keyTechs) {
      const t = TECH_BY_ID[keyTechs[keyTechs.length - 1]!]!;
      this.seq.play({ kind: 'breakthrough', kicker: 'Forschungsdurchbruch', title: t.name, subtitle: t.desc });
    }
    for (const id of projDone) if (!m.projDone.has(id)) {
      const p = PROJECTS.find((x) => x.id === id)!;
      this.seq.play({ kind: 'project', kicker: 'Megaprojekt vollendet', title: p.name, subtitle: p.reward });
    }
    if (colonies > m.colonies && m.colonies === 0) this.seq.play({ kind: 'colony', kicker: 'Erste Kolonie', title: 'Eine neue Welt', subtitle: 'Deine Zivilisation lebt nun auf mehr als einem Planeten.' });
    for (const l of LAYERS) {
      const c = prestige[l.id]!;
      if (c <= (m.prestige[l.id] ?? 0)) continue;
      const first = c === 1;
      if (l.id === 'infinity' && first) this.seq.play({ kind: 'infinity', kicker: 'Jenseits von allem', title: 'Infinity', subtitle: 'Das Universum hat seine Grenze überschritten. Alles beginnt neu – größer.' }, true);
      else if (l.id === 'reality') this.seq.play({ kind: 'reality', kicker: first ? 'Erster Reality Reset' : 'Reality Reset', title: 'Neue Wirklichkeit', subtitle: 'Die Naturgesetze wurden neu geschrieben.' }, first);
      else this.seq.play({ kind: 'prestige', kicker: first ? `Erstes ${l.name}` : l.name, title: l.name, subtitle: `${RES_BY_ID[l.currency]?.name ?? ''} gewonnen – der nächste Durchlauf wird schneller.`, items: first ? [{ res: l.currency, text: `Neue Währung: ${RES_BY_ID[l.currency]?.name ?? ''}` }, { icon: 'prestige', text: 'Dauerhafte Verbesserungen freigeschaltet' }] : undefined }, first);
    }
  }

  private updateEvent(): void {
    const s = this.game.state;
    const act = s.events.active;
    if (!act) {
      if (this.eventEl) { this.eventEl.remove(); this.eventEl = null; this.eventId = ''; }
      return;
    }
    const def = EVENT_BY_ID[act.id];
    if (!def) return;
    if (this.eventId !== act.id + s.stats.eventsSeen) {
      this.eventEl?.remove();
      this.eventId = act.id + s.stats.eventsSeen;
      this.audio.play('event');
      this.eventEl = h('div', { class: 'event-card', role: 'alertdialog', 'aria-label': def.name, onclick: () => {
        // phone with an open drawer: the card is a compact chip – tapping it brings the event back
        if (isSheetLayout() && this.drawer.classList.contains('open')) this.close();
      } },
        h('div', { class: 'ek' }, 'Ereignis'), h('h3', null, def.name), h('p', null, def.text),
        ...def.choices.map((c, i) => h('button', { class: `btn choice ${i === 0 ? '' : 'primary'}`, onclick: () => {
          const res = resolveEvent(this.game.state, i);
          this.audio.play(res?.won === false ? 'error' : 'research');
          if (res) this.toast(`${def.name}: ${c.label}${res.won === null ? '' : res.won ? ' – Erfolg' : ' – Fehlschlag'}`, res.won === false ? 'warn' : 'good');
          this.updateEvent();
        } }, c.label, h('small', null, c.hint))),
        h('div', { class: 'ttl' }, h('i')));
      this.root.append(this.eventEl);
    }
    const ttl = this.eventEl!.querySelector('.ttl i') as HTMLElement;
    ttl.style.width = `${(act.ttl / EVENT_TTL) * 100}%`;
  }

  // ------------------------------------------------------------ actions

  doPulse(x?: number, y?: number): void {
    const v = click(this.game.state);
    this.audio.play('pulse');
    this.world?.pulse();
    const btn = this.actionsEl.querySelector('.pulse') as HTMLElement;
    btn.classList.remove('hit'); void btn.offsetWidth; btn.classList.add('hit');
    if (prefs.floaters && !prefs.reducedMotion && x !== undefined && y !== undefined && !v.isZero()) {
      const f = h('div', { class: 'floaty num', style: `left:${x - 20 + Math.random() * 30}px;top:${y - 40}px` }, `+${fmt(v)}`);
      document.body.append(f);
      setTimeout(() => f.remove(), 900);
    }
    setText(this.actionsEl.querySelector('.pv')!, `+${fmt(v)}`);
  }

  doAbility(id: AbilityId): void {
    const secs = useAbility(this.game.state, id, (seconds) => { void this.game.runOffline(seconds, false); });
    this.audio.play(id === 'timewarp' ? 'era' : 'discharge');
    if (id === 'timewarp' && secs > 0) this.toast(`Zeitsprung: ${fmtTime(secs)} simuliert`, 'good');
    if (id === 'overdrive') this.toast('Overdrive aktiv: Produktion ×3', 'good');
    if (id === 'surge') this.toast('Erkenntnisschub: Forschungsdaten erhalten', 'good');
  }

  private onKey(e: KeyboardEvent): void {
    const t = e.target as HTMLElement;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    // Escape always leaves the cinematic mode first – also during a sequence
    if (e.key === 'Escape' && this.cinematic) { e.preventDefault(); this.setCinematic(false); return; }
    if (this.seq.running) return;
    if (this.cinematic && e.key !== 'c') { this.wakeCineExit(); return; }
    if (e.code === 'Space') { e.preventDefault(); this.doPulse(); }
    else if (e.key === 'Escape') { if (this.wsheet.classList.contains('open')) this.toggleWorldSheet(false); else this.close(); }
    else if (/^[1-6]$/.test(e.key)) { const p = this.tabs[Number(e.key) - 1]; if (p && p.visible()) this.toggle(p.id); }
    else if (e.key === 'b') this.open('build');
    else if (e.key === 'r') this.open('research');
    else if (e.key === 'c') this.setCinematic(!document.body.classList.contains('cinematic'));
    else if (e.key === 'f') this.world?.focusNext();
    else if (e.key === 'w') this.toggleWorldSheet();
    else if (e.key === 'a') this.showAdvisor();
  }

  private originTap(): void {
    this.originClicks++;
    this.audio.play('click');
    if (this.originClicks >= 7 && !this.game.state.secrets.origin) {
      this.game.state.secrets.origin = 1;
      this.toast('Etwas erinnert sich an seinen Ursprung …', 'good');
    }
  }

  private achToast: { el: HTMLElement; n: number; at: number } | null = null;

  toast(text: string, kind: 'info' | 'good' | 'warn' | 'bad' = 'info'): void {
    // bundle bursts of achievements into one toast
    const isAch = /^Errungenschaft/.test(text);
    if (isAch) {
      const now = performance.now();
      if (this.achToast && now - this.achToast.at < 3000 && this.achToast.el.isConnected) {
        this.achToast.n++;
        setText(this.achToast.el.querySelector('span')!, `${this.achToast.n} Errungenschaften freigeschaltet`);
        return;
      }
    }
    const t = h('div', { class: `toast ${kind}` }, ico(isAch ? 'achievements' : kind === 'bad' || kind === 'warn' ? 'info' : kind === 'good' ? 'check' : 'info', 15), h('span', null, text));
    if (isAch) this.achToast = { el: t, n: 1, at: performance.now() };
    this.toastsEl.append(t);
    while (this.toastsEl.children.length > (isSheetLayout() ? 2 : 3)) this.toastsEl.firstElementChild!.remove();
    setTimeout(() => t.remove(), 4100);
    if (kind === 'good' && isAch) this.audio.play('achievement');
  }

  private onLog(): void {
    const last = this.game.state.log.at(-1);
    if (!last) return;
    if (last.kind === 'research') this.audio.play('research');
  }

  private eraFlash(era: number): void {
    if (!this.seq.play(evolutionDef(era))) {
      // sequences off: short flash + camera transition
      const e = ERAS[era - 1]!;
      this.audio.play('era');
      const el = h('div', { class: 'era-flash' }, h('div', null, h('p', null, `Zeitalter ${era}`), h('h1', null, e.name.toUpperCase()), h('p', null, e.subtitle)));
      document.body.append(el);
      setTimeout(() => el.remove(), 4100);
      if (this.world && !this.world.manual) this.world.showEra(era, false);
    }
  }

  showEraInfo(): void {
    const s = this.game.state;
    const era = ERAS[s.era - 1]!;
    const req = eraRequirements(s);
    const body: Node[] = [h('p', { class: 'lead' }, era.lore)];
    if (req) {
      body.push(h('div', { class: 'section-title' }, `Voraussetzungen für ${ERAS[s.era]!.name}`));
      for (const [r, a] of Object.entries(req)) {
        const have = s.res[r] ?? Big.ZERO;
        const ok = have.gte(a);
        const rate = this.game.rates.net[r] ?? Big.ZERO;
        const eta = !ok && rate.gt(0) ? ` · ~${fmtTime(a.sub(have).div(rate).toNumber())}` : '';
        const frac = ok ? 1 : Math.max(0, have.add(1).log10() / Math.max(1e-9, a.add(1).log10()));
        body.push(h('div', { class: `req${ok ? ' ok' : ''}` }, h('span', { class: 'ic', style: `color:${RES_BY_ID[r]?.color}` }, resGlyph(r, 16)), h('span', null, resName(r)), h('span', { class: 'spacer' }), h('span', { class: 'num small' }, `${fmt(have)} / ${fmt(a)}${eta}`), h('div', { class: 'progress' }, h('i', { style: `width:${(frac * 100).toFixed(1)}%` }))));
      }
      body.push(h('p', { class: 'muted small' }, 'Der Zeitalterwechsel verbraucht keine Ressourcen – er ist ein Meilenstein.'));
    }
    const affordable = availableTechs(s).filter((t) => canAfford(s, techCost(s, t))).length;
    if (affordable) body.push(h('p', { class: 'small gold' }, `${affordable} Technologie(n) sofort erforschbar.`));
    const btns = canAdvanceEra(s) ? [{ label: 'Schließen', cls: 'ghost', value: '' }, { label: `Evolution: ${ERAS[s.era]!.name}`, cls: 'gold', value: 'adv' }] : [{ label: 'Schließen', cls: 'primary', value: '' }];
    void modal(`Zeitalter ${era.id}: ${era.name}`, body, btns).then((v) => { if (v === 'adv') advanceEra(this.game.state); });
  }

  showResource(id: string): void {
    const s = this.game.state;
    const r = RES_BY_ID[id]!;
    const rates = this.game.rates;
    const body: Node[] = [h('p', { class: 'lead' }, r.desc)];
    if (r.passive) body.push(h('p', { class: 'small gold' }, `Passiv: ${r.passive}`));
    const kv = h('div', { class: 'kv' },
      h('span', null, 'Bestand'), h('span', null, fmt(s.res[id] ?? Big.ZERO)),
      h('span', null, 'Produktion'), h('span', null, `${fmt(rates.prod[id] ?? Big.ZERO)}/s`),
      h('span', null, 'Verbrauch'), h('span', null, `${fmt(rates.cons[id] ?? Big.ZERO)}/s`),
      h('span', null, 'Netto'), h('span', null, fmtRate(rates.net[id] ?? Big.ZERO)),
      h('span', null, 'Kapazität'), h('span', null, rates.caps[id] ? fmt(rates.caps[id]!) : 'unbegrenzt'),
      h('span', null, 'Insgesamt erzeugt'), h('span', null, fmt(s.allTotal[id] ?? Big.ZERO)));
    body.push(kv);
    // who produces / consumes it (live, from the per-building log)
    const prodBy = Object.entries(rates.bOut).filter(([, o]) => o[id]?.gt(0)).sort((a, b) => b[1][id]!.cmp(a[1][id]!)).slice(0, 5);
    if (prodBy.length) {
      body.push(h('div', { class: 'section-title' }, 'Größte Erzeuger'));
      body.push(h('div', { class: 'kv' }, ...prodBy.flatMap(([b, o]) => [h('span', null, `${this.buildingName(b)} ×${s.buildings[b] ?? 0}`), h('span', null, `${fmt(o[id]!)}/s`)])));
    }
    if (rates.bottlenecks.includes(id)) body.push(h('p', { class: 'bad small' }, 'Engpass: Verbraucher dieser Ressource laufen gedrosselt. Baue mehr Produzenten oder Speicher.'));
    void modal(r.name, [h('div', { class: 'res-hero', style: `color:${r.color}` }, resGlyph(id, 34)), ...body]);
  }

  private async showOffline(sum: OfflineSummary): Promise<void> {
    const body: Node[] = [h('p', { class: 'lead' }, `Du warst ${fmtTime(sum.seconds)} abwesend. Deine Zivilisation hat in ${sum.steps} Simulationsschritten weitergearbeitet.`)];
    const gained = Object.entries(sum.gained).filter(([, v]) => v.gt(0)).sort((a, b) => (RES_BY_ID[a[0]]?.era ?? 0) - (RES_BY_ID[b[0]]?.era ?? 0));
    if (gained.length) {
      body.push(h('div', { class: 'section-title' }, 'Produziert'));
      body.push(h('div', { class: 'kv' }, ...gained.flatMap(([k, v]) => [h('span', { class: 'row' }, h('span', { style: `color:${RES_BY_ID[k]?.color}` }, resGlyph(k, 14)), resName(k)), h('span', { class: 'good' }, `+${fmt(v)}`)])));
    }
    const boughtN = Object.values(sum.bought).reduce((a, b) => a + b, 0);
    const lines: string[] = [];
    if (boughtN) lines.push(`${boughtN} Gebäude automatisch gekauft`);
    if (sum.researched.length) lines.push(`${sum.researched.length} Technologien erforscht`);
    if (sum.expeditions.length) lines.push(`${sum.expeditions.length} Expeditionen abgeschlossen${sum.expeditions.some((e) => e.colony) ? ' (neue Kolonien)' : ''}`);
    if (sum.events.length) lines.push(`${sum.events.length} Ereignisse automatisch entschieden`);
    if (sum.achievements.length) lines.push(`${sum.achievements.length} Errungenschaften freigeschaltet`);
    if (sum.prestiged.length) lines.push(`Automatische Prestiges: ${sum.prestiged.join(', ')}`);
    if (sum.eraAfter > sum.eraBefore) lines.push(`Neues Zeitalter erreicht: ${ERAS[sum.eraAfter - 1]!.name}`);
    if (lines.length) {
      body.push(h('div', { class: 'section-title' }, 'Ereignisse'));
      body.push(h('ul', null, ...lines.map((l) => h('li', null, l))));
    }
    if (sum.events.length) body.push(h('details', null, h('summary', { class: 'small muted' }, 'Ereignisprotokoll'), h('ul', { class: 'small' }, ...sum.events.slice(-12).map((e) => h('li', null, e)))));
    await modal('Willkommen zurück', body, [{ label: 'Weiter', cls: 'primary', value: 'ok' }]);
  }

  setPref<K extends keyof typeof prefs>(k: K, v: (typeof prefs)[K]): void {
    prefs[k] = v;
    savePrefs();
  }
}
