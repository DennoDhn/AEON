/**
 * Production chains: per era, every resource with its producers and
 * consumers, live rates and the state of the chain. Bottlenecks (consumers
 * throttled for lack of input) come first, with the concrete fix: build the
 * producer that relieves it.
 */
import { Big } from '../../core/bignum';
import { BUILDINGS, type BuildingDef } from '../../content/buildings';
import { ERAS } from '../../content/eras';
import { PRODUCIBLE, RES_BY_ID } from '../../content/resources';
import { buildingCost, buyBuilding, canAfford, isBuildingUnlocked } from '../../engine/economy';
import { markDirty } from '../../engine/modifiers';
import { fmt, fmtCount, h, setText } from '../dom';
import { resGlyph } from '../icons';
import { Panel } from '../panel';

type State = 'short' | 'neg' | 'flat' | 'ok' | 'cap';
const STATE_TEXT: Record<State, string> = { short: 'Engpass', neg: 'Defizit', flat: 'stagniert', ok: 'Überschuss', cap: 'Lager voll' };

export class ChainsPanel extends Panel {
  id = 'chains';
  title = 'Produktionsketten';
  icon = 'chart';
  override wide = true;
  private era = 0;

  override visible(): boolean { return this.s.era >= 2 || Object.keys(this.s.buildings).length >= 3; }

  override badge(): boolean { return false; }

  override structure(): string {
    const s = this.s;
    const r = this.game.rates;
    return [this.era || s.era, s.era, r.bottlenecks.join(','), Object.keys(s.buildings).filter((k) => (s.buildings[k] ?? 0) > 0).join(',')].join('|');
  }

  private stateOf(res: string): State {
    const r = this.game.rates;
    if (r.bottlenecks.includes(res)) return 'short';
    const net = r.net[res] ?? Big.ZERO;
    const cap = r.caps[res];
    if (cap && (this.s.res[res] ?? Big.ZERO).gte(cap.mul(0.999))) return 'cap';
    if (net.lt(0)) return 'neg';
    if (!net.gt(0)) return 'flat';
    return 'ok';
  }

  /** the cheapest unlocked building that produces res */
  private relief(res: string): BuildingDef | null {
    const s = this.s;
    const list = BUILDINGS.filter((b) => b.prod[res] && b.era <= s.era && isBuildingUnlocked(s, b));
    if (!list.length) return null;
    return list.sort((a, b) => b.tier - a.tier)[0]!;
  }

  build(): void {
    const s = this.s;
    const era = Math.min(s.era, this.era || s.era);
    const eras: [number, string][] = [];
    for (let e = Math.max(1, s.era - 3); e <= s.era; e++) eras.push([e, `${e} · ${ERAS[e - 1]!.name}`]);
    this.el.append(h('p', { class: 'small muted' }, 'Woher kommt jede Ressource, wer verbraucht sie – und wo stockt die Kette? Engpässe stehen oben, mit der Anlage, die sie behebt.'));
    const seg = h('div', { class: 'seg ch-era' }, ...eras.map(([e, label]) => h('button', { class: e === era ? 'on' : '', onclick: () => { this.era = e; this.invalidate(); } }, label)));
    this.el.append(seg);
    const res = PRODUCIBLE.filter((r) => r.era === era);
    const order: State[] = ['short', 'neg', 'cap', 'flat', 'ok'];
    res.sort((a, b) => order.indexOf(this.stateOf(a.id)) - order.indexOf(this.stateOf(b.id)));
    for (const r of res) this.el.append(this.row(r.id));
    // also bottlenecks of other eras (they throttle this era's chain too)
    const other = this.game.rates.bottlenecks.filter((x) => (RES_BY_ID[x]?.era ?? 0) !== era);
    if (other.length) this.el.append(h('p', { class: 'small warn' }, `Weitere Engpässe: ${other.map((x) => RES_BY_ID[x]?.name ?? x).join(', ')}`));
  }

  private row(res: string): HTMLElement {
    const s = this.s;
    const def = RES_BY_ID[res]!;
    const prods = BUILDINGS.filter((b) => b.prod[res] && (s.buildings[b.id] ?? 0) > 0);
    const cons = BUILDINGS.filter((b) => b.cons[res] && (s.buildings[b.id] ?? 0) > 0);
    const st = this.stateOf(res);
    const net = h('b', { class: 'num' });
    const stEl = h('span', { class: `ch-st ${st}` }, STATE_TEXT[st]);
    const side = (list: BuildingDef[], out: boolean) => h('div', { class: `ch-side ${out ? 'p' : 'c'}` },
      ...(list.length ? list.map((b) => {
        const v = h('span', { class: 'num tiny' });
        const eff = h('span', { class: 'tiny ch-eff' });
        this.bind(() => {
          const x = out ? this.game.rates.bOut[b.id]?.[res] : this.game.rates.bCons[b.id]?.[res];
          setText(v, x ? `${out ? '+' : '−'}${fmt(x)}/s` : '–');
          const e = this.game.rates.eff[b.id] ?? 1;
          setText(eff, e < 0.95 ? `${Math.round(e * 100)} %` : '');
        });
        return h('div', { class: 'ch-b' }, h('span', null, `${b.name} `, h('span', { class: 'muted tiny' }, `×${fmtCount(s.buildings[b.id] ?? 0)}`)), eff, v);
      }) : [h('span', { class: 'tiny muted' }, out ? 'keine Erzeuger' : 'keine Verbraucher')]));
    this.bind(() => {
      const n = this.game.rates.net[res] ?? Big.ZERO;
      setText(net, `${n.lt(0) ? '−' : '+'}${fmt(n.abs())}/s`);
    });
    const card = h('div', { class: `card ch-row ${st}`, 'data-res': res },
      side(prods, true),
      h('div', { class: 'ch-res', style: `--rc:${def.color}` }, h('span', { class: 'ch-ico' }, resGlyph(res, 20)), h('b', null, def.name), net, stEl),
      side(cons, false));
    if (st === 'short' || st === 'neg' || (st === 'flat' && cons.length)) {
      const fix = this.relief(res);
      if (fix) {
        const btn = h('button', { class: 'btn sm gold ch-fix', onclick: () => {
          if (buyBuilding(this.s, fix.id, 1) > 0) { markDirty(this.s); this.game.refreshRates(); this.app.audio.play('buy'); this.app.world?.pulse(); this.invalidate(); } else this.app.audio.play('error');
        } }, `+1 ${fix.name}`);
        const why = h('span', { class: 'tiny muted' });
        this.bind(() => {
          const c = buildingCost(this.s, fix.id, 1);
          btn.disabled = !canAfford(this.s, c);
          setText(why, btn.disabled ? `Kosten: ${Object.entries(c).map(([k, v]) => `${fmt(v)} ${RES_BY_ID[k]?.name ?? k}`).join(', ')}` : '');
        });
        card.append(h('div', { class: 'ch-fixrow' },
          h('span', { class: 'small' }, st === 'short' ? `${cons.length} Verbraucher laufen gedrosselt. Mehr ${def.name} erzeugen:` : `Mehr ${def.name} erzeugen:`),
          btn, why));
      }
    }
    return card;
  }
}
