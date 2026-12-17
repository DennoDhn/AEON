/**
 * Developer tools ("Entwicklerwerkzeuge"): resource manipulation, unlocks,
 * subsystem resets, time control, diagnostics and test profiles.
 * Every manipulation creates a restore point first and marks the save as a
 * test profile.
 */
import { Big } from '../../core/bignum';
import { EVENTS } from '../../content/events';
import { ERAS, MAX_ERA } from '../../content/eras';
import { LAYERS, type LayerId } from '../../content/prestige';
import { PRODUCIBLE, RESOURCES } from '../../content/resources';
import { TECHS } from '../../content/techs';
import {
  buildProfile, startResourceStorm, exploreWorld, openWorld, completeChallenges, completeProjects, grantArtifacts, grantBuildings, grantPrestige, markTest, modifyResource, PROFILES,
  resetSubsystem, scaleAllResources, setEra, unlockAchievements, unlockTechs, type ProfileId, type ResOp, type Subsystem,
} from '../../dev/tools';
import { getMods, markDirty } from '../../engine/modifiers';
import { eraRequirements } from '../../engine/progression';
import { tick } from '../../engine/sim';
import { deserialize, serialize, validateState } from '../../save/serialize';
import { fmt, fmtTime, h, seg, setText, toggle as toggleEl } from '../dom';
import { confirmModal } from '../modal';
import { Panel } from '../panel';
import { prefs, savePrefs, type Quality } from '../prefs';
import { evolutionDef, type SeqDef } from '../sequences';
import type { SfxId } from '../app';
import type { FxToggles } from '../../render/world';
import { PROJECTS } from '../../content/projects';
import { BUILDINGS, BLD_BY_ID } from '../../content/buildings';
import { GOVERNANCE, LEVEL_NAMES, NODES, NODE_BY_ID } from '../../content/atlas';
import { CHAPTERS, currentChapter, currentMission, evaluateCampaign } from '../../engine/campaign';
import { MAX_TIER, STARTER_DESIGNS, createFrontier, finish, frontierUnlocked, hangarCap, predict, sector } from '../../engine/frontier';
import { accepts, emptySite, governedBy, isOpen, manageExpansion, manageSites, placeUnits, setGov, siteCapacity, siteLoad, touchWorld } from '../../engine/world';

type Tab = 'res' | 'unlock' | 'world' | 'play' | 'time' | 'gfx' | 'media' | 'diag' | 'profiles';

const FX_LABEL: Record<keyof FxToggles, string> = { bloom: 'Bloom', particles: 'Partikel', post: 'Nachbearbeitung', lens: 'Gravitationslinse', shadows: 'Schatten' };

/** running UI stress test (dev/tools startResourceStorm), auto-stops after 60 s */
let storm: (() => void) | null = null;
let stormTimer: ReturnType<typeof setTimeout> | null = null;
function stopStorm(): void { storm?.(); storm = null; if (stormTimer) clearTimeout(stormTimer); stormTimer = null; }

export class DevPanel extends Panel {
  id = 'dev';
  title = 'Entwicklerwerkzeuge';
  icon = 'dev';
  override wide = true;
  private tab: Tab = 'res';
  private res = 'energy';
  private busy = '';
  private preview: { dispose(): void; show(kind: string, era: number, detail?: number, level?: number, build?: number): void; tris: number } | null = null;
  private pvLevel = 0;
  private pvBuild = 0;
  private pvKind = 'core';
  private pvEra = 3;
  private pvDetail = 1;

  override visible(): boolean { return false; } // reached via settings only

  override structure(): string { return `${this.tab}|${this.res}|${this.busy}|${this.s.era}|${this.s.meta.isTest}|${!!storm}`; }

  build(): void {
    const s = this.s;
    this.el.append(h('div', { class: 'card warn-card' }, h('b', null, 'Entwicklerwerkzeuge'),
      h('p', { class: 'small' }, 'Jede Manipulation legt vorher automatisch einen Wiederherstellungspunkt an und markiert den Spielstand dauerhaft als Testprofil. Für gefahrloses Testen den Testslot verwenden (Einstellungen → Spielstände).'),
      s.meta.isTest ? h('p', { class: 'small warn' }, `Dieser Stand ist ein Testprofil: ${s.meta.testReason}`) : null));
    this.el.append(seg<Tab>([['res', 'Ressourcen'], ['unlock', 'Freischalten'], ['world', 'Welt'], ['play', 'Kampagne & Frontier'], ['time', 'Zeit'], ['gfx', 'Grafik & Welt'], ['media', 'Sequenzen & Audio'], ['diag', 'Diagnose'], ['profiles', 'Testprofile']], this.tab, (v) => { this.tab = v; this.invalidate(); }));
    if (this.tab !== 'gfx' && this.preview) { this.preview.dispose(); this.preview = null; }
    if (this.busy) this.el.append(h('p', { class: 'warn' }, this.busy));
    if (this.tab === 'res') this.resTab();
    else if (this.tab === 'unlock') this.unlockTab();
    else if (this.tab === 'world') this.worldTab();
    else if (this.tab === 'play') this.playTab();
    else if (this.tab === 'time') this.timeTab();
    else if (this.tab === 'gfx') this.gfxTab();
    else if (this.tab === 'media') this.mediaTab();
    else if (this.tab === 'diag') this.diagTab();
    else this.profilesTab();
  }

  private wsel = 's_base';
  private wbid = '';

