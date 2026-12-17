/**
 * World panels: the place panel (Ort) manages the site or map the player is
 * looking at; the facility panel (Anlage) is the detail view of one building
 * group at one site. Everything shown is read from the live simulation and
 * every control changes the simulation itself (no cosmetic switches).
 */
import { Big } from '../../core/bignum';
import { ancestors, children, GOVERNANCE, INFRA, INFRA_IDS, LEVEL_NAMES, NODE_BY_ID, SITES, SPECS, SPEC_BY_ID, isUnder, nodeEra, type NodeDef } from '../../content/atlas';
import { BLD_BY_ID, BUILDINGS, type BuildingDef } from '../../content/buildings';
import { ERAS } from '../../content/eras';
import { RES_BY_ID } from '../../content/resources';
import { BRANCH_NAMES, TECHS, type TechDef } from '../../content/techs';
import { buildingCost, buyBuilding, canAfford, isBuildingUnlocked, maxBuyable } from '../../engine/economy';
import { hasFeature, markDirty } from '../../engine/modifiers';
import { canResearch, research, techCost, techStatus } from '../../engine/progression';
import {
  DEPOSIT_EFFECT, accepts, branchTechs, buildInfra, canGovern, canInfra, canModernize, canOpen, canScan, canSpecialize, depositMul, effective, governedBy,
  groupInfo, infraCost, isOpen, lvMax, MODERN_MAX, modernize, modernizeCost, moveUnits, nodeBuildings, nodeOpenSites, nodeUnits, openCost, openSite,
  reachable, scanCost, scanTime, setGov, setMode, setOff, setPrio, setSpec, siteCapacity, siteLoad, SPEC_MIN_LOAD, startScan, suggestSpec, visible,
} from '../../engine/world';
import { patchCosts, fmt, h, progress, resName, setProgress, setText, toggle } from '../dom';
import { ico, resGlyph } from '../icons';
import { Panel } from '../panel';
import { prefs } from '../prefs';

const KIND: Record<BuildingDef['kind'], string> = { producer: 'Produzent', converter: 'Umwandler', booster: 'Verstärker', storage: 'Speicher' };
const pct = (x: number) => `${x >= 1 ? '+' : '−'}${Math.abs((x - 1) * 100).toFixed(0)} %`;
const rateLine = (m: Record<string, Big>) => Object.entries(m).filter(([, v]) => v.gt(0));

/** main output resource of a building (pin glyph, list icons) */
export function mainRes(b: BuildingDef): string {
  return Object.keys(b.prod)[0] ?? Object.keys(b.storage)[0] ?? Object.keys(b.cons)[0] ?? 'energy';
}

export function placeStatus(s: import('../../engine/state').GameState, id: string): string {
  const n = NODE_BY_ID[id]!;
  if (n.level === 'site') {
    if (isOpen(s, id)) return `${siteLoad(s, id)}/${siteCapacity(s, id)} Anlagen`;
    if (s.world.scan?.id === id) return `Erkundung ${Math.round((1 - s.world.scan.left / s.world.scan.total) * 100)} %`;
    if (s.era < n.era) return `ab Zeitalter ${n.era}`;
    return s.world.known[id] ? 'erschließbar' : 'unerforscht';
  }
  const open = nodeOpenSites(s, id);
  if (open) return `${open} ${open === 1 ? 'Standort' : 'Standorte'} · ${nodeUnits(s, id)} Anlagen`;
  if (s.world.scan && isUnder(s.world.scan.id, id)) return 'Erkundung läuft';
  const e = nodeEra(id);
  return s.era < e ? `ab Zeitalter ${e}` : 'unerforscht';
}

// =====================================================================================
// Place panel
// =====================================================================================

export class PlacePanel extends Panel {
  id = 'place';
  title = 'Ort';
  icon = 'world';
  /** node shown (null = the place the world is showing) */
  node: string | null = null;

  override visible(): boolean { return false; }

  get target(): string { return this.node ?? this.app.place; }

  override structure(): string {
    const s = this.s;
    const id = this.target;
    const n = NODE_BY_ID[id];
    if (!n) return 'x';
    if (n.level === 'site') {
      const st = s.world.sites[id];
      return [id, !!st, !!s.world.known[id], s.world.scan?.id ?? '', st ? Object.keys(st.b).sort().join(',') : '', st?.spec ?? '', s.era, s.world.gov[id] ?? 0, BUILDINGS.filter((b) => isBuildingUnlocked(s, b)).length].join('|');
    }
    return [id, s.era, s.stats.maxEra, Object.keys(s.world.sites).length, Object.keys(s.world.known).length, s.world.scan?.id ?? '', Object.keys(s.world.gov).join(',')].join('|');
  }

  build(): void {
    const id = this.target;
    const n = NODE_BY_ID[id];
    if (!n) return;
    this.title = n.name;
    this.el.append(this.header(n));
    if (n.level === 'site') this.buildSite(n);
    else this.buildMap(n);
  }

