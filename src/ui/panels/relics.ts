/**
 * Artefakte 2.0: inventory (owned objects with effects, reconstruction,
 * display at a site, abilities), catalogue (every object, unknown ones as
 * silhouettes with their source or secret hint) and find history.
 */
import { NODE_BY_ID } from '../../content/atlas';
import { ABILITY_TEXT, LEGACY_RARITY, RARITIES, RELICS, type RelicDef, type RelicFx } from '../../content/relics';
import { RES_BY_ID } from '../../content/resources';
import { ARTIFACT_BY_ID, ARTIFACTS } from '../../engine/artifacts';
import { markDirty } from '../../engine/modifiers';
import { CAPS, RELIC_MAX_LV, rarityOf, reconstructCost, relicDef, relicTotals, scaled } from '../../engine/relicfx';
import { abilityOf, canReconstruct, display, displayedAt, hasSiteFx, RARITY_PITY, reconstruct, useAbility } from '../../engine/relics';
import { fmtTime, h, seg, setText } from '../dom';
import { ico } from '../icons';
import { Panel } from '../panel';

type Tab = 'inv' | 'cat' | 'hist';

const SRC_TEXT: Record<RelicDef['source'], string> = {
  scan: 'Fundort: Erkundungen', frontier: 'Fundort: Frontier-Einsätze', expedition: 'Fundort: Expeditionen', any: 'Fundort: überall', secret: 'Geheime Bedingung',
};

export function fxText(f: RelicFx): string {
  switch (f.k) {
    case 'prod': return `${RES_BY_ID[f.res]?.name ?? f.res} +${f.pct} %`;
    case 'all': return `Gesamte Produktion +${f.pct} %`;
    case 'cost': return `Baukosten −${f.pct} %`;
    case 'scan': return `Erkundungen ${f.pct} % schneller`;
    case 'frontier': return `Frontier-Belohnungen +${f.pct} %`;
    case 'exp': return `Expeditionen +${f.pct} % Tempo`;
    case 'site': return `Ausgestellt: Produktion des Standorts +${f.pct} %`;
    case 'ability': {
      const v = f.a === 'harvest' ? ` (${Math.round((f.v ?? 0) / 60)} min Produktion)` : f.a === 'storm' ? ` (+50 % für ${f.v} min)` : '';
      return `Fähigkeit: ${ABILITY_TEXT[f.a]}${v} · alle ${fmtTime(f.cd)}`;
    }
  }
}

const rarColor = (r: number) => RARITIES[r]?.color ?? '#ccc';

export class RelicsPanel extends Panel {
  id = 'relics';
  title = 'Artefakte';
  icon = 'relic';
  override wide = true;
  private tab: Tab = 'inv';

  override visible(): boolean {
    const s = this.s;
    return s.relics.history.length > 0 || s.artifacts.length > 0 || Object.keys(s.relics.owned).length > 0 || Object.keys(s.world.known).length > 1;
  }

  override badge(): boolean {
    const s = this.s;
    return Object.keys(s.relics.owned).some((id) => abilityOf(s, id)?.usable || canReconstruct(s, id).ok);
  }

  override structure(): string {
    const s = this.s;
    const R = s.relics;
    return [this.tab, Object.entries(R.owned).map(([k, v]) => `${k}${v.lv}`).join(','), s.artifacts.length, R.history.length,
      Object.entries(R.display).map(([a, b]) => `${a}=${b}`).join(','), Object.keys(s.world.sites).length].join('|');
  }

  build(): void {
    const s = this.s;
    const own = Object.keys(s.relics.owned).length + s.artifacts.length;
    const total = RELICS.length + ARTIFACTS.length;
    this.el.append(seg<Tab>([['inv', `Inventar ${own}`], ['cat', `Katalog ${own}/${total}`], ['hist', 'Fundgeschichte']], this.tab, (v) => { this.tab = v; this.invalidate(); }));
    const head = h('div', { class: 'rl-head small' });
    const frag = h('b');
    this.bind(() => setText(frag, String(s.relics.frags)));
    head.append(h('span', null, 'Fragmente: ', frag),
      h('span', { class: 'muted' }, `Spätestens jeder ${RARITY_PITY}. Fund ist mindestens Episch (noch ${Math.max(1, RARITY_PITY - s.relics.pity)}).`));
    this.el.append(head);
    if (this.tab === 'inv') this.buildInv();
    else if (this.tab === 'cat') this.buildCat();
    else this.buildHist();
  }