  /** World: jump to any place, explore/open, add units to a site, governor tests. */
  private worldTab(): void {
    const s = this.s;
    this.el.append(h('div', { class: 'section-title' }, 'Orte'));
    const tbl = h('div', { class: 'dev-nodes' });
    for (const n of NODES) {
      tbl.append(h('div', { class: `dev-node${this.wsel === n.id ? ' on' : ''}`, style: `padding-left:${8 + (['multiverse', 'universe', 'galaxy', 'system', 'planet', 'continent', 'region', 'site'].indexOf(n.level)) * 10}px` },
        h('button', { class: 'link', onclick: () => { this.wsel = n.id; this.invalidate(); } }, n.name),
        h('span', { class: 'tiny muted' }, `${LEVEL_NAMES[n.level]} · Z${n.era}${n.level === 'site' ? ` · ${isOpen(s, n.id) ? `${siteLoad(s, n.id)}/${siteCapacity(s, n.id)}` : s.world.known[n.id] ? 'erkundet' : '—'}` : ''}${s.world.gov[n.id] ? ' · verwaltet' : ''}`),
        h('button', { class: 'btn tiny', onclick: () => { this.app.world ? this.app.world.showNode(n.id, true) : this.app.go(n.id); } }, 'Ansehen')));
    }
    this.el.append(tbl);
    const sel = NODE_BY_ID[this.wsel];
    if (sel) {
      this.el.append(h('div', { class: 'section-title' }, `Auswahl: ${sel.name}`));
      const row = h('div', { class: 'row wrap' });
      if (sel.level === 'site') {
        row.append(
          h('button', { class: 'btn sm', onclick: () => void this.act(`Erkundet: ${sel.name}`, () => { this.s.world.known[sel.id] = 1; }) }, 'Erkunden (sofort)'),
          h('button', { class: 'btn sm', onclick: () => void this.act(`Erschlossen: ${sel.name}`, () => { this.s.world.known[sel.id] = 1; if (!this.s.world.sites[sel.id]) this.s.world.sites[sel.id] = emptySite(); }) }, 'Erschließen (kostenlos)'));
        const bsel = h('select', { class: 'inp', onchange: (e: Event) => { this.wbid = (e.target as HTMLSelectElement).value; } }, ...BUILDINGS.filter((b) => accepts(sel.id, b)).map((b) => h('option', { value: b.id, selected: b.id === this.wbid }, `${b.name} (Z${b.era})`)));
        if (!this.wbid || !accepts(sel.id, BLD_BY_ID[this.wbid]!)) this.wbid = (bsel.firstElementChild as HTMLOptionElement | null)?.value ?? '';
        row.append(bsel, ...[1, 10, 100].map((k) => h('button', { class: 'btn sm', onclick: () => void this.act(`+${k} ${BLD_BY_ID[this.wbid]?.name} in ${sel.name}`, () => {
          if (!this.s.world.sites[sel.id]) return;
          this.s.buildings[this.wbid] = (this.s.buildings[this.wbid] ?? 0) + k;
          placeUnits(this.s, this.wbid, k, sel.id);
          touchWorld(this.s);
        }) }, `+${k} hier`)));
        row.append(h('span', { class: 'tiny muted' }, `Verwaltet durch: ${governedBy(s, sel.id) ?? '—'}`));
      }
      row.append(h('button', { class: 'btn sm', onclick: () => void this.act(`${GOVERNANCE[sel.level].name} ${s.world.gov[sel.id] ? 'aus' : 'an'}: ${sel.name}`, () => {
        const on = !this.s.world.gov[sel.id];
        if (!setGov(this.s, sel.id, on)) this.app.toast(`${GOVERNANCE[sel.level].name} erst ab Zeitalter ${GOVERNANCE[sel.level].era}`, 'warn');
      }) }, `${GOVERNANCE[sel.level].name} umschalten`));
      this.el.append(row);
    }
    this.el.append(h('div', { class: 'section-title' }, 'Gesamte Welt'));
    this.el.append(h('div', { class: 'row wrap' },
      h('button', { class: 'btn sm', onclick: () => void this.act('Alle sichtbaren Gebiete erkundet', () => { exploreWorld(this.s); }) }, 'Alles erkunden'),
      h('button', { class: 'btn sm', onclick: () => void this.act(`Welt bis Zeitalter ${this.s.era} erschlossen`, () => { openWorld(this.s, this.s.era); }, true) }, 'Alles erschließen + neu verteilen'),
      h('button', { class: 'btn sm', onclick: () => void this.act('Verwaltungsdurchlauf (alle Standorte)', () => {
        const n = manageSites(this.s, Object.keys(this.s.world.sites), { frac: 0.5, expand: true, specialize: true });
        const e = manageExpansion(this.s, 'mv', 0.5);
        this.app.toast(`${n} Verwaltungsaktionen${e ? ' + Expansion' : ''}`, 'info');
      }) }, 'Verwaltung jetzt ausführen')));
  }