  private header(n: NodeDef): HTMLElement {
    const s = this.s;
    const path = ancestors(n.id).reverse().filter((a) => reachable(s, a.id));
    const crumbs = h('div', { class: 'pl-path tiny muted' }, ...path.map((a) => h('button', { class: 'link', onclick: () => this.app.go(a.id) }, a.name)).flatMap((b, i) => (i ? [' › ', b] : [b])));
    const stat = h('span', { class: 'pill' });
    this.bind(() => setText(stat, placeStatus(this.s, n.id)));
    const here = this.app.place === n.id;
    return h('div', { class: 'pl-head', style: `--c:${n.color}` },
      crumbs,
      h('div', { class: 'row wrap' }, h('span', { class: 'pill lvl' }, LEVEL_NAMES[n.level]), stat, h('span', { class: 'spacer' }),
        here ? null : h('button', { class: 'btn sm primary', onclick: () => this.app.go(n.id) }, ico('eye', 14), ' Ansehen')),
      h('p', { class: 'small' }, n.desc));
  }

  // ------------------------------------------------------------------ site

  private buildSite(n: NodeDef): void {
    const s = this.s;
    const st = s.world.sites[n.id];
    // facts
    const facts = h('div', { class: 'pl-facts' });
    const eras = n.eras!;
    facts.append(h('div', null, h('small', null, 'Bauweise'), h('b', null, eras[0] === eras[1] ? ERAS[eras[0] - 1]!.name : `${ERAS[eras[0] - 1]!.name} – ${ERAS[eras[1] - 1]!.name}`)));
    if (n.deposits) {
      facts.append(h('div', null, h('small', null, 'Vorkommen'), h('b', { class: 'row', style: 'gap:6px' }, ...Object.entries(n.deposits).map(([r, v0]) => [r, +(1 + (v0 - 1) * DEPOSIT_EFFECT).toFixed(2)] as const).map(([r, v]) => h('span', { class: 'dep', title: `${resName(r)}: Anlagen, die ${resName(r)} erzeugen, produzieren hier ×${v}` }, h('span', { style: `color:${RES_BY_ID[r]?.color}` }, resGlyph(r, 14)), `${resName(r)} ×${v}`)))));
    }
    if (!st) { this.el.append(facts); this.buildLockedSite(n); return; }
    const capBar = progress(0);
    const capTxt = h('span', { class: 'small' });
    const capWarn = h('p', { class: 'small line' });
    this.bind(() => {
      const load = siteLoad(this.s, n.id), cap = siteCapacity(this.s, n.id);
      setProgress(capBar, load / Math.max(1, cap));
      capBar.classList.toggle('bad', load > cap);
      setText(capTxt, `Fläche: ${load} / ${cap} Anlagen`);
      // always present (no layout jump when the site crosses its capacity)
      capWarn.classList.toggle('bad', load > cap);
      capWarn.classList.toggle('muted', load <= cap);
      setText(capWarn, load > cap ? `Überbelegt: ${load - cap} Anlagen arbeiten nur mit halber Leistung. Erschließung ausbauen oder Anlagen verlagern.` : `Freie Fläche: ${cap - load} Anlagen.`);
    });
    this.el.append(facts, h('div', { class: 'pl-cap' }, capTxt, capBar), capWarn);

    // production summary
    const sum = h('div', { class: 'pl-sum' });
    this.bind(() => {
      const rates = this.game.rates;
      const E = effective(this.s);
      const out: Record<string, Big> = {}, inp: Record<string, Big> = {};
      for (const bid of Object.keys(this.s.world.sites[n.id]?.b ?? {})) {
        const g = groupInfo(this.s, n.id, bid, rates, E);
        if (!g) continue;
        for (const [r, v] of Object.entries(g.out)) out[r] = (out[r] ?? Big.ZERO).add(v);
        for (const [r, v] of Object.entries(g.inp)) inp[r] = (inp[r] ?? Big.ZERO).add(v);
      }
      // the rows come from what the site's facilities *can* produce/consume, not
      // from the current (possibly zero) rates: the layout never changes per tick
      const bids = Object.keys(this.s.world.sites[n.id]?.b ?? {}).filter((x) => BLD_BY_ID[x]);
      const outK = [...new Set(bids.flatMap((x) => Object.keys(BLD_BY_ID[x]!.prod)))];
      const inK = [...new Set(bids.flatMap((x) => Object.keys(BLD_BY_ID[x]!.cons)))];
      const key = outK.join() + '/' + inK.join();
      if (sum.dataset.k !== key) {
        sum.dataset.k = key;
        sum.replaceChildren(...[
          h('div', { class: 'tiny muted' }, 'Erzeugung am Standort'),
          h('div', { class: 'flows' }, ...outK.map((r) => h('span', { class: 'fl', 'data-r': `o${r}`, title: resName(r) }, h('span', { style: `color:${RES_BY_ID[r]?.color}` }, resGlyph(r, 13)), h('b'))), outK.length ? null : h('span', { class: 'muted small' }, '—')),
          inK.length ? h('div', { class: 'tiny muted' }, 'Verbrauch') : null,
          inK.length ? h('div', { class: 'flows' }, ...inK.map((r) => h('span', { class: 'fl neg', 'data-r': `i${r}`, title: resName(r) }, h('span', { style: `color:${RES_BY_ID[r]?.color}` }, resGlyph(r, 13)), h('b')))) : null].filter((x): x is HTMLDivElement => !!x));
      }
      for (const r of outK) { const e = sum.querySelector(`[data-r="o${r}"] b`); if (e) setText(e, `${fmt(out[r] ?? Big.ZERO)}/s`); }
      for (const r of inK) { const e = sum.querySelector(`[data-r="i${r}"] b`); if (e) setText(e, `\u2212${fmt(inp[r] ?? Big.ZERO)}/s`); }
    });
    this.el.append(sum);

    // facility groups
    this.el.append(h('div', { class: 'section-title' }, 'Anlagen am Standort'));
    const groups = Object.keys(st.b).map((b) => BLD_BY_ID[b]!).filter(Boolean).sort((a, b) => b.era - a.era || a.tier - b.tier);
    if (!groups.length) this.el.append(h('p', { class: 'muted small' }, 'Noch keine Anlagen. Baue hier unten die erste.'));
    const list = h('div', { class: 'glist' });
    for (const b of groups) list.append(this.groupRow(n.id, b));
    this.el.append(list);

    // build here
    const buildable = BUILDINGS.filter((b) => accepts(n.id, b) && isBuildingUnlocked(s, b) && b.era <= s.era).sort((a, b) => b.era - a.era || a.tier - b.tier);
    if (buildable.length) {
      this.el.append(h('div', { class: 'section-title' }, 'Hier bauen'));
      const bl = h('div', { class: 'blist' });
      for (const b of buildable) bl.append(this.buildRow(n.id, b));
      this.el.append(bl);
    }

    // specialisation
    this.el.append(h('div', { class: 'section-title' }, 'Spezialisierung'));
    const can = canSpecialize(s, n.id);
    const sug = suggestSpec(s, n.id);
    const specs = h('div', { class: 'spec-grid' });
    const opt = (id: string | null, name: string, desc: string) => {
      const on = (st.spec ?? null) === id;
      return h('button', { class: `spec${on ? ' on' : ''}${id && id === sug ? ' sug' : ''}`, disabled: !!id && !can.ok, onclick: () => { if (setSpec(this.s, n.id, id)) { this.changed(); this.invalidate(); } } },
        h('b', null, name), h('small', null, desc), id && id === sug && !on ? h('em', { class: 'tiny' }, 'empfohlen') : null);
    };
    specs.append(opt(null, 'Keine', 'Alle Anlagen ohne Zu- oder Abschlag.'), ...SPECS.map((x) => opt(x.id, x.name, x.desc)));
    if (!can.ok) this.el.append(h('p', { class: 'tiny muted' }, `Spezialisierung ab ${SPEC_MIN_LOAD} Anlagen am Standort.`));
    this.el.append(specs);

    // infrastructure
    this.el.append(h('div', { class: 'section-title' }, 'Infrastruktur'));
    for (const k of INFRA_IDS) {
      const def = INFRA[k];
      const lv = h('b', { class: 'num' });
      const cost = h('div', { class: 'costs-row' });
      const btn = h('button', { class: 'btn sm' }, 'Ausbauen');
      const why = h('div', { class: 'tiny muted line' }, '\u00a0');
      btn.addEventListener('click', () => { if (buildInfra(this.s, n.id, k)) { this.changed(); this.app.audio.play('buy'); } else this.app.audio.play('error'); });
      this.bind(() => {
        const cur = this.s.world.sites[n.id]?.infra[k] ?? 0;
        setText(lv, `${cur}/${def.max}`);
        const c = canInfra(this.s, n.id, k);
        btn.disabled = !c.ok;
        setText(why, c.ok ? '\u00a0' : c.why);
        patchCosts(cost, cur < def.max ? infraCost(this.s, n.id, k) : null, this.s.res, this.game.rates.net);
      });
      this.el.append(h('div', { class: 'card irow' }, h('div', null, h('div', { class: 'row' }, h('h3', null, def.name), lv), h('p', { class: 'small muted' }, def.desc), why), h('div', { class: 'bbuy' }, cost, btn)));
    }

    // governance
    this.el.append(this.govBlock(n));
  }

