/**
 * Main UI shell: top bar, resource strip, goal banner, world layer controls,
 * pulse & abilities, tab bar with progressive disclosure, drawer panels,
 * event cards, toasts and modal flows.
 */
import { Big } from '../core/bignum';
import { BLD_BY_ID } from '../content/buildings';
import { ERAS } from '../content/eras';
import { EVENT_BY_ID } from '../content/events';
import { PRODUCIBLE, RES_BY_ID } from '../content/resources';
import { resolveEvent, EVENT_TTL } from '../engine/events';
import { hasFeature } from '../engine/modifiers';
import type { OfflineSummary } from '../engine/offline';
import { isLayerUnlocked, prestigeGain } from '../engine/prestige';
import { advanceEra, availableTechs, canAdvanceEra, eraProgress, eraRequirements, techCost } from '../engine/progression';
import { ABILITIES, abilityReady, click, useAbility } from '../engine/sim';
import type { AbilityId } from '../engine/state';
import { canAfford } from '../engine/economy';
import type { Game } from '../game';
import { fmt, fmtRate, fmtTime, h, resName, setText } from './dom';
import { modal } from './modal';
import type { Panel } from './panel';
import { prefs, savePrefs } from './prefs';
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

export interface WorldApi {
  layer: number;
  manual: boolean;
  setLayer(i: number, manual?: boolean): void;
  pulse(): void;
  fps: number;
  frameMs: number;
  info(): Record<string, string | number>;
}
export interface AudioApi {
  unlock(): void;
  play(id: SfxId): void;
  setEra(era: number): void;
  applyVolumes(): void;
  state(): string;
}
export type SfxId = 'click' | 'pulse' | 'buy' | 'buyBig' | 'research' | 'era' | 'prestige' | 'error' | 'event' | 'toggle' | 'achievement' | 'open' | 'close' | 'discharge' | 'launch';

export const LAYER_DEFS: { name: string; icon: string; minEra: number }[] = [
  { name: 'Maschinen', icon: '⚙', minEra: 1 },
  { name: 'Industrie', icon: '🏭', minEra: 2 },
  { name: 'Planet', icon: '◍', minEra: 4 },
  { name: 'Orbit', icon: '🛰', minEra: 5 },
  { name: 'Sternensystem', icon: '☀', minEra: 6 },
  { name: 'Galaxis', icon: '✺', minEra: 7 },
  { name: 'Universum', icon: '❂', minEra: 10 },
  { name: 'Multiversum', icon: '◌', minEra: 11 },
];

export class App {
  root: HTMLElement;
  panels: Panel[] = [];
  tabs: Panel[] = [];
  current: Panel | null = null;
  private drawer!: HTMLElement;
  private drawerBody!: HTMLElement;
  private drawerTitle!: HTMLElement;
  private tabbar!: HTMLElement;
  private resStrip!: HTMLElement;
  private chips = new Map<string, HTMLElement>();
  private eraBadge!: HTMLElement;
  private goalEl!: HTMLElement;
  private layersEl!: HTMLElement;
  private actionsEl!: HTMLElement;
  private toastsEl!: HTMLElement;
  private eventEl: HTMLElement | null = null;
  private eventId = '';
  private lastEra = 0;
  private testFlag!: HTMLElement;
  private tabSeen = new Set<string>();
  private originClicks = 0;
  private zoomSeen = new Set<number>();

  constructor(public game: Game, public world: WorldApi | null, public audio: AudioApi) {
    this.root = document.getElementById('ui')!;
    const more = new MorePanel(this);
    this.panels = [
      new BuildPanel(this), new ResearchPanel(this), new AutomationPanel(this), new ExpansionPanel(this), new PrestigePanel(this), more,
      new ChallengesPanel(this), new AchievementsPanel(this), new StatsPanel(this), new ArchivePanel(this), new SettingsPanel(this), new DevPanel(this),
    ];
    this.tabs = this.panels.slice(0, 6);
    try { for (const t of JSON.parse(localStorage.getItem('aeon.tabsSeen') ?? '[]') as string[]) this.tabSeen.add(t); } catch { /* ignore */ }
    this.build();
    game.on((e) => {
      if (e.type === 'toast') this.toast(e.text, e.kind);
      else if (e.type === 'offline') void this.showOffline(e.summary);
      else if (e.type === 'loaded' || e.type === 'reset') { this.lastEra = this.game.state.era; this.rebuildChips(); this.current?.invalidate(); this.audio.setEra(this.game.state.era); }
      else if (e.type === 'log') this.onLog();
    });
    this.lastEra = game.state.era;
    setInterval(() => this.update(), 200);
    this.update();
    document.addEventListener('pointerdown', () => this.audio.unlock(), { once: false, passive: true });
    document.addEventListener('keydown', (e) => this.onKey(e));
  }