  /** Campaign and Frontier test tools (all go through act(): restore point + test mark). */
  private playTab(): void {
    const s = this.s;
    const c = currentChapter(s);
    const m = currentMission(s);
    this.el.append(h('div', { class: 'section-title' }, 'Kampagne'));
    this.el.append(h('p', { class: 'small' }, c ? `Kapitel ${c.n}: ${c.title} · aktuelle Mission: ${m?.title ?? '—'}` : 'Kampagne abgeschlossen.'));
    const chSel = h('select', { class: 'inp dev-ch' }, ...CHAPTERS.map((x) => h('option', { value: String(x.n), selected: x === c }, `${x.n}. ${x.title}`)));
    this.el.append(h('div', { class: 'row wrap' },
      h('button', { class: 'btn sm', disabled: !m, onclick: () => void this.act(`Mission erledigt: ${m?.title}`, () => { if (m) this.s.campaign.done[m.id] = this.s.time.played; }) }, 'Aktuelle Mission erledigen (ohne Belohnung)'),
      chSel,
      h('button', { class: 'btn sm', onclick: () => void this.act(`Kampagne auf Kapitel ${chSel.value}`, () => {
        const n = Number(chSel.value);
        this.s.campaign.done = {};
        for (const x of CHAPTERS) if (x.n < n) for (const mm of x.missions) this.s.campaign.done[mm.id] = -1;
        this.s.campaign.seenCh = n - 1;
        evaluateCampaign(this.s, true);
      }) }, 'Zu Kapitel springen'),
      h('button', { class: 'btn sm', onclick: () => void this.act('Kampagne zurückgesetzt', () => { this.s.campaign = { done: {}, hidden: false, seenCh: 0, reps: {} }; }) }, 'Kampagne zurücksetzen')));
    this.el.append(h('div', { class: 'section-title' }, 'Frontier Operations'));
    const f = s.frontier;
    this.el.append(h('p', { class: 'small' }, frontierUnlocked(s)
      ? `Hangar ${Object.values(f.units).reduce((a, n) => a + n, 0)}/${hangarCap(s)} · Sektoren ${f.cleared} · Einsatz: ${f.op ? `${f.op.kind} Sektor ${f.op.sector}, Ergebnis ${f.op.result.won ? 'Sieg' : 'Niederlage'} nach ${f.op.result.ticks} s` : '—'} · Bauteile ${JSON.stringify(f.tier)}`
      : 'Gesperrt (ab Zeitalter 5).'));
    this.el.append(h('div', { class: 'row wrap' },
      h('button', { class: 'btn sm', onclick: () => void this.act('Frontier: Hangar gefüllt', () => {
        const cap = hangarCap(this.s);
        const ids = this.s.frontier.designs.map((d) => d.id);
        ids.forEach((id, i) => { this.s.frontier.units[id] = Math.floor(cap / ids.length) + (i === 0 ? cap % ids.length : 0); });
      }) }, 'Hangar füllen (kostenlos)'),
      h('button', { class: 'btn sm', disabled: !f.op, onclick: () => void this.act('Frontier: Einsatz sofort beendet', () => { finish(this.s); }) }, 'Einsatz sofort beenden'),
      h('button', { class: 'btn sm', onclick: () => void this.act('Frontier: +3 Sektoren', () => { this.s.frontier.cleared += 3; }) }, '+3 Sektoren gesichert'),
      h('button', { class: 'btn sm', onclick: () => void this.act('Frontier: Bauteile Mk +1', () => {
        for (const k of ['laser', 'railgun', 'missiles', 'shield', 'armor', 'pd']) this.s.frontier.tier[k] = Math.min(MAX_TIER, (this.s.frontier.tier[k] ?? 1) + 1);
      }) }, 'Alle Bauteile Mk +1'),
      h('button', { class: 'btn sm', onclick: () => void this.act('Frontier zurückgesetzt', () => { this.s.frontier = createFrontier(); }) }, 'Frontier zurücksetzen')));
    // read-only balance view (no manipulation)
    if (frontierUnlocked(s)) {
      const tbl = h('div', { class: 'dev-nodes' });
      for (let n = Math.max(1, f.cleared - 1); n <= f.cleared + 4; n++) {
        const sec = sector(s.seed, n);
        const p = predict(s, n);
        tbl.append(h('div', { class: 'dev-node' }, h('span', null, `${n}. ${sec.name} (${sec.trait})`), h('span', { class: 'tiny muted' }, `Bedrohung ${Math.round(sec.threat)} · Flotte ${Math.round(p.mine)} · Siegchance ${Math.round(p.chance * 100)} %`)));
      }
      this.el.append(h('div', { class: 'section-title' }, 'Sektor-Vorschau (nur lesen)'), tbl,
        h('p', { class: 'tiny muted' }, `Startbaupläne: ${STARTER_DESIGNS.map((d) => d.name).join(', ')}`));
    }
  }

  /** Wrap a manipulation: backup, mutate, mark, refresh. */
  private async act(label: string, f: () => void, big = false): Promise<void> {
    if (big && !(await confirmModal(label, [h('p', null, 'Diese Änderung ist umfangreich. Ein Wiederherstellungspunkt wird angelegt.')], 'Ausführen', true))) return;
    await this.game.backup(`Vor Dev: ${label}`);
    try {
      f();
      markTest(this.game.state, label);
      markDirty(this.game.state);
      this.game.refreshRates();
      this.app.toast(`Dev: ${label}`, 'info');
    } catch (e) { this.game.error(e); this.app.toast(`Fehler: ${(e as Error).message}`, 'bad'); }
    this.invalidate();
  }

  private btn(label: string, f: () => void, cls = 'ghost'): HTMLButtonElement {
    return h('button', { class: `btn small ${cls}`, onclick: f }, label);
  }