  private buildLockedSite(n: NodeDef): void {
    const s = this.s;
    const box = h('div', { class: 'card pl-open' });
    if (s.world.scan?.id === n.id) {
      const bar = progress(0);
      const t = h('span', { class: 'small' });
      this.bind(() => {
        const sc = this.s.world.scan;
        if (!sc || sc.id !== n.id) { this.invalidate(); return; }
        setProgress(bar, 1 - sc.left / sc.total);
        setText(t, `Erkundung läuft – noch ${Math.ceil(sc.left)} s`);
      });
      box.append(h('h3', null, 'Expedition unterwegs'), t, bar);
    } else if (!s.world.known[n.id]) {
      const c = canScan(s, n.id);
      const btn = h('button', { class: 'btn primary', disabled: !c.ok, onclick: () => { if (startScan(this.s, n.id)) { this.app.audio.play('launch'); this.invalidate(); } else this.app.audio.play('error'); } }, ico('target', 15), ' Erkunden');
      const cost = h('div', { class: 'costs-row' });
      const why = h('p', { class: 'tiny muted line' }, '\u00a0');
      this.bind(() => { const k = canScan(this.s, n.id); btn.disabled = !k.ok; setText(why, k.ok ? `Dauer: ${scanTime(n.id, this.s)} s` : k.why); patchCosts(cost, scanCost(n.id), this.s.res, this.game.rates.net); });
      box.append(h('h3', null, 'Unerforschtes Gebiet'), h('p', { class: 'small muted' }, 'Eine Expedition vermisst das Gebiet und seine Vorkommen. Danach kann es erschlossen werden.'), h('div', { class: 'bbuy' }, cost, btn), why);
    } else {
      const btn = h('button', { class: 'btn primary', onclick: () => { if (openSite(this.s, n.id)) { this.changed(); this.app.audio.play('buyBig'); this.app.go(n.id); } else this.app.audio.play('error'); } }, ico('expansion', 15), ' Erschließen');
      const cost = h('div', { class: 'costs-row' });
      const why = h('p', { class: 'tiny muted line' }, '\u00a0');
      this.bind(() => { const k = canOpen(this.s, n.id); btn.disabled = !k.ok; setText(why, k.ok ? '\u00a0' : k.why); patchCosts(cost, openCost(n.id), this.s.res, this.game.rates.net); });
      box.append(h('h3', null, 'Erkundet – bereit zur Erschließung'), h('p', { class: 'small muted' }, `Grundfläche ${n.cap} Anlagen. Neue Anlagen passender Bauweise werden automatisch dort errichtet, wo sie am meisten leisten – oder gezielt hier.`), h('div', { class: 'bbuy' }, cost, btn), why);
    }
    this.el.append(box);
  }