  panel<T extends Panel>(id: string): T { return this.panels.find((p) => p.id === id) as T; }

  buildingName(id: string): string { return BLD_BY_ID[id]?.name ?? id; }

  prestigeFlash(color: string): void {
    if (prefs.reducedMotion) return;
    const f = h('div', { class: 'era-flash' }, h('div', null, h('p', null, 'Neubeginn'), h('h1', { style: `text-shadow:0 0 40px ${color};color:${color}` }, '✧')));
    document.body.append(f);
    setTimeout(() => f.remove(), 2200);
    this.world?.pulse();
  }

  // ------------------------------------------------------------ layout

  private build(): void {
    const top = h('div', { class: 'topbar' });
    this.eraBadge = h('div', { class: 'era-badge', onclick: () => this.showEraInfo(), title: 'Zeitalter-Details' },
      h('div', { class: 'era-ring' }, h('div', { html: '<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15.5" fill="none" stroke="rgba(255,255,255,.1)" stroke-width="3"/><circle class="arc" cx="18" cy="18" r="15.5" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linecap="round" stroke-dasharray="97.4" stroke-dashoffset="97.4"/></svg>' }), h('b', { class: 'eranum' }, '1')),
      h('div', { class: 'era-name' }, h('strong', { class: 'en' }, ''), h('small', { class: 'es' }, '')));
    const logo = h('button', { class: 'icon-btn', title: 'Aeon', 'aria-label': 'Aeon-Symbol', onclick: () => this.originTap() }, '∞');
    this.resStrip = h('div', { class: 'res-strip', role: 'list' });
    const gear = h('button', { class: 'icon-btn', title: 'Einstellungen', 'aria-label': 'Einstellungen', onclick: () => this.open('settings') }, '⚙');
    top.append(logo, this.eraBadge, this.resStrip, gear);
    this.testFlag = h('div', { class: 'test-flag', style: 'display:none' }, 'Testprofil');
    this.goalEl = h('div', { class: 'goal' });
    this.layersEl = h('div', { class: 'layers' });
    LAYER_DEFS.forEach((l, i) => {
      const b = h('button', { 'aria-label': l.name, onclick: () => { this.world?.setLayer(i, true); this.zoomSeen.add(i); if (this.zoomSeen.size >= LAYER_DEFS.length) this.game.state.secrets.zoom = 1; this.audio.play('toggle'); } }, l.icon, h('span', null, l.name));
      this.layersEl.append(b);
    });
    this.actionsEl = h('div', { class: 'actions' });
    const pulse = h('button', { class: 'pulse', 'aria-label': 'Energieimpuls', title: 'Energieimpuls (Leertaste)' }, '⚡', h('small', { class: 'pv' }, ''));
    pulse.addEventListener('pointerdown', (e) => this.doPulse(e.clientX, e.clientY));
    this.actionsEl.append(pulse);
    for (const id of ['overdrive', 'surge', 'timewarp'] as AbilityId[]) {
      const def = ABILITIES[id];
      const icon = id === 'overdrive' ? '🔥' : id === 'surge' ? '💡' : '⌛';
      const b = h('button', { class: 'ability', 'data-ab': id, title: `${def.name}: ${def.desc}`, 'aria-label': def.name, onclick: () => this.doAbility(id) }, h('div', { class: 'cd', style: 'transform:scaleY(0)' }), icon, h('small', null, ''));
      this.actionsEl.append(b);
    }
    this.tabbar = h('nav', { class: 'tabbar', role: 'tablist' });
    for (const p of this.tabs) {
      const b = h('button', { role: 'tab', 'data-tab': p.id, onclick: () => this.toggle(p.id) }, h('span', { class: 'ti' }, p.icon), h('span', null, p.title));
      this.tabbar.append(b);
    }
    this.drawerTitle = h('h2');
    this.drawerBody = h('div', { class: 'drawer-body' });
    this.drawer = h('section', { class: 'drawer', 'aria-live': 'polite' },
      h('div', { class: 'drawer-grip', onclick: () => this.close() }),
      h('div', { class: 'drawer-head' }, this.drawerTitle, h('button', { class: 'icon-btn', style: 'width:32px;height:32px;font-size:14px', 'aria-label': 'Schließen', onclick: () => this.close() }, '✕')),
      this.drawerBody);
    this.toastsEl = h('div', { class: 'toasts', 'aria-live': 'polite' });
    this.root.append(top, this.testFlag, this.goalEl, this.layersEl, this.actionsEl, this.drawer, this.tabbar, this.toastsEl);
    this.rebuildChips();
    // swipe down on grip to close
    let y0 = 0;
    this.drawer.addEventListener('touchstart', (e) => { y0 = e.touches[0]!.clientY; }, { passive: true });
    this.drawer.addEventListener('touchend', (e) => {
      const dy = e.changedTouches[0]!.clientY - y0;
      if (dy > 90 && this.drawerBody.scrollTop <= 0) this.close();
    }, { passive: true });
  }