  private resTab(): void {
    const s = this.s;
    const sel = h('select', { onchange: (e: Event) => { this.res = (e.target as HTMLSelectElement).value; this.invalidate(); } },
      ...RESOURCES.map((r) => h('option', { value: r.id, selected: r.id === this.res }, `${r.name}${r.meta ? ' (Meta)' : ''}`)));
    const amount = h('input', { type: 'text', value: '1e6', style: 'width:110px', placeholder: 'z. B. 1e30, 5 Mrd, 2|1e6' });
    const cur = h('b');
    this.bind(() => setText(cur, fmt(this.s.res[this.res] ?? Big.ZERO)));
    const val = (): Big => {
      try { const v = Big.parse(amount.value); if (v.isZero() && !/^\s*0/.test(amount.value)) throw new Error('ungültig'); return v; } catch { this.app.toast('Ungültiger Wert', 'bad'); throw new Error('invalid'); }
    };
    const op = (o: ResOp, label: string) => this.btn(label, () => { let v: Big; try { v = val(); } catch { return; } void this.act(`${this.res} ${label} ${amount.value}`, () => modifyResource(this.game.state, this.res, o, v)); });
    this.el.append(h('div', { class: 'card' }, h('div', { class: 'row wrap', style: 'gap:6px' }, sel, h('span', null, 'Bestand:'), cur),
      h('div', { class: 'row wrap', style: 'gap:6px;margin-top:6px' }, amount, op('add', '+'), op('sub', '−'), op('set', '='), op('mulPct', '× %'), op('fill', 'Lager füllen')),
      h('div', { class: 'row wrap', style: 'gap:4px;margin-top:6px' }, ...['1e3', '1e6', '1e12', '1e30', '1e100', '1e308', '1e1000'].map((v) => this.btn(v, () => { amount.value = v; })))));
    this.el.append(h('div', { class: 'card' }, h('h3', null, 'Alle Ressourcen'), h('div', { class: 'row wrap', style: 'gap:6px' },
      ...[10, 1000, 1e6, 1e12].map((f) => this.btn(`×${fmt(f)}`, () => void this.act(`Alle Ressourcen ×${f}`, () => scaleAllResources(this.game.state, Big.fromNumber(f))))),
      this.btn('Alle auf 0', () => void this.act('Alle Ressourcen 0', () => { for (const r of PRODUCIBLE) this.game.state.res[r.id] = Big.ZERO; }), 'danger'))));
    // stress test for layout stability: values jump by up to ±3 orders of magnitude 4× per second
    this.el.append(h('div', { class: 'card' }, h('h3', null, 'Ressourcen-Sturm'),
      h('p', { class: 'small' }, 'Lässt alle Bestände 8× pro Sekunde zwischen 0 und 10^150 springen (60 s). Prüft, dass Knöpfe und Anzeigen dabei stillstehen.'),
      h('div', { class: 'row wrap', style: 'gap:6px' },
        storm ? this.btn('Sturm beenden', () => { stopStorm(); this.invalidate(); }, 'danger')
          : this.btn('Sturm starten (60 s)', () => void this.act('Ressourcen-Sturm', () => { stopStorm(); storm = startResourceStorm(() => this.game.state, 120, () => this.game.refreshRates()); stormTimer = setTimeout(() => { stopStorm(); this.invalidate(); }, 60000); })))));
    void s;
  }

  private unlockTab(): void {
    const s = this.s;
    const eraSel = h('select', null, ...ERAS.map((e) => h('option', { value: String(e.id), selected: e.id === s.era }, `${e.id}. ${e.name}`)));
    const count = h('input', { type: 'number', value: '25', min: '0', max: '100000', style: 'width:80px' });
    const layerSel = h('select', null, ...LAYERS.map((l) => h('option', { value: l.id }, l.name)));
    const pAmount = h('input', { type: 'text', value: '100', style: 'width:90px' });
    this.el.append(h('div', { class: 'card' }, h('h3', null, 'Fortschritt'),
      h('div', { class: 'row wrap', style: 'gap:6px' }, eraSel, this.btn('Zeitalter setzen', () => void this.act(`Zeitalter ${eraSel.value}`, () => setEra(this.game.state, Number(eraSel.value)))),
        this.btn('Alle Zeitalter', () => void this.act('Alle Zeitalter', () => setEra(this.game.state, MAX_ERA), true))),
      h('div', { class: 'row wrap', style: 'gap:6px;margin-top:6px' },
        this.btn('Forschung (aktuelles Z.)', () => void this.act('Forschung freigeschaltet', () => unlockTechs(this.game.state))),
        this.btn('Inkl. Doktrinen', () => void this.act('Forschung inkl. Doktrinen', () => unlockTechs(this.game.state, this.game.state.era, ['unlock', 'key', 'refine', 'doctrine']))),
        this.btn(`Alle ${TECHS.length} Techs`, () => void this.act('Alle Technologien', () => unlockTechs(this.game.state, MAX_ERA, ['unlock', 'key', 'refine', 'doctrine']), true))),
      h('div', { class: 'row wrap', style: 'gap:6px;margin-top:6px' }, count, this.btn('Gebäude setzen', () => void this.act(`Gebäude ${count.value}`, () => grantBuildings(this.game.state, Math.max(0, Math.floor(Number(count.value) || 0)))))),
      h('div', { class: 'row wrap', style: 'gap:6px;margin-top:6px' },
        this.btn('Errungenschaften', () => void this.act('Errungenschaften', () => unlockAchievements(this.game.state))),
        this.btn('Herausforderungen', () => void this.act('Herausforderungen', () => completeChallenges(this.game.state))),
        this.btn('Megaprojekte', () => void this.act('Megaprojekte', () => completeProjects(this.game.state))),
        this.btn('Artefakte', () => void this.act('Artefakte', () => grantArtifacts(this.game.state))))));
    this.el.append(h('div', { class: 'card' }, h('h3', null, 'Prestige'),
      h('div', { class: 'row wrap', style: 'gap:6px' }, layerSel, pAmount, this.btn('Währung gewähren', () => {
        let v: Big; try { v = Big.parse(pAmount.value); } catch { return; }
        void this.act(`Prestige ${layerSel.value} +${pAmount.value}`, () => grantPrestige(this.game.state, layerSel.value as LayerId, v));
      }))));
    const ev = h('select', null, ...EVENTS.map((e) => h('option', { value: e.id }, e.name)));
    this.el.append(h('div', { class: 'card' }, h('h3', null, 'Ereignisse'), h('div', { class: 'row wrap', style: 'gap:6px' }, ev,
      this.btn('Auslösen', () => void this.act(`Ereignis ${ev.value}`, () => { this.game.state.events.active = { id: ev.value, ttl: 150 }; })),
      this.btn('Nächstes sofort', () => void this.act('Ereignis-Timer 0', () => { this.game.state.events.next = 0; })))));
    const subs: [Subsystem, string][] = [['run', 'Durchlauf'], ['resources', 'Ressourcen'], ['buildings', 'Gebäude'], ['techs', 'Forschung'], ['automation', 'Automatik'], ['achievements', 'Errungenschaften'], ['prestige', 'Prestige'], ['challenges', 'Herausforderungen'], ['projects', 'Megaprojekte'], ['expeditions', 'Expeditionen'], ['events', 'Ereignisse']];
    this.el.append(h('div', { class: 'card' }, h('h3', null, 'Subsysteme zurücksetzen'), h('div', { class: 'row wrap', style: 'gap:6px' },
      ...subs.map(([id, n]) => this.btn(n, () => void this.act(`Reset ${n}`, () => resetSubsystem(this.game.state, id), true), 'danger')))));
  }