  private groupRow(site: string, b: BuildingDef): HTMLElement {
    const cnt = h('b', { class: 'num' });
    const out = h('span', { class: 'small muted' });
    const tags = h('span', { class: 'tags' });
    const row = h('button', { class: 'grow', onclick: () => this.app.openFacility(site, b.id) },
      h('span', { class: 'gi', style: `color:${RES_BY_ID[mainRes(b)]?.color}` }, resGlyph(mainRes(b), 18)),
      h('span', { class: 'gn' }, h('span', null, b.name), out), tags, cnt, ico('chevron', 14));
    this.bind(() => {
      const g = groupInfo(this.s, site, b.id, this.game.rates);
      if (!g) return;
      setText(cnt, `×${g.n}`);
      const o = rateLine(g.out)[0];
      setText(out, b.kind === 'storage' ? 'Lager' : b.kind === 'booster' ? `Verstärker · ${KIND[b.kind]}` : o ? `${resName(o[0])} ${fmt(o[1])}/s` : g.off ? 'abgeschaltet' : '—');
      const t: string[] = [];
      if (g.lv) t.push(`Stufe ${g.lv}`);
      if (g.off) t.push('aus'); else if (g.mode === 1) t.push('Volllast'); else if (g.mode === -1) t.push('Spar');
      if (g.eff < 0.995 && !g.off) t.push(`${Math.round(g.eff * 100)} %`);
      setText(tags, t.join(' · '));
      row.classList.toggle('off', g.off);
      row.classList.toggle('short', g.eff < 0.995 && !g.off);
    });
    return row;
  }

  private buildRow(site: string, b: BuildingDef): HTMLElement {
    const cost = h('div', { class: 'row wrap', style: 'gap:4px;justify-content:flex-end' });
    const btn = h('button', { class: 'btn sm primary' }, 'Bauen');
    const have = h('span', { class: 'tiny muted' });
    const amount = () => (prefs.buyAmount === 'max' ? 'max' : prefs.buyAmount) as number | 'max';
    btn.addEventListener('click', () => {
      const k = buyBuilding(this.s, b.id, amount(), 0, site);
      if (k > 0) { this.changed(); this.app.audio.play(k >= 10 ? 'buyBig' : 'buy'); this.app.world?.pulse(); } else this.app.audio.play('error');
    });
    const dep = depositMul(site, b);
    this.bind(() => {
      const st = this.s;
      const amt = amount();
      const mx = maxBuyable(st, b.id);
      const n = amt === 'max' ? Math.max(1, mx) : amt;
      const c = buildingCost(st, b.id, n);
      btn.disabled = amt === 'max' ? mx <= 0 : !canAfford(st, c);
      setText(btn, amt === 'max' ? `Bauen ×${mx}` : `Bauen ×${n}`);
      patchCosts(cost, c, st.res, this.game.rates.net);
      setText(have, `hier ${st.world.sites[site]?.b[b.id] ?? 0} · gesamt ${st.buildings[b.id] ?? 0}`);
    });
    return h('div', { class: 'card brow' },
      h('div', null, h('div', { class: 'row', style: 'gap:6px' }, h('span', { style: `color:${RES_BY_ID[mainRes(b)]?.color}` }, resGlyph(mainRes(b), 15)), h('h3', null, b.name), dep > 1 ? h('span', { class: 'pill good', title: 'Vorkommen am Standort' }, `×${dep.toFixed(2)}`) : null), have),
      h('div', { class: 'bbuy' }, cost, btn));
  }

  // ------------------------------------------------------------------ aggregate map

  private buildMap(n: NodeDef): void {
    const s = this.s;
    const kids = children(n.id).filter((c) => visible(s, c.id) || nodeOpenSites(s, c.id) > 0);
    const open = nodeOpenSites(s, n.id);
    const total = SITES.filter((x) => isUnder(x.id, n.id) && visible(s, x.id)).length;
    const facts = h('div', { class: 'pl-facts' },
      h('div', null, h('small', null, 'Erschlossen'), h('b', null, `${open} / ${total} Standorte`)),
      h('div', null, h('small', null, 'Anlagen'), h('b', { class: 'num' }, String(nodeUnits(s, n.id)))));
    const bl = nodeBuildings(s, n.id);
    const top = Object.entries(bl).sort((a, b) => b[1] - a[1]).slice(0, 6);
    if (top.length) facts.append(h('div', { style: 'grid-column:1/-1' }, h('small', null, 'Größte Komplexe'), h('div', { class: 'row wrap', style: 'gap:6px' }, ...top.map(([bid, k]) => h('span', { class: 'pill' }, h('span', { style: `color:${RES_BY_ID[mainRes(BLD_BY_ID[bid]!)]?.color}` }, resGlyph(mainRes(BLD_BY_ID[bid]!), 12)), ` ${BLD_BY_ID[bid]!.name} ×${k}`)))));
    this.el.append(facts);
    this.el.append(h('div', { class: 'section-title' }, `${kids.length > 0 ? LEVEL_NAMES[kids[0]!.level] : 'Gebiete'} – Übersicht`));
    for (const c of kids) this.el.append(this.childRow(c));
    const hidden = children(n.id).length - kids.length;
    if (hidden > 0) this.el.append(h('p', { class: 'tiny muted' }, `${hidden} weitere${hidden === 1 ? 's Gebiet liegt' : ' Gebiete liegen'} noch jenseits des Bekannten.`));
    this.el.append(this.govBlock(n));
  }

