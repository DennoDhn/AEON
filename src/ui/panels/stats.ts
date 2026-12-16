import { Big } from '../../core/bignum';
import { ERAS } from '../../content/eras';
import { LAYERS } from '../../content/prestige';
import { PRODUCIBLE } from '../../content/resources';
import { TECHS } from '../../content/techs';
import { totalBuildings } from '../../engine/economy';
import { getMods } from '../../engine/modifiers';
import { fmt, fmtRate, fmtTime, h, resName, seg, setText } from '../dom';
import { resGlyph } from '../icons';
import { Panel } from '../panel';

type Tab = 'overview' | 'resources' | 'multipliers' | 'eras';

export class StatsPanel extends Panel {
  id = 'stats';
  title = 'Statistik';
  icon = 'stats';
  override wide = true;
  private tab: Tab = 'overview';

  override structure(): string { return `${this.tab}|${this.s.era}|${this.tab === 'multipliers' ? getMods(this.s).sources.length : ''}`; }

  build(): void {
    this.el.append(seg<Tab>([['overview', 'Übersicht'], ['resources', 'Ressourcen'], ['multipliers', 'Multiplikatoren'], ['eras', 'Zeitalter']], this.tab, (v) => { this.tab = v; this.invalidate(); }));
    if (this.tab === 'overview') this.overview();
    else if (this.tab === 'resources') this.resources();
    else if (this.tab === 'multipliers') this.multipliers();
    else this.eras();
  }

  private kv(rows: [string, () => string][]): HTMLElement {
    const box = h('div', { class: 'kv' });
    for (const [k, f] of rows) {
      const v = h('b');
      box.append(h('span', null, k), v);
      this.bind(() => setText(v, f()));
    }
    return box;
  }

  private overview(): void {
    const s = () => this.s;
    this.el.append(h('div', { class: 'card' }, this.kv([
      ['Gesamte Spielzeit', () => fmtTime(s().time.played)],
      ['Aktueller Durchlauf', () => fmtTime(s().time.run)],
      ['Zeitalter (höchstes)', () => `${s().era} (${s().stats.maxEra})`],
      ['Gebäude', () => String(totalBuildings(s()))],
      ['Gekaufte Gebäude (gesamt)', () => String(s().stats.bought)],
      ['Technologien (Durchlauf)', () => `${Object.keys(s().techs).length} / ${TECHS.length}`],
      ['Erforscht (gesamt)', () => String(s().stats.researched)],
      ['Impulse', () => String(s().stats.clicks)],
      ['Ereignisse', () => `${s().stats.eventsSeen} gesehen, ${s().events.decided} entschieden`],
      ['Megaprojekt-Stufen', () => String(s().stats.projectStages)],
      ['Expeditionen', () => `${s().exp.done} (Kolonien: ${s().exp.colonized.length})`],
      ['Artefakte', () => String(s().artifacts.length)],
      ['Errungenschaften', () => String(Object.keys(s().achievements).length)],
      ['Wertproduktion', () => `${fmt(this.game.rates.valueRate)}/s`],
      ['Weltensamen', () => String(s().seed)],
    ])));
    const rows: [string, () => string][] = [];
    for (const l of LAYERS) {
      rows.push([`${l.name}`, () => {
        const p = s().prestige[l.id];
        return p.count ? `${p.count}× · gesamt ${fmt(p.total)} · bester ${fmt(p.best)} · schnellster ${fmtTime(s().stats.bestRun[l.id])}` : '—';
      }]);
    }
    this.el.append(h('div', { class: 'section-title' }, 'Prestige'), h('div', { class: 'card' }, this.kv(rows)));
  }

  private resources(): void {
    const s = this.s;
    const tbl = h('table', { class: 'tbl' }, h('tr', null, h('th', null, 'Ressource'), h('th', null, 'Bestand'), h('th', null, 'Netto'), h('th', null, 'Produktion'), h('th', null, 'Verbrauch'), h('th', null, 'Durchlauf'), h('th', null, 'Gesamt')));
    for (const r of PRODUCIBLE) {
      if (r.era > s.era) continue;
      const cells = [h('td'), h('td'), h('td'), h('td'), h('td'), h('td')];
      tbl.append(h('tr', null, h('td', { class: 'rn' }, h('span', { style: `color:${r.color}` }, resGlyph(r.id, 13)), resName(r.id)), ...cells));
      this.bind(() => {
        const st = this.s, R = this.game.rates;
        setText(cells[0]!, fmt(st.res[r.id] ?? Big.ZERO));
        setText(cells[1]!, fmtRate(R.net[r.id] ?? Big.ZERO));
        cells[1]!.className = (R.net[r.id] ?? Big.ZERO).isNeg() ? 'bad' : '';
        setText(cells[2]!, fmt(R.prod[r.id] ?? Big.ZERO));
        setText(cells[3]!, fmt(R.cons[r.id] ?? Big.ZERO));
        setText(cells[4]!, fmt(st.runTotal[r.id] ?? Big.ZERO));
        setText(cells[5]!, fmt(st.allTotal[r.id] ?? Big.ZERO));
      });
    }
    this.el.append(h('div', { class: 'scroll-x' }, tbl));
  }

  private multipliers(): void {
    const m = getMods(this.s);
    const R = this.game.rates;
    const src = [...m.sources].sort((a, b) => b.log - a.log);
    this.el.append(h('p', { class: 'small muted' }, `Globaler Multiplikator (alle Quellen): ×${fmt(Big.pow10(R.globalLog))}. Die größten Einzelquellen:`));
    const tbl = h('table', { class: 'tbl' }, h('tr', null, h('th', null, 'Quelle'), h('th', null, 'Faktor')));
    for (const x of src.slice(0, 60)) tbl.append(h('tr', null, h('td', null, x.label), h('td', { class: x.log < 0 ? 'bad' : 'good' }, `×${fmt(Big.pow10(x.log))}`)));
    this.el.append(tbl);
    const eb = R.eraBoost.map((v, i) => v ? `Z${i + 1}: ×${fmt(Big.pow10(v))}` : '').filter(Boolean);
    if (eb.length) this.el.append(h('p', { class: 'small' }, `Verstärker je Zeitalter: ${eb.join(' · ')}`));
    const extras = [`Forschungskosten ×${fmt(Big.pow10(m.researchLog))}`, `Impulse ×${fmt(Big.pow10(m.clickLog))}`, `Expeditionstempo ×${m.expSpeed.toFixed(2)}`, `Fähigkeiten ×${m.ability.toFixed(2)}`, `Ereignisglück ×${m.eventLuck.toFixed(2)}`, `Regel-Slots ${m.ruleSlots}`];
    this.el.append(h('p', { class: 'small muted' }, extras.join(' · ')));
  }

  private eras(): void {
    const s = this.s;
    const tbl = h('table', { class: 'tbl' }, h('tr', null, h('th', null, 'Zeitalter'), h('th', null, 'Erstmals erreicht'), h('th', null, 'Dauer bis dahin')));
    let prev = 0;
    for (const e of ERAS) {
      const t = s.stats.eraTimes[e.id];
      tbl.append(h('tr', null, h('td', null, `${e.id}. ${e.name}`), h('td', null, t === undefined ? '—' : fmtTime(t)), h('td', null, t === undefined ? '—' : fmtTime(t - prev))));
      if (t !== undefined) prev = t;
    }
    this.el.append(tbl);
  }
}