  private timeTab(): void {
    const g = this.game;
    const speedSeg = seg<number>([[1, '1×'], [2, '2×'], [10, '10×'], [100, '100×'], [1000, '1000×']], g.speed, (v) => {
      g.speed = v;
      if (v > 1) markTest(g.state, `Zeitraffer ${v}×`);
      this.invalidate();
    });
    const pause = this.btn(g.paused ? 'Fortsetzen' : 'Pausieren', () => { g.paused = !g.paused; this.invalidate(); }, g.paused ? 'primary' : 'ghost');
    const step = this.btn('Einzelner Tick (1 s)', () => { tick(g.state, 1); g.refreshRates(); this.app.update(); });
    this.el.append(h('div', { class: 'card' }, h('h3', null, 'Spielgeschwindigkeit'), speedSeg, h('div', { class: 'row', style: 'gap:6px;margin-top:6px' }, pause, step),
      h('p', { class: 'tiny muted' }, 'Hohe Geschwindigkeiten nutzen größere Simulationsschritte (max. 5 s je Schritt).')));
    const offs: [number, string][] = [[60, '1 min'], [600, '10 min'], [3600, '1 h'], [8 * 3600, '8 h'], [86400, '1 Tag'], [7 * 86400, '1 Woche'], [30 * 86400, '30 Tage']];
    this.el.append(h('div', { class: 'card' }, h('h3', null, 'Offline-Simulation'), h('p', { class: 'small muted' }, 'Simuliert echte Abwesenheit mit vollständiger Logik (Automatik, Ereignisse, Expeditionen) und zeigt danach die Zusammenfassung.'),
      h('div', { class: 'row wrap', style: 'gap:6px' }, ...offs.map(([sec, l]) => this.btn(l, async () => {
        await g.backup(`Vor Offline-Simulation ${l}`);
        markTest(g.state, `Offline-Simulation ${l}`);
        this.busy = `Simuliere ${l} …`;
        this.invalidate();
        try { await g.runOffline(sec, true); } finally { this.busy = ''; this.invalidate(); }
      })))));
  }

  // ------------------------------------------------------------ graphics & world (render-only, never touches the save)