  private childRow(c: NodeDef): HTMLElement {
    const s = this.s;
    const st = h('span', { class: 'small muted' });
    const act = h('div', { class: 'row', style: 'gap:6px' });
    this.bind(() => setText(st, placeStatus(this.s, c.id)));
    const openAny = c.level === 'site' ? isOpen(s, c.id) : nodeOpenSites(s, c.id) > 0;
    if (openAny || c.level !== 'site') act.append(h('button', { class: 'btn sm', onclick: () => this.app.go(c.id) }, ico('eye', 14), ' Betreten'));
    if (c.level === 'site' && !isOpen(s, c.id)) act.append(h('button', { class: 'btn sm primary', onclick: () => { this.node = c.id; this.invalidate(); this.refresh(); } }, s.world.known[c.id] ? 'Erschließen …' : 'Erkunden …'));
    return h('div', { class: `card crow${openAny ? '' : ' dim'}`, style: `--c:${c.color}` },
      h('div', null, h('div', { class: 'row', style: 'gap:6px' }, h('i', { class: 'swatch' }), h('h3', null, c.name), h('span', { class: 'pill lvl' }, LEVEL_NAMES[c.level])), st),
      act);
  }

  // ------------------------------------------------------------------ governance

  private govBlock(n: NodeDef): HTMLElement {
    const s = this.s;
    const g = GOVERNANCE[n.level];
    const box = h('div', { class: 'card gov' });
    const by = n.level === 'site' ? governedBy(s, n.id) : null;
    const can = canGovern(s, n.id);
    const on = !!s.world.gov[n.id];
    box.append(h('div', { class: 'row' }, ico('automation', 16), h('h3', null, g.name), h('span', { class: 'spacer' }),
      can.ok ? toggle(on, (v) => { setGov(this.s, n.id, v); this.app.audio.play('toggle'); this.invalidate(); }, g.name) : h('span', { class: 'pill' }, ico('lock', 12), ` Zeitalter ${g.era}`)));
    box.append(h('p', { class: 'small muted' }, g.desc));
    if (!can.ok) box.append(h('p', { class: 'tiny muted' }, can.why));
    if (by && by !== n.id) box.append(h('p', { class: 'small good' }, by === 'legacy' ? 'Wird als älteres Gebiet automatisch von der Komplexsteuerung betreut.' : `Wird verwaltet von: ${NODE_BY_ID[by]?.name ?? by}`));
    return box;
  }

  private changed(): void {
    markDirty(this.s);
    this.game.refreshRates();
  }
}

// =====================================================================================
// Facility panel
// =====================================================================================

export class FacilityPanel extends Panel {
  id = 'facility';
  title = 'Anlage';
  icon = 'build';
  site = '';
  bid = '';

  override visible(): boolean { return false; }

  override structure(): string {
    const s = this.s;
    const st = s.world.sites[this.site];
    return [this.site, this.bid, !!st, (st?.b[this.bid] ?? 0) > 0, st?.lv[this.bid] ?? 0, Object.keys(s.techs).length, Object.keys(s.world.sites).length, hasFeature(s, 'autobuyer')].join('|');
  }