  private rebuildChips(): void {
    this.resStrip.replaceChildren();
    this.chips.clear();
  }

  private ensureChip(id: string): HTMLElement {
    let c = this.chips.get(id);
    if (!c) {
      const r = RES_BY_ID[id]!;
      c = h('div', { class: 'res-chip', role: 'listitem', title: `${r.name} – ${r.desc}`, onclick: () => this.showResource(id) },
        h('span', { class: 'ic', style: `color:${r.color}` }, r.icon), h('div', null, h('span', { class: 'v num' }, '0'), h('span', { class: 'r num' }, '')));
      this.chips.set(id, c);
      // keep natural order
      const order = PRODUCIBLE.map((x) => x.id).concat(['echoes', 'sparks', 'cores', 'shards', 'ip']);
      const after = [...this.chips.keys()].sort((a, b) => order.indexOf(a) - order.indexOf(b));
      this.resStrip.replaceChildren(...after.map((k) => this.chips.get(k)!));
    }
    return c;
  }

  // ------------------------------------------------------------ drawer

  open(id: string): void {
    const p = this.panels.find((x) => x.id === id);
    if (!p) return;
    if (this.current !== p) {
      this.current = p;
      this.drawerBody.replaceChildren(p.el);
      p.onShow();
    }
    setText(this.drawerTitle, `${p.icon}  ${p.title}`);
    this.drawer.classList.add('open');
    this.drawer.classList.toggle('wide', p.wide);
    this.drawer.classList.toggle('tall', p.tall);
    this.tabSeen.add(p.id);
    try { localStorage.setItem('aeon.tabsSeen', JSON.stringify([...this.tabSeen])); } catch { /* ignore */ }
    this.tabbar.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.getAttribute('data-tab') === id || (id !== p.id)));
    this.markTabs();
    p.refresh();
    this.audio.play('open');
    this.actionsEl.style.bottom = window.innerWidth < 900 ? `calc(58vh + var(--tabbar-h) + var(--safe-bottom) + 12px)` : '';
    if (p.tall && window.innerWidth < 900) this.actionsEl.style.display = 'none';
  }

  close(): void {
    this.drawer.classList.remove('open');
    this.current = null;
    this.markTabs();
    this.audio.play('close');
    this.actionsEl.style.bottom = '';
    this.actionsEl.style.display = '';
  }

  toggle(id: string): void {
    if (this.current?.id === id && this.drawer.classList.contains('open')) this.close();
    else this.open(id);
  }

  private markTabs(): void {
    const moreIds = ['more', 'challenges', 'achievements', 'stats', 'archive', 'settings', 'dev'];
    this.tabbar.querySelectorAll('button').forEach((b) => {
      const t = b.getAttribute('data-tab')!;
      const on = !!this.current && (this.current.id === t || (t === 'more' && moreIds.includes(this.current.id)));
      b.classList.toggle('on', on);
    });
  }

  // ------------------------------------------------------------ update loop

  update(): void {
    const s = this.game.state;
    const rates = this.game.rates;
    // era badge
    const era = ERAS[s.era - 1]!;
    document.documentElement.style.setProperty('--accent', era.palette.accent);
    document.documentElement.style.setProperty('--glow', era.palette.glow);
    setText(this.eraBadge.querySelector('.eranum')!, String(s.era));
    setText(this.eraBadge.querySelector('.en')!, era.name);
    setText(this.eraBadge.querySelector('.es')!, era.subtitle);
    const prog = eraProgress(s);
    (this.eraBadge.querySelector('.arc') as SVGCircleElement).setAttribute('stroke-dashoffset', String(97.4 * (1 - prog)));
    this.testFlag.style.display = s.meta.isTest ? '' : 'none';
    // resources: show unlocked ones with any amount or rate
    for (const r of PRODUCIBLE) {
      const have = s.res[r.id] ?? Big.ZERO;
      const net = rates.net[r.id] ?? Big.ZERO;
      const show = r.era <= s.era && (!have.isZero() || !net.isZero() || r.id === 'energy');
      if (!show) { const c = this.chips.get(r.id); if (c) c.style.display = 'none'; continue; }
      const c = this.ensureChip(r.id);
      c.style.display = '';
      setText(c.querySelector('.v')!, fmt(have));
      const rr = c.querySelector('.r')!;
      setText(rr, net.isZero() ? '' : fmtRate(net));
      rr.classList.toggle('neg', net.isNeg());
      const cap = rates.caps[r.id];
      c.classList.toggle('capped', !!cap && have.gte(cap.mul(0.999)));
      c.classList.toggle('short', rates.bottlenecks.includes(r.id));
    }
    for (const l of ['echoes', 'sparks', 'cores', 'shards', 'ip']) {
      const v = s.res[l] ?? Big.ZERO;
      if (v.isZero()) { const c = this.chips.get(l); if (c) c.style.display = 'none'; continue; }
      const c = this.ensureChip(l);
      c.style.display = '';
      setText(c.querySelector('.v')!, fmt(v));
    }
    this.updateGoal();
    // layers
    this.layersEl.querySelectorAll('button').forEach((b, i) => {
      const def = LAYER_DEFS[i]!;
      (b as HTMLButtonElement).disabled = s.stats.maxEra < def.minEra;
      b.classList.toggle('on', this.world?.layer === i);
    });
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
    // event card
    this.updateEvent();
    // era change
    if (s.era !== this.lastEra) {
      const up = s.era > this.lastEra;
      this.lastEra = s.era;
      this.audio.setEra(s.era);
      if (up) this.eraFlash(s.era);
    }
    if (this.current && this.drawer.classList.contains('open')) this.current.refresh();
  }

  private updateGoal(): void {
    const s = this.game.state;
    const g = this.goalEl;
    if (canAdvanceEra(s) && !(s.auto.autoEra && hasFeature(s, 'autoEra'))) {
      const next = ERAS[s.era]!;
      if (g.dataset.k !== 'adv') {
        g.dataset.k = 'adv';
        g.replaceChildren(h('span', null, `Bereit für das nächste Zeitalter: `), h('b', null, next.name), h('button', { onclick: () => { if (advanceEra(this.game.state)) { this.audio.play('era'); } } }, 'Evolution'));
      }
      return;
    }
    const req = eraRequirements(s);
    let text = '';
    let frac = eraProgress(s);
    if (req) {
      // the weakest requirement is the next goal
      let worst = '';
      let wf = 2;
      for (const [r, a] of Object.entries(req)) {
        const have = s.res[r] ?? Big.ZERO;
        const f = have.gte(a) ? 1 : Math.max(0, have.add(1).log10() / Math.max(1e-9, a.add(1).log10()));
        if (f < wf) { wf = f; worst = r; }
      }
      const a = req[worst]!;
      const rate = this.game.rates.net[worst] ?? Big.ZERO;
      const eta = rate.gt(0) ? a.sub(s.res[worst] ?? Big.ZERO).div(rate).toNumber() : Infinity;
      text = `Ziel ${ERAS[s.era]!.name}: ${resName(worst)} ${fmt(s.res[worst] ?? Big.ZERO)} / ${fmt(a)}${Number.isFinite(eta) && eta > 0 ? ` · ~${fmtTime(eta)}` : ''}`;
    } else {
      text = isLayerUnlocked(s, 'infinity') ? 'Die Unendlichkeit liegt in Reichweite.' : 'Erreiche die Omega-Schwelle der Existenzenergie (1e30).';
      frac = Math.min(1, Math.max(0, (s.res.existence ?? Big.ZERO).add(1).log10() / 30));
    }
    // prestige hint
    const pr = prestigeGain(s, 'rebirth');
    if (s.era >= 3 && pr.gte(1) && (s.res.echoes ?? Big.ZERO).lt(pr.mul(0.5)) && this.game.rates.bottlenecks.length === 0 && eraProgress(s) < 0.6 && s.time.run > 1800) {
      text += ` · Tipp: Rebirth bringt ${fmt(pr)} Echos`;
    }
    if (g.dataset.k !== 'goal') {
      g.dataset.k = 'goal';
      g.replaceChildren(h('span', { class: 'gt' }), h('div', { class: 'bar' }, h('i')));
      g.onclick = () => this.showEraInfo();
    }
    setText(g.querySelector('.gt')!, text);
    (g.querySelector('.bar i') as HTMLElement).style.width = `${(frac * 100).toFixed(1)}%`;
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
      this.eventEl = h('div', { class: 'event-card', role: 'alertdialog', 'aria-label': def.name },
        h('h3', null, '✧', def.name), h('p', null, def.text),
        ...def.choices.map((c, i) => h('button', { class: `btn choice ${i === 0 ? '' : 'primary'}`, onclick: () => {
          const res = resolveEvent(this.game.state, i);
          this.audio.play(res?.won === false ? 'error' : 'research');
          if (res) this.toast(`${def.name}: ${c.label}${res.won === null ? '' : res.won ? ' – Erfolg!' : ' – Fehlschlag'}`, res.won === false ? 'warn' : 'good');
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
    if (prefs.floaters && !prefs.reducedMotion && x !== undefined && y !== undefined && !v.isZero()) {
      const f = h('div', { class: 'floaty', style: `left:${x - 20 + Math.random() * 30}px;top:${y - 40}px` }, `+${fmt(v)} ⚡`);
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
    if (e.code === 'Space') { e.preventDefault(); this.doPulse(); }
    else if (e.key === 'Escape') this.close();
    else if (/^[1-6]$/.test(e.key)) { const p = this.tabs[Number(e.key) - 1]; if (p && p.visible()) this.toggle(p.id); }
    else if (e.key === 'b') this.open('build');
    else if (e.key === 'r') this.open('research');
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
    if (/^Errungenschaft/.test(text)) {
      const now = performance.now();
      if (this.achToast && now - this.achToast.at < 3000 && this.achToast.el.isConnected) {
        this.achToast.n++;
        this.achToast.el.textContent = `🏆 ${this.achToast.n} Errungenschaften freigeschaltet`;
        return;
      }
    }
    const t = h('div', { class: `toast ${kind}` }, text);
    if (/^Errungenschaft/.test(text)) this.achToast = { el: t, n: 1, at: performance.now() };
    this.toastsEl.append(t);
    while (this.toastsEl.children.length > 4) this.toastsEl.firstElementChild!.remove();
    setTimeout(() => t.remove(), 4100);
    if (kind === 'good' && /Errungenschaft/.test(text)) this.audio.play('achievement');
  }

  private onLog(): void {
    const last = this.game.state.log.at(-1);
    if (!last) return;
    if (last.kind === 'research') this.audio.play('research');
    if (last.kind === 'prestige') this.audio.play('prestige');
  }

  private eraFlash(era: number): void {
    const e = ERAS[era - 1]!;
    this.audio.play('era');
    const el = h('div', { class: 'era-flash' }, h('div', null, h('p', null, `Zeitalter ${era}`), h('h1', null, e.name.toUpperCase()), h('p', null, e.subtitle)));
    document.body.append(el);
    setTimeout(() => el.remove(), 4100);
    if (this.world && !this.world.manual) {
      this.world.setLayer(e.layer);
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
        body.push(h('div', { class: 'row', style: 'margin:4px 0' }, h('span', { class: ok ? 'good' : '' }, ok ? '✓' : '○'), h('span', null, resName(r)), h('span', { class: 'spacer' }), h('span', { class: 'num small' }, `${fmt(have)} / ${fmt(a)}${eta}`)));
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
    if (rates.bottlenecks.includes(id)) body.push(h('p', { class: 'bad small' }, 'Engpass: Verbraucher dieser Ressource laufen gedrosselt. Baue mehr Produzenten oder Speicher.'));
    void modal(`${r.icon} ${r.name}`, body);
  }

  private async showOffline(sum: OfflineSummary): Promise<void> {
    const body: Node[] = [h('p', { class: 'lead' }, `Du warst ${fmtTime(sum.seconds)} abwesend. Deine Zivilisation hat in ${sum.steps} Simulationsschritten weitergearbeitet.`)];
    const gained = Object.entries(sum.gained).filter(([, v]) => v.gt(0)).sort((a, b) => (RES_BY_ID[a[0]]?.era ?? 0) - (RES_BY_ID[b[0]]?.era ?? 0));
    if (gained.length) {
      body.push(h('div', { class: 'section-title' }, 'Produziert'));
      body.push(h('div', { class: 'kv' }, ...gained.flatMap(([k, v]) => [h('span', null, `${RES_BY_ID[k]?.icon ?? ''} ${resName(k)}`), h('span', { class: 'good' }, `+${fmt(v)}`)])));
    }
    const boughtN = Object.values(sum.bought).reduce((a, b) => a + b, 0);
    const lines: string[] = [];
    if (boughtN) lines.push(`${boughtN} Gebäude automatisch gekauft`);
    if (sum.researched.length) lines.push(`${sum.researched.length} Technologien erforscht`);
    if (sum.expeditions.length) lines.push(`${sum.expeditions.length} Expeditionen abgeschlossen${sum.expeditions.some((e) => e.colony) ? ' (neue Kolonien!)' : ''}`);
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