  private gfxTab(): void {
    const w = this.app.world3d;
    this.el.append(h('p', { class: 'small muted' }, 'Alles in diesem Bereich wirkt nur auf die Darstellung – der Spielstand bleibt unverändert und wird nicht als Testprofil markiert.'));
    if (!w) { this.el.append(h('p', { class: 'warn' }, 'Kein 3D-Renderer aktiv (2D-Karte oder kein WebGL 2) – Grafikwerkzeuge stehen nur in der 3D-Welt zur Verfügung.')); return; }
    // world views (all 12, regardless of progress)
    this.el.append(h('div', { class: 'card' }, h('h3', null, 'Weltansichten'),
      h('div', { class: 'row wrap', style: 'gap:4px' }, ...ERAS.map((e) => this.btn(`${e.id} ${e.name}`, () => { w.showEra(e.id, true); this.invalidate(); }, w.view === e.id ? 'primary' : 'ghost'))),
      h('div', { class: 'row wrap', style: 'gap:6px;margin-top:6px' },
        this.btn('Sofort (ohne Übergang)', () => { w.showEra(w.view === 12 ? 1 : w.view + 1, true, 'instant'); this.invalidate(); }),
        this.btn('Evolutionsflug testen', () => void w.playEvolution(w.view)),
        this.btn('Aktueller Ära folgen', () => { w.followEra(); this.invalidate(); }))));
    // camera
    const cam = h('div', { class: 'row wrap', style: 'gap:4px' }, ...w.presetNames().map((n, i) => this.btn(n || `Preset ${i + 1}`, () => w.flyPreset(i))));
    this.el.append(h('div', { class: 'card' }, h('h3', null, 'Kamera'), cam,
      h('div', { class: 'row wrap', style: 'gap:10px;margin-top:8px' },
        h('label', { class: 'row small' }, toggleEl(w.rig.free, (v) => w.setFreeCamera(v)), 'Freie Kamera (WASD, Q/E, Maus)'),
        h('label', { class: 'row small' }, toggleEl(w.cinematic, (v) => this.app.setCinematic(v)), 'Kino-Autopilot'),
        this.btn('Fokus: nächstes Bauwerk', () => w.focusNext()))));
    // quality + effects
    const q = seg<Quality>([['auto', 'Auto'], ['eco', 'Eco'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra'], ['cinematic', 'Cinematic']], prefs.quality, (v) => { prefs.quality = v; savePrefs(); w.setQuality(v); });
    const fx = h('div', { class: 'row wrap', style: 'gap:10px;margin-top:8px' }, ...(Object.keys(FX_LABEL) as (keyof FxToggles)[]).map((k) => h('label', { class: 'row small' }, toggleEl(w.fx[k], (v) => w.setFx(k, v)), FX_LABEL[k])));
    this.el.append(h('div', { class: 'card' }, h('h3', null, 'Qualität & Effekte'), q, fx));
    // stress + megaprojects
    const stress = seg<number>([[1, '1×'], [10, '10×'], [1000, '1000×'], [1e6, '10⁶×'], [1e9, '10⁹×']], w.stress, (v) => w.setStress(v));
    this.el.append(h('div', { class: 'card' }, h('h3', null, 'Stresstest & Megaprojekte'),
      h('p', { class: 'tiny muted' }, 'Multipliziert die dargestellten Gebäudezahlen (Aggregation: Milliarden Maschinen sehen mächtiger aus als Tausende) – nur visuell.'), stress,
      h('label', { class: 'row small', style: 'margin-top:8px' }, toggleEl(w.previewProjects, (v) => { w.previewProjects = v; w.setStress(w.stress); }), `Alle ${PROJECTS.length} Megaprojekte vollendet zeigen (Vorschau)`)));
    // live statistics
    const kv = h('div', { class: 'kv small' });
    for (const k of Object.keys(w.info())) { const v = h('b'); kv.append(h('span', null, k), v); this.bind(() => setText(v, String(this.app.world?.info()[k] ?? ''))); }
    this.el.append(h('div', { class: 'card' }, h('h3', null, 'Leistung & WebGL'), kv));
    // screenshot mode
    const shotOut = h('div', { class: 'row wrap', style: 'gap:6px;margin-top:6px' });
    this.el.append(h('div', { class: 'card' }, h('h3', null, 'Screenshot-Modus'),
      h('div', { class: 'row wrap', style: 'gap:6px' },
        this.btn('Bild aufnehmen (PNG)', async () => {
          const url = await w.screenshot();
          shotOut.replaceChildren(h('a', { class: 'btn small primary', href: url, download: `aeon-era${w.view}-${Date.now()}.png` }, 'Herunterladen'), h('img', { src: url, style: 'max-width:160px;border-radius:6px;border:1px solid var(--line)' }));
        }),
        this.btn('UI 8 s ausblenden', () => { document.body.classList.add('cinematic'); setTimeout(() => { if (!w.cinematic) document.body.classList.remove('cinematic'); }, 8000); })),
      shotOut));
    // model preview
    const cv = h('canvas', { style: 'width:100%;height:260px;display:block;border-radius:10px;border:1px solid var(--line)' });
    const info = h('p', { class: 'tiny muted' });
    const kinds = [...new Set(BUILDINGS.map((b) => b.visual as string)), 'veh-drone', 'veh-shuttle', 'veh-skiff'];
    const VEH: Record<string, string> = { 'veh-drone': 'Fahrzeug: Lastendrohne (Zeitalter 1–4)', 'veh-shuttle': 'Fahrzeug: Fähre (5–7)', 'veh-skiff': 'Fahrzeug: Feldgleiter (8–12)' };
    const kindSel = h('select', { onchange: (e: Event) => { this.pvKind = (e.target as HTMLSelectElement).value; this.showPreview(info); } }, ...kinds.map((k) => h('option', { value: k, selected: k === this.pvKind }, VEH[k] ?? `${k} – ${BUILDINGS.filter((b) => b.visual === k).map((b) => b.name).slice(0, 2).join(', ')}`)));
    const eraSel = h('select', { onchange: (e: Event) => { this.pvEra = Number((e.target as HTMLSelectElement).value); this.showPreview(info); } }, ...ERAS.map((e) => h('option', { value: String(e.id), selected: e.id === this.pvEra }, `Palette ${e.id} ${e.name}`)));
    const det = seg<number>([[1, 'LOD hoch'], [0.5, 'LOD niedrig']], this.pvDetail, (v) => { this.pvDetail = v; this.showPreview(info); });
    const lvl = seg<number>([[0, 'Stufe 0'], [1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5']], this.pvLevel, (v) => { this.pvLevel = v; this.showPreview(info); });
    const bld = seg<number>([[0, 'Fertig'], [0.6, 'Im Bau']], this.pvBuild, (v) => { this.pvBuild = v; this.showPreview(info); });
    this.el.append(h('div', { class: 'card' }, h('h3', null, 'Modellvorschau'), h('div', { class: 'row wrap', style: 'gap:6px;margin-bottom:6px' }, kindSel, eraSel, det), h('div', { class: 'row wrap', style: 'gap:6px;margin-bottom:6px' }, h('span', { class: 'tiny muted' }, 'Modernisierung'), lvl, bld), cv, info));
    if (this.preview) { this.preview.dispose(); this.preview = null; }
    void import('../../render/preview').then((m) => {
      if (!cv.isConnected) return;
      this.preview = new m.ModelPreview(cv);
      this.showPreview(info);
    }).catch((e) => setText(info, `Vorschau nicht verfügbar: ${(e as Error).message}`));
  }

  private showPreview(info: HTMLElement): void {
    if (!this.preview) return;
    this.preview.show(this.pvKind, this.pvEra, this.pvDetail, this.pvLevel, this.pvBuild);
    setText(info, `${this.pvKind}: ${Math.round(this.preview.tris).toLocaleString('de-DE')} Dreiecke · bewegliche Teile werden im Vertex-Shader animiert`);
  }

  // ------------------------------------------------------------ sequences & audio

  private mediaTab(): void {
    const a = this.app;
    const s = this.s;
    this.el.append(h('p', { class: 'small muted' }, `Sequenz- und Audiotests verändern den Spielstand nicht. Einstellung „Filmsequenzen“: ${prefs.sequences === 'off' ? 'Aus – Tests werden trotzdem nicht abgespielt; in den Einstellungen aktivieren' : prefs.sequences === 'short' ? 'Kurz' : 'Voll'}.`));
    const eraSel = h('select', null, ...ERAS.map((e) => h('option', { value: String(e.id), selected: e.id === Math.min(12, s.era + 1) }, `${e.id}. ${e.name}`)));
    const defs: [string, () => SeqDef][] = [
      ['Durchbruch', () => ({ kind: 'breakthrough', kicker: 'Forschungsdurchbruch', title: 'Fusionszündung', subtitle: 'Test-Sequenz' })],
      ['Megaprojekt', () => ({ kind: 'project', kicker: 'Megaprojekt vollendet', title: PROJECTS[3]!.name, subtitle: PROJECTS[3]!.reward })],
      ['Erste Kolonie', () => ({ kind: 'colony', kicker: 'Erste Kolonie', title: 'Eine neue Welt', subtitle: 'Test-Sequenz' })],
      ['Prestige', () => ({ kind: 'prestige', kicker: 'Erstes Rebirth', title: 'Rebirth', subtitle: 'Test-Sequenz', items: [{ res: 'echoes', text: 'Neue Währung: Echos' }] })],
      ['Reality Reset', () => ({ kind: 'reality', kicker: 'Erster Reality Reset', title: 'Neue Wirklichkeit', subtitle: 'Test-Sequenz' })],
      ['Infinity', () => ({ kind: 'infinity', kicker: 'Jenseits von allem', title: 'Infinity', subtitle: 'Test-Sequenz' })],
    ];
    this.el.append(h('div', { class: 'card' }, h('h3', null, 'Filmsequenzen'),
      h('div', { class: 'row wrap', style: 'gap:6px' }, eraSel, this.btn('Evolution abspielen', () => { this.app.close(); a.seq.play(evolutionDef(Number(eraSel.value)), true); })),
      h('div', { class: 'row wrap', style: 'gap:6px;margin-top:6px' }, ...defs.map(([n, d]) => this.btn(n, () => { this.app.close(); a.seq.play(d(), true); }))),
      h('p', { class: 'tiny muted' }, 'Hinweis: Die Evolutionssequenz fliegt in die gewählte Welt; danach folgt die Kamera wieder der echten Ära.')));
    // audio
    const st = h('b');
    this.bind(() => setText(st, a.audio.state()));
    const sfx: SfxId[] = ['click', 'toggle', 'open', 'close', 'pulse', 'buy', 'buyBig', 'research', 'achievement', 'event', 'error', 'discharge', 'launch', 'era', 'prestige'];
    const scape = h('select', null, ...ERAS.map((e) => h('option', { value: String(e.id), selected: e.id === s.era }, `${e.id}. ${e.name}`)));
    const inten = h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: '0.5' });
    inten.addEventListener('input', () => a.audio.setIntensity?.(Number(inten.value)));
    this.el.append(h('div', { class: 'card' }, h('h3', null, 'Audio'), h('p', { class: 'small' }, 'Status: ', st, ' – vollständig prozedural (Web Audio), keine Audiodateien.'),
      h('div', { class: 'section-title' }, 'Effekte'),
      h('div', { class: 'row wrap', style: 'gap:4px' }, ...sfx.map((id) => this.btn(id, () => { a.audio.unlock(); a.audio.play(id); }))),
      h('div', { class: 'section-title' }, 'Sequenz-Cues'),
      h('div', { class: 'row wrap', style: 'gap:4px' }, ...['breakthrough', 'project', 'prestige', 'evolution', 'infinity'].map((k) => this.btn(k, () => { a.audio.unlock(); a.audio.cue?.(k); }))),
      h('div', { class: 'section-title' }, 'Klanglandschaft & Musikschichten'),
      h('div', { class: 'row wrap', style: 'gap:6px' }, scape, this.btn('Anhören', () => a.audio.previewEra?.(Number(scape.value))), this.btn('Zur Spiel-Ära', () => a.audio.setEra(this.s.era))),
      h('div', { class: 'row', style: 'gap:8px;margin-top:8px' }, h('span', { class: 'small' }, 'Intensität'), inten),
      h('p', { class: 'tiny muted' }, 'Intensität blendet Arpeggio (ab ~0), Puls (ab 0.55) und Leitmelodie (ab 0.85) ein. Im Spiel folgt sie dem Zeitalterfortschritt und aktiven Fähigkeiten.')));
  }

  private diagTab(): void {
    const g = this.game;
    const kv = h('div', { class: 'kv small' });
    const rows: [string, () => string][] = [
      ['FPS', () => this.app.world ? `${this.app.world.fps.toFixed(0)} (${this.app.world.frameMs.toFixed(1)} ms/Frame)` : 'kein Renderer'],
      ['Tick-Dauer', () => `${g.diag.tickMs.toFixed(2)} ms`],
      ['Ticks gesamt', () => String(g.diag.ticks)],
      ['Geschwindigkeit', () => `${g.speed}×${g.paused ? ' (pausiert)' : ''}`],
      ['Wertproduktion', () => `${fmt(g.rates.valueRate)}/s`],
      ['Globaler Multiplikator', () => `×${fmt(Big.pow10(g.rates.globalLog))}`],
      ['Engpässe', () => g.rates.bottlenecks.join(', ') || '—'],
      ['Nächstes Zeitalter', () => { const r = eraRequirements(g.state); return r ? Object.entries(r).map(([k, v]) => `${k} ${fmt(g.state.res[k] ?? Big.ZERO)}/${fmt(v)}`).join(' · ') : '—'; }],
      ['Speicherstand', () => `${(g.diag.lastSaveBytes / 1024).toFixed(1)} KB · ${g.diag.lastSaveAt ? fmtTime((Date.now() - g.diag.lastSaveAt) / 1000) + ' her' : 'nie'}`],
      ['Speicher-Backend', () => g.diag.backend],
      ['Slot', () => `${g.slot}${g.state.meta.isTest ? ' (Test)' : ''}`],
      ['Service Worker', () => (navigator.serviceWorker?.controller ? 'aktiv' : 'nicht aktiv')],
      ['Ereignis', () => g.state.events.active ? g.state.events.active.id : `nächstes in ~${fmtTime(g.state.events.next)}`],
      ['Temporäre Effekte', () => g.state.temps.map((t) => `${t.label} ${Math.ceil(t.remaining)}s`).join(', ') || '—'],
      ['Mods-Quellen', () => String(getMods(g.state).sources.length)],
    ];
    if (this.app.world) for (const [k, v] of Object.entries(this.app.world.info())) rows.push([k, () => String(this.app.world?.info()[k] ?? v)]);
    for (const [k, f] of rows) { const v = h('b'); kv.append(h('span', null, k), v); this.bind(() => setText(v, f())); }
    const warn = h('p', { class: 'small warn' });
    this.bind(() => {
      const w: string[] = [];
      if (this.app.world && this.app.world.fps < 40) w.push('Bildrate unter 40 FPS – Qualität reduzieren.');
      if (g.diag.tickMs > 8) w.push('Simulationsschritt > 8 ms.');
      if (g.diag.lastSaveBytes > 400_000) w.push('Speicherstand > 400 KB.');
      setText(warn, w.join(' '));
    });
    this.el.append(h('div', { class: 'card' }, h('h3', null, 'Laufzeit'), kv, warn));
    const out = h('pre', { class: 'diag-out' });
    this.el.append(h('div', { class: 'card' }, h('h3', null, 'Prüfungen'), h('div', { class: 'row wrap', style: 'gap:6px' },
      this.btn('Spielstand validieren', () => {
        const issues = validateState(g.state);
        out.textContent = issues.length ? issues.map((i) => `${i.path}: ${i.problem}${i.fixed ? ' (repariert)' : ''}`).join('\n') : '✓ Keine Probleme gefunden.';
      }),
      this.btn('Roundtrip testen', () => {
        const a = serialize(g.state);
        const b = serialize(deserialize(a));
        out.textContent = a === b ? `✓ Serialisierung stabil (${a.length} Bytes)` : `✗ Abweichung nach Roundtrip (${a.length} vs ${b.length} Bytes)`;
      }),
      this.btn('Freischaltbedingungen', () => {
        const lines: string[] = [];
        const locked = TECHS.filter((t) => t.era === g.state.era && !g.state.techs[t.id]).slice(0, 30);
        for (const t of locked) lines.push(`${t.name}: req=[${t.req.join(', ')}]${t.reqBuilding ? ` bld=${t.reqBuilding.id}≥${t.reqBuilding.count}` : ''}`);
        out.textContent = lines.join('\n') || '—';
      }),
      this.btn('Fehlerprotokoll', () => { out.textContent = g.diag.errors.join('\n\n') || 'Keine Fehler protokolliert.'; }),
      this.btn('Ereignisprotokoll', () => { out.textContent = g.state.log.slice(-40).map((l) => `${fmtTime(l.t)} [${l.kind}] ${l.text}`).join('\n'); })),
      out));
  }

  private profilesTab(): void {
    this.el.append(h('p', { class: 'small muted' }, 'Testprofile ersetzen den aktuellen Spielstand (vorher wird gesichert) und sind als Test markiert. Empfohlen: zuerst in den Testslot wechseln.'));
    for (const p of PROFILES) {
      this.el.append(h('div', { class: 'card upg' }, h('div', null, h('h3', null, p.name), h('p', { class: 'small' }, p.desc)),
        h('button', { class: 'btn small primary', disabled: !!this.busy, onclick: () => void this.loadProfile(p.id, p.name) }, 'Laden')));
    }
  }

  private async loadProfile(id: ProfileId, name: string): Promise<void> {
    if (!(await confirmModal(`Testprofil „${name}“ laden?`, [h('p', null, `Ersetzt den Stand in Slot „${this.game.slot}“. Ein Wiederherstellungspunkt wird angelegt.`)], 'Laden', true))) return;
    await this.game.backup(`Vor Testprofil ${name}`);
    this.busy = `Erzeuge Profil „${name}“ …`;
    this.invalidate();
    try {
      const json = await this.makeProfile(id);
      const st = deserialize(json);
      const issues = validateState(st);
      st.meta.isTest = true;
      st.meta.testReason ||= `Testprofil: ${name}`;
      st.meta.lastTick = Date.now();
      this.game.replaceState(st, `Testprofil geladen: ${name}${issues.length ? ` (${issues.length} Reparaturen)` : ''}`);
      await this.game.save('profile');
    } catch (e) {
      this.game.error(e);
      this.app.toast(`Profil fehlgeschlagen: ${(e as Error).message}`, 'bad');
    } finally {
      this.busy = '';
      this.invalidate();
    }
  }

  private makeProfile(id: ProfileId): Promise<string> {
    const seed = Math.floor(Math.random() * 1e9);
    if (typeof Worker === 'undefined') return Promise.resolve(buildProfile(id, seed));
    return new Promise((resolve, reject) => {
      const w = new Worker(new URL('../../workers/profile.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (ev: MessageEvent<{ progress?: number; done?: boolean; json?: string; error?: string }>) => {
        if (ev.data.progress !== undefined) { this.busy = `Erzeuge Profil … ${(ev.data.progress * 100).toFixed(0)} %`; this.invalidate(); this.refresh(); return; }
        w.terminate();
        if (ev.data.error) reject(new Error(ev.data.error)); else resolve(ev.data.json!);
      };
      w.onerror = (e) => { w.terminate(); reject(new Error(e.message)); };
      w.postMessage({ id, seed });
    });
  }
}