  build(): void {
    const s = this.s;
    const b = BLD_BY_ID[this.bid];
    const n = NODE_BY_ID[this.site];
    if (!b || !n) return;
    this.title = b.name;
    const site = this.site;
    const st = s.world.sites[site];
    const isProd = b.kind === 'producer' || b.kind === 'converter';
    this.el.append(h('div', { class: 'pl-head', style: `--c:${RES_BY_ID[mainRes(b)]?.color}` },
      h('div', { class: 'pl-path tiny muted' }, h('button', { class: 'link', onclick: () => this.app.openPlace(site) }, n.name), ' › ', b.name),
      h('div', { class: 'row wrap' }, h('span', { class: 'pill' }, KIND[b.kind]), h('span', { class: 'pill' }, BRANCH_NAMES[b.branch]), h('span', { class: 'pill' }, ERAS[b.era - 1]!.name), h('span', { class: 'spacer' }),
        this.app.place === site ? h('button', { class: 'btn sm', onclick: () => this.app.world?.focusOn(b.id) }, ico('focus', 14), ' Zeigen') : h('button', { class: 'btn sm', onclick: () => { this.app.go(site); setTimeout(() => this.app.world?.focusOn(b.id), 900); } }, ico('eye', 14), ' Zum Standort')),
      h('p', { class: 'small' }, b.desc)));
    if (!st) { this.el.append(h('p', { class: 'warn' }, 'Dieser Standort ist nicht erschlossen.')); return; }

    // live numbers
    const here = h('b', { class: 'num' }), tot = h('b', { class: 'num' }), share = h('b', { class: 'num' }), effEl = h('b', { class: 'num' });
    this.el.append(h('div', { class: 'pl-facts' },
      h('div', null, h('small', null, 'Hier'), here),
      h('div', null, h('small', null, 'Gesamt'), tot),
      h('div', null, h('small', null, 'Anteil'), share),
      h('div', null, h('small', null, 'Auslastung'), effEl)));
    const io = h('div', { class: 'pl-sum' });
    const effMsg = h('p', { class: 'small', style: 'display:none' });
    this.el.append(io, effMsg);
    this.bind(() => {
      const ss = this.s;
      const g = groupInfo(ss, site, b.id, this.game.rates);
      setText(here, String(ss.world.sites[site]?.b[b.id] ?? 0));
      setText(tot, String(ss.buildings[b.id] ?? 0));
      setText(share, g ? `${Math.round(g.share * 100)} %` : '—');
      const eff = this.game.rates.eff[b.id];
      setText(effEl, g?.off ? 'aus' : eff === undefined ? '—' : `${Math.round(eff * 100)} %`);
      effEl.classList.toggle('bad', !!eff && eff < 0.995);
      const key = g ? Object.keys(g.out).join() + '/' + Object.keys(g.inp).join() + (g.off ? 'x' : '') : '';
      if (io.dataset.k !== key) {
        io.dataset.k = key;
        io.replaceChildren();
        if (g && isProd) {
          io.append(h('div', { class: 'tiny muted' }, 'Erzeugung dieser Anlagen'), h('div', { class: 'flows' }, ...Object.keys(b.prod).map((r) => h('span', { class: 'fl', 'data-r': `o${r}` }, h('span', { style: `color:${RES_BY_ID[r]?.color}` }, resGlyph(r, 13)), ` ${resName(r)} `, h('b')))));
          if (Object.keys(b.cons).length) io.append(h('div', { class: 'tiny muted' }, 'Verbrauch'), h('div', { class: 'flows' }, ...Object.keys(b.cons).map((r) => h('span', { class: 'fl neg', 'data-r': `i${r}` }, h('span', { style: `color:${RES_BY_ID[r]?.color}` }, resGlyph(r, 13)), ` ${resName(r)} `, h('b')))));
        } else if (b.kind === 'storage') {
          io.append(h('p', { class: 'small' }, `Lagerkapazität: ${Object.entries(b.storage).map(([r, v]) => `+${fmt(v)} ${resName(r)} je Einheit`).join(', ')} · Logistikstufe des Standorts: +${(ss.world.sites[site]!.infra.logi * 10).toFixed(0)} %`));
        } else if (b.boost) {
          io.append(h('p', { class: 'small' }, `Verstärkt ${b.boost.target}: +${(b.boost.perUnit * 100).toFixed(1)} % je Einheit (zivilisationsweit).`));
        }
      }
      if (g) {
        for (const r of Object.keys(b.prod)) { const e = io.querySelector(`[data-r="o${r}"] b`); if (e) setText(e, `${fmt(g.out[r] ?? Big.ZERO)}/s`); }
        for (const r of Object.keys(b.cons)) { const e = io.querySelector(`[data-r="i${r}"] b`); if (e) setText(e, `−${fmt(g.inp[r] ?? Big.ZERO)}/s`); }
      }
      if (eff !== undefined && eff < 0.995 && !g?.off) {
        const short = Object.keys(b.cons).filter((r) => this.game.rates.bottlenecks.includes(r));
        effMsg.className = 'small bad effmsg';
        setText(effMsg, `Engpass bei ${short.map(resName).join(', ') || 'Eingangsstoffen'}: Die Anlagen laufen nur zu ${Math.round(eff * 100)} %. Mehr Zulieferer bauen, Sparbetrieb wählen oder Priorität erhöhen.`);
      } else { effMsg.className = 'small muted effmsg'; setText(effMsg, g?.off ? 'Abgeschaltet: keine Produktion, kein Verbrauch.' : 'Läuft mit voller Auslastung – alle Eingangsstoffe sind ausreichend vorhanden.'); }
    });

    // multiplier breakdown
    if (isProd) {
      const tbl = h('div', { class: 'mul-tbl' });
      this.bind(() => {
        const g = groupInfo(this.s, site, b.id, this.game.rates);
        if (!g) return;
        const m = g.mul;
        const rows: [string, number, string][] = [
          ['Vorkommen', m.deposit, n.deposits ? 'Rohstofflage des Standorts' : 'keine Vorkommen'],
          ['Spezialisierung', m.spec, st.spec ? SPEC_BY_ID[st.spec]!.name : 'keine'],
          ['Modernisierung', m.modern, `Stufe ${g.lv}/${g.lvMax}`],
          ['Logistik', m.logi, `Stufe ${this.s.world.sites[site]!.infra.logi}`],
          ['Betriebsmodus', m.mode, g.mode === 1 ? 'Volllast' : g.mode === -1 ? 'Sparbetrieb' : 'Normal'],
          ['Flächenauslastung', m.overflow, m.overflow < 1 ? 'Standort überbelegt' : 'ausreichend Fläche'],
        ];
        const key = rows.map((r) => r[1].toFixed(3) + r[2]).join();
        if (tbl.dataset.k === key) return;
        tbl.dataset.k = key;
        tbl.replaceChildren(
          h('div', { class: 'tiny muted', style: 'grid-column:1/-1' }, 'Leistung je Anlage an diesem Standort'),
          ...rows.flatMap(([k, v, d]) => [h('span', null, k), h('span', { class: 'tiny muted' }, d), h('b', { class: `num ${v > 1.0001 ? 'good' : v < 0.9999 ? 'bad' : 'muted'}` }, v === 1 ? '±0 %' : pct(v))]),
          h('span', { class: 'tot' }, 'Produktion'), h('span'), h('b', { class: 'num tot' }, `×${m.p.toFixed(2)}`),
          h('span', null, 'Verbrauch'), h('span', { class: 'tiny muted' }, 'Modernisierung, Versorgungsnetz, Modus'), h('b', { class: 'num' }, `×${m.c.toFixed(2)}`));
      });
      this.el.append(tbl);
    }

    // controls
    this.el.append(h('div', { class: 'section-title' }, 'Steuerung'));
    const ctl = h('div', { class: 'card ctl' });
    // build here
    const bcost = h('div', { class: 'row wrap', style: 'gap:4px' });
    const bbtn = h('button', { class: 'btn primary sm' }, 'Hier bauen');
    const ovw = h('span', { class: 'tiny warn' });
    const amount = () => (prefs.buyAmount === 'max' ? 'max' : prefs.buyAmount) as number | 'max';
    bbtn.addEventListener('click', () => {
      const k = buyBuilding(this.s, b.id, amount(), 0, site);
      if (k > 0) { markDirty(this.s); this.game.refreshRates(); this.app.audio.play(k >= 10 ? 'buyBig' : 'buy'); this.app.world?.pulse(); } else this.app.audio.play('error');
    });
    const unlocked = isBuildingUnlocked(s, b) && accepts(site, b);
    this.bind(() => {
      const ss = this.s;
      const amt = amount();
      const mx = maxBuyable(ss, b.id);
      const k = amt === 'max' ? Math.max(1, mx) : amt;
      const c = buildingCost(ss, b.id, k);
      bbtn.disabled = !unlocked || (amt === 'max' ? mx <= 0 : !canAfford(ss, c));
      setText(bbtn, `Hier bauen ×${amt === 'max' ? mx : k}`);
      patchCosts(bcost, c, ss.res, this.game.rates.net);
      const free = siteCapacity(ss, site) - siteLoad(ss, site);
      setText(ovw, free < k ? (free <= 0 ? 'Standort voll: zusätzliche Anlagen arbeiten mit halber Leistung.' : `Nur noch Platz für ${free}.`) : '');
    });
    ctl.append(h('div', { class: 'crow2' }, h('span', null, 'Erweitern'), h('div', { class: 'bbuy' }, bcost, bbtn)), ovw);

    if (isProd) {
      // modernise
      const mcost = h('div', { class: 'row wrap', style: 'gap:4px' });
      const mbtn = h('button', { class: 'btn sm' }, 'Modernisieren');
      const mwhy = h('span', { class: 'tiny muted' });
      mbtn.addEventListener('click', () => { if (modernize(this.s, site, b.id)) { markDirty(this.s); this.game.refreshRates(); this.app.audio.play('research'); this.invalidate(); } else this.app.audio.play('error'); });
      this.bind(() => {
        const ss = this.s;
        const c = canModernize(ss, site, b.id);
        const lv = ss.world.sites[site]?.lv[b.id] ?? 0;
        mbtn.disabled = !c.ok;
        setText(mbtn, `Modernisieren → Stufe ${Math.min(MODERN_MAX, lv + 1)}`);
        setText(mwhy, c.ok ? `+4 % Produktion, +2 % Verbrauch je Stufe (${lv}/${lvMax(ss, b)} freigeschaltet)` : c.why);
        patchCosts(mcost, lv < MODERN_MAX && (ss.world.sites[site]?.b[b.id] ?? 0) > 0 ? modernizeCost(ss, site, b.id) : null, ss.res, this.game.rates.net);
      });
      ctl.append(h('div', { class: 'crow2' }, h('span', null, 'Modernisierung'), h('div', { class: 'bbuy' }, mcost, mbtn)), mwhy);

      // mode
      const g0 = st.mode[b.id] ?? 0;
      const modeSeg = h('div', { class: 'seg' });
      for (const [v, l, d] of [[-1, 'Spar', '×0,7 Leistung · ×0,45 Verbrauch'], [0, 'Normal', ''], [1, 'Volllast', '×1,5 Leistung · ×2 Verbrauch']] as [0 | 1 | -1, string, string][]) {
        modeSeg.append(h('button', { class: g0 === v ? 'on' : '', title: d, onclick: (e: Event) => {
          setMode(this.s, site, b.id, v); markDirty(this.s); this.game.refreshRates(); this.app.audio.play('toggle');
          modeSeg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === e.currentTarget));
        } }, l));
      }
      ctl.append(h('div', { class: 'crow2' }, h('span', null, 'Betriebsmodus'), modeSeg), h('span', { class: 'tiny muted' }, 'Spar senkt den Verbrauch stärker als die Leistung (gegen Engpässe), Volllast holt mehr heraus, kostet aber überproportional.'));