  private totals(): HTMLElement {
    const t = relicTotals(this.s);
    const parts: string[] = [];
    if (t.all) parts.push(`Produktion +${t.all} %${t.all >= CAPS.all ? ' (Obergrenze)' : ''}`);
    if (t.cost) parts.push(`Baukosten −${t.cost} %`);
    if (t.scan) parts.push(`Erkundung −${t.scan} % Zeit`);
    if (t.frontier) parts.push(`Frontier +${t.frontier} %`);
    if (t.exp) parts.push(`Expeditionen +${t.exp} %`);
    const res = Object.entries(t.prod).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([r, p]) => `${RES_BY_ID[r]?.name ?? r} +${p} %`);
    return h('div', { class: 'card rl-sum' }, h('h3', null, 'Wirkung der Sammlung'),
      h('p', { class: 'small' }, [...parts, ...res].join(' · ') || 'Noch keine Wirkung.'),
      h('p', { class: 'tiny muted' }, 'Prozentboni werden addiert und sind gedeckelt (je Ressource +100 %, gesamt +50 %, Kosten −25 %). Artefakte bleiben über alle Resets erhalten.'));
  }

  private buildInv(): void {
    const s = this.s;
    const ids = Object.keys(s.relics.owned).sort((a, b) => rarityOf(b) - rarityOf(a) || (relicDef(a)!.name < relicDef(b)!.name ? -1 : 1));
    if (!ids.length && !s.artifacts.length) {
      this.el.append(h('div', { class: 'card' }, h('h3', null, 'Noch keine Artefakte'),
        h('p', { class: 'small' }, 'Artefakte findest du beim Erkunden neuer Standorte, in Frontier-Einsätzen und auf Expeditionen. Spätestens jede vierte Erkundung bringt einen Fund.')));
      return;
    }
    this.el.append(this.totals());
    const grid = h('div', { class: 'rl-grid' });
    for (const id of ids) grid.append(this.card(id));
    for (const id of s.artifacts) grid.append(this.legacyCard(id));
    this.el.append(grid);
  }

  private card(id: string): HTMLElement {
    const s = this.s;
    const d = relicDef(id)!;
    const o = s.relics.owned[id]!;
    const col = rarColor(d.rarity);
    const fx = d.fx.map((f) => h('li', null, fxText(scaled(f, o.lv))));
    const stars = h('span', { class: 'rl-lv', title: `Rekonstruktion ${o.lv}/${RELIC_MAX_LV}` }, '★'.repeat(o.lv) + '☆'.repeat(RELIC_MAX_LV - o.lv));
    const actions = h('div', { class: 'row wrap rl-act' });
    // ability
    const ab = abilityOf(s, id);
    if (ab) {
      const b = h('button', { class: 'btn sm gold', onclick: () => {
        const t = useAbility(s, id);
        if (t) { markDirty(s); this.game.refreshRates(); this.app.audio.play('research'); this.game.toast(`${d.name}: ${t}`, 'good'); } else this.app.audio.play('error');
      } }, ico('spark', 14), ' Einsetzen');
      const st = h('span', { class: 'tiny muted' });
      this.bind(() => {
        const a = abilityOf(s, id)!;
        b.disabled = !a.usable;
        setText(st, a.left > 0 ? `bereit in ${fmtTime(a.left)}` : a.why ?? 'bereit');
      });
      actions.append(b, st);
    }
    // display
    if (hasSiteFx(id)) {
      const sel = h('select', { class: 'rl-sel', 'aria-label': `${d.name} ausstellen`, onchange: () => {
        display(s, id, sel.value || null); this.game.refreshRates(); this.invalidate();
      } }) as HTMLSelectElement;
      const at = displayedAt(s, id);
      sel.append(h('option', { value: '' }, 'Im Archiv (nicht ausgestellt)'));
      for (const site of Object.keys(s.world.sites)) {
        const other = s.relics.display[site];
        const n = NODE_BY_ID[site];
        sel.append(h('option', { value: site }, `Ausstellen: ${n?.name ?? site}${other && other !== id ? ` (ersetzt ${relicDef(other)?.name ?? ''})` : ''}`));
      }
      sel.value = at ?? '';
      actions.append(sel);
    }
    // reconstruction
    if (o.lv < RELIC_MAX_LV) {
      const cost = reconstructCost(d.rarity, o.lv);
      const b = h('button', { class: 'btn sm', onclick: () => { if (reconstruct(s, id)) { this.game.refreshRates(); this.app.audio.play('buyBig'); this.invalidate(); } } }, `Rekonstruieren (${cost} Fragmente)`);
      this.bind(() => { b.disabled = !canReconstruct(s, id).ok; });
      actions.append(b);
    }
    return h('div', { class: 'card rl-card', style: `--rc:${col}`, 'data-relic': id },
      h('div', { class: 'rl-top' }, h('span', { class: `rl-gem rl-${d.shape}` }), h('div', null, h('h3', null, d.name), h('span', { class: 'rl-rar' }, `${RARITIES[d.rarity].name} · Zeitalter ${d.era}`)), stars),
      h('p', { class: 'small rl-story' }, d.story),
      h('ul', { class: 'rl-fx small' }, ...fx),
      h('p', { class: 'tiny muted' }, `Gefunden: ${o.where || 'unbekannt'}${o.found ? ` · nach ${fmtTime(o.found)} Spielzeit` : ''}`),
      actions);
  }

  private legacyCard(id: string): HTMLElement {
    const a = ARTIFACT_BY_ID[id];
    const r = LEGACY_RARITY[id] ?? 4;
    return h('div', { class: 'card rl-card', style: `--rc:${rarColor(r)}`, 'data-relic': id },
      h('div', { class: 'rl-top' }, h('span', { class: 'rl-gem rl-orb' }), h('div', null, h('h3', null, a?.name ?? id), h('span', { class: 'rl-rar' }, `${RARITIES[r].name} · Vorläufer-Artefakt`))),
      h('ul', { class: 'rl-fx small' }, h('li', null, a?.desc ?? '')),
      h('p', { class: 'tiny muted' }, 'Fundort: Expeditionen. Wirkung multiplikativ (aus früheren Versionen übernommen).'));
  }

  private buildCat(): void {
    const s = this.s;
    for (let r = 6; r >= 0; r--) {
      const list = RELICS.filter((x) => x.rarity === r);
      const leg = ARTIFACTS.filter((a) => LEGACY_RARITY[a.id] === r);
      const procs = Object.keys(s.relics.owned).filter((id) => id.startsWith('p') && relicDef(id)?.rarity === r);
      if (!list.length && !leg.length && !procs.length) continue;
      const have = list.filter((x) => s.relics.owned[x.id]).length + leg.filter((a) => s.artifacts.includes(a.id)).length;
      this.el.append(h('h3', { class: 'rl-cat-h', style: `--rc:${rarColor(r)}` }, `${RARITIES[r].name}`, h('span', { class: 'small muted' }, ` ${have}/${list.length + leg.length}`)));
      const grid = h('div', { class: 'rl-cat' });
      for (const x of list) {
        const got = !!s.relics.owned[x.id];
        grid.append(h('div', { class: `rl-cell${got ? '' : ' unk'}`, style: `--rc:${rarColor(r)}`, title: got ? `${x.name}: ${x.fx.map(fxText).join(', ')}` : x.hint ?? SRC_TEXT[x.source] },
          h('span', { class: `rl-gem rl-${x.shape}` }),
          h('b', null, got ? x.name : '???'),
          h('span', { class: 'tiny muted' }, got ? x.fx.map(fxText)[0] ?? '' : x.source === 'secret' ? `Geheim: ${x.hint}` : `${SRC_TEXT[x.source]} · ab Zeitalter ${Math.max(1, x.era - 1)}`)));
      }
      for (const a of leg) {
        const got = s.artifacts.includes(a.id);
        grid.append(h('div', { class: `rl-cell${got ? '' : ' unk'}`, style: `--rc:${rarColor(r)}` }, h('span', { class: 'rl-gem rl-orb' }), h('b', null, got ? a.name : '???'), h('span', { class: 'tiny muted' }, got ? a.desc : 'Fundort: Expeditionen (Vorläufer)')));
      }
      for (const id of procs) {
        const d = relicDef(id)!;
        grid.append(h('div', { class: 'rl-cell proc', style: `--rc:${rarColor(r)}` }, h('span', { class: `rl-gem rl-${d.shape}` }), h('b', null, d.name), h('span', { class: 'tiny muted' }, 'Einzelstück (prozeduraler Fund)')));
      }
      this.el.append(grid);
    }
  }

  private buildHist(): void {
    const s = this.s;
    const list = [...s.relics.history].reverse();
    if (!list.length) { this.el.append(h('p', { class: 'small muted' }, 'Noch keine Funde.')); return; }
    const ul = h('ul', { class: 'rl-hist' });
    for (const f of list) {
      const d = relicDef(f.id);
      const name = d?.name ?? ARTIFACT_BY_ID[f.id]?.name ?? f.id;
      const r = rarityOf(f.id);
      ul.append(h('li', { style: `--rc:${rarColor(r)}` }, h('span', { class: 'rl-dot' }),
        h('span', null, h('b', null, name), f.dup ? h('span', { class: 'tiny muted' }, ' · Duplikat → Fragmente') : null, h('br'),
          h('span', { class: 'tiny muted' }, `${RARITIES[r].name} · ${f.where}${f.t ? ` · ${fmtTime(f.t)}` : ''}`))));
    }
    this.el.append(ul);
  }
}