      // on/off
      ctl.append(h('div', { class: 'crow2' }, h('span', null, 'In Betrieb'), toggle(!st.off[b.id], (v) => { setOff(this.s, site, b.id, !v); markDirty(this.s); this.game.refreshRates(); this.app.audio.play('toggle'); }, 'Anlagengruppe ein/aus')));

      // priority (global per type: bottleneck allocation)
      if (Object.keys(b.cons).length) {
        const p0 = s.world.prio[b.id] ?? 0;
        const ps = h('div', { class: 'seg' });
        for (const [v, l] of [[-1, 'Niedrig'], [0, 'Normal'], [1, 'Hoch']] as [0 | 1 | -1, string][]) {
          ps.append(h('button', { class: p0 === v ? 'on' : '', onclick: (e: Event) => {
            setPrio(this.s, b.id, v); markDirty(this.s); this.game.refreshRates(); this.app.audio.play('toggle');
            ps.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === e.currentTarget));
          } }, l));
        }
        ctl.append(h('div', { class: 'crow2' }, h('span', null, 'Versorgungspriorität'), ps), h('span', { class: 'tiny muted' }, 'Bei knappen Eingangsstoffen werden Anlagen mit hoher Priorität zuerst versorgt (gilt für alle Standorte dieses Typs).'));
      }
    }
    if (hasFeature(s, 'autobuyer') && isBuildingUnlocked(s, b)) {
      ctl.append(h('div', { class: 'crow2' }, h('span', null, 'Automatisch erweitern'), toggle(!!s.auto.autobuy[b.id], (v) => { this.s.auto.autobuy[b.id] = v; this.app.audio.play('toggle'); }, 'Autokäufer')));
    }
    this.el.append(ctl);

    // relocate
    const targets = Object.keys(s.world.sites).filter((id) => id !== site && accepts(id, b));
    if (targets.length && (st.b[b.id] ?? 0) > 0) {
      this.el.append(h('div', { class: 'section-title' }, 'Verlagern'));
      const sel = h('select', { class: 'inp' }, ...targets.map((id) => h('option', { value: id }, `${NODE_BY_ID[id]!.name} (${siteLoad(s, id)}/${siteCapacity(s, id)}${depositMul(id, b) > 1 ? ` · Vorkommen ×${depositMul(id, b).toFixed(2)}` : ''})`)));
      const qty = h('select', { class: 'inp' }, ...[['0.25', '25 %'], ['0.5', '50 %'], ['1', 'alle']].map(([v, l]) => h('option', { value: v }, l)));
      const mv = h('button', { class: 'btn sm', onclick: () => {
        const have = this.s.world.sites[site]?.b[b.id] ?? 0;
        const k = moveUnits(this.s, b.id, site, sel.value, Math.max(1, Math.round(have * Number(qty.value))));
        if (k) { markDirty(this.s); this.game.refreshRates(); this.app.audio.play('launch'); this.game.toast(`${k}× ${b.name} nach ${NODE_BY_ID[sel.value]!.name} verlagert`, 'info'); this.invalidate(); }
      } }, 'Verlagern');
      this.el.append(h('div', { class: 'card ctl' }, h('div', { class: 'row wrap', style: 'gap:6px' }, sel, qty, mv), h('span', { class: 'tiny muted' }, 'Verlagerung ist kostenlos; Modernisierungsstufen bleiben am alten Standort.')));
    }

    // building-specific research
    const rel = TECHS.filter((t) => !s.techs[t.id] && relevant(t, b)).map((t) => ({ t, st: techStatus(s, t) })).filter((x) => x.st === 'available' || x.st === 'locked').sort((a, c) => (a.st === 'available' ? 0 : 1) - (c.st === 'available' ? 0 : 1) || a.t.era - c.t.era).slice(0, 5);
    const bt = branchTechs(s, b.branch);
    this.el.append(h('div', { class: 'section-title' }, 'Forschung für diese Anlage'));
    if (isProd) {
      const lm = lvMax(s, b);
      this.el.append(h('p', { class: 'small muted' }, lm >= MODERN_MAX ? `Alle ${MODERN_MAX} Modernisierungsstufen freigeschaltet.` : `${bt} Forschungen im Zweig ${BRANCH_NAMES[b.branch]} – Stufe ${lm + 1} nach ${4 - (bt % 4)} weiteren.`));
    }
    if (!rel.length) this.el.append(h('p', { class: 'small muted' }, 'Keine offenen Forschungen mit direktem Bezug.'));
    for (const { t, st: ts } of rel) {
      const btn = h('button', { class: 'btn sm', disabled: ts !== 'available' }, ts === 'available' ? 'Erforschen' : 'gesperrt');
      const cost = h('div', { class: 'costs-row' });
      btn.addEventListener('click', () => { if (research(this.s, t.id)) { this.app.audio.play('research'); this.game.refreshRates(); this.invalidate(); } else this.app.audio.play('error'); });
      this.bind(() => { if (ts === 'available') { btn.disabled = !canResearch(this.s, t.id); patchCosts(cost, techCost(this.s, t), this.s.res, this.game.rates.net); } });
      this.el.append(h('div', { class: 'card brow' }, h('div', null, h('h3', null, t.name), h('p', { class: 'tiny muted' }, t.desc)), h('div', { class: 'bbuy' }, cost, btn)));
    }
  }
}

function relevant(t: TechDef, b: BuildingDef): boolean {
  for (const e of t.effects) {
    if (!('target' in e)) continue;
    const tg = e.target;
    if (tg === `b:${b.id}` || tg === `branch:${b.branch}`) return true;
    if (tg.startsWith('res:') && b.prod[tg.slice(4)] !== undefined && b.kind !== 'storage') return true;
  }
  return t.branch === b.branch && t.era === b.era;
}
