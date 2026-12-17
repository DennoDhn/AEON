import { BRANCH_COLORS, BRANCH_NAMES, TECHS, TECH_BY_ID, type TechDef } from '../../content/techs';
import { ERAS } from '../../content/eras';
import type { Branch } from '../../content/buildings';
import { hasFeature } from '../../engine/modifiers';
import { canResearch, research, techCost, techStatus, type TechStatus } from '../../engine/progression';
import { patchCosts, h, seg, toggle } from '../dom';
import { Panel } from '../panel';

type Filter = 'available' | 'all' | 'done';
type View = 'list' | 'tree';

const STATUS_LABEL: Record<TechStatus, string> = {
  done: 'erforscht', available: 'verfügbar', locked: 'gesperrt', excluded: 'ausgeschlossen (Doktrin)', blocked: 'durch Herausforderung blockiert',
};

export class ResearchPanel extends Panel {
  id = 'research';
  title = 'Forschung';
  icon = 'research';
  override wide = true;
  private filter: Filter = 'available';
  private view: View = 'list';
  private branch: Branch | 'all' = 'all';
  private treeEra = 0;
  private selected: string | null = null;

  override visible(): boolean { return this.s.era >= 1 && (this.s.res.data?.gt(0) || Object.keys(this.s.techs).length > 0 || this.s.stats.maxEra > 1); }

  override badge(): boolean {
    const s = this.s;
    return TECHS.some((t) => t.era === s.era && techStatus(s, t) === 'available' && canResearch(s, t.id));
  }

  override structure(): string {
    const s = this.s;
    let avail = 0;
    for (const t of TECHS) if (techStatus(s, t) === 'available') avail++;
    return [this.filter, this.view, this.branch, this.treeEra, this.selected, avail, Object.keys(s.techs).length, s.era, s.auto.queue.join(','), hasFeature(s, 'autoresearch')].join('|');
  }

  build(): void {
    const s = this.s;
    const done = Object.keys(s.techs).length;
    this.el.append(h('div', { class: 'row wrap', style: 'gap:8px;margin-bottom:6px' },
      seg<View>([['list', 'Liste'], ['tree', 'Baum']], this.view, (v) => { this.view = v; this.invalidate(); }),
      seg<Filter>([['available', 'Verfügbar'], ['all', 'Alle'], ['done', 'Erforscht']], this.filter, (v) => { this.filter = v; this.invalidate(); }),
      h('span', { class: 'spacer' }), h('span', { class: 'muted small' }, `${done} / ${TECHS.length} erforscht`)));
    const branches = [...new Set(TECHS.filter((t) => t.era <= s.era).map((t) => t.branch))];
    const bsel = h('select', { onchange: (e: Event) => { this.branch = (e.target as HTMLSelectElement).value as Branch | 'all'; this.invalidate(); } },
      h('option', { value: 'all' }, 'Alle Zweige'), ...branches.map((b) => h('option', { value: b, selected: this.branch === b }, BRANCH_NAMES[b])));
    this.el.append(h('div', { class: 'row wrap', style: 'gap:8px;margin-bottom:8px' }, bsel));
    if (hasFeature(s, 'autoresearch')) this.el.append(this.queueBox());
    if (this.view === 'tree') this.buildTree();
    else this.buildList();
  }

  private queueBox(): HTMLElement {
    const s = this.s;
    const box = h('div', { class: 'card' }, h('h3', null, 'Forschungswarteschlange'),
      h('div', { class: 'row wrap small' },
        h('label', { class: 'row' }, toggle(s.auto.autoResearch, (v) => { this.s.auto.autoResearch = v; }), 'Warteschlange aktiv'),
        h('label', { class: 'row' }, toggle(s.auto.researchCheapest, (v) => { this.s.auto.researchCheapest = v; }), 'Danach günstigste erforschen')));
    if (!s.auto.queue.length) box.append(h('p', { class: 'muted small' }, 'Leer – tippe bei einer Technologie auf „+ Warteschlange“.'));
    s.auto.queue.forEach((id, i) => {
      const t = TECH_BY_ID[id];
      if (!t) return;
      box.append(h('div', { class: 'row small', style: 'gap:6px' }, h('span', { class: 'muted' }, `${i + 1}.`), h('span', { style: `color:${BRANCH_COLORS[t.branch]}` }, t.name), h('span', { class: 'spacer' }),
        i > 0 ? h('button', { class: 'btn tiny ghost', onclick: () => { const q = this.s.auto.queue; [q[i - 1], q[i]] = [q[i]!, q[i - 1]!]; this.invalidate(); } }, '▲') : null,
        h('button', { class: 'btn tiny ghost', onclick: () => { this.s.auto.queue.splice(i, 1); this.invalidate(); } }, '✕')));
    });
    return box;
  }

  private matches(t: TechDef): boolean {
    const s = this.s;
    if (t.era > s.era) return false;
    if (this.branch !== 'all' && t.branch !== this.branch) return false;
    const st = techStatus(s, t);
    if (this.filter === 'available') return st === 'available';
    if (this.filter === 'done') return st === 'done';
    return true;
  }

  private buildList(): void {
    const list = TECHS.filter((t) => this.matches(t));
    // newest era first, then key techs, then cheapest
    list.sort((a, b) => b.era - a.era || (a.kind === 'key' ? -1 : 0) - (b.kind === 'key' ? -1 : 0) || (a.cost.data ?? 0) - (b.cost.data ?? 0));
    if (!list.length) {
      this.el.append(h('p', { class: 'muted' }, this.filter === 'available' ? 'Keine Forschung verfügbar. Viele Technologien erfordern eine Mindestanzahl eines Gebäudes oder eine vorherige Technologie – wechsle zu „Alle“, um die Bedingungen zu sehen.' : 'Nichts gefunden.'));
      return;
    }
    const shown = list.slice(0, 120);
    let era = -1;
    for (const t of shown) {
      if (t.era !== era) { era = t.era; this.el.append(h('div', { class: 'section-title' }, `${era}. ${ERAS[era - 1]!.name}`)); }
      this.el.append(this.techCard(t));
    }
    if (list.length > shown.length) this.el.append(h('p', { class: 'muted small' }, `… und ${list.length - shown.length} weitere (Filter nutzen).`));
  }

  private techCard(t: TechDef): HTMLElement {
    const s = this.s;
    const st = techStatus(s, t);
    const costEl = h('div', { class: 'row wrap', style: 'gap:4px' });
    const btn = h('button', { class: 'btn primary small' }, 'Erforschen');
    btn.addEventListener('click', () => {
      if (research(this.s, t.id)) { this.app.audio.play('research'); this.invalidate(); } else this.app.audio.play('error');
    });
    const reqs: string[] = [];
    for (const r of t.req) if (!s.techs[r]) reqs.push(TECH_BY_ID[r]?.name ?? r);
    if (t.reqBuilding && (s.buildings[t.reqBuilding.id] ?? 0) < t.reqBuilding.count) reqs.push(`${t.reqBuilding.count}× ${this.bName(t.reqBuilding.id)} (${s.buildings[t.reqBuilding.id] ?? 0})`);
    const kindTag = { key: 'Schlüssel', unlock: 'Freischaltung', refine: 'Verfeinerung', doctrine: 'Doktrin' }[t.kind];
    const card = h('div', { 'data-tech': t.id, class: `card tech ${st}`, style: `border-left:3px solid ${BRANCH_COLORS[t.branch]}` },
      h('div', { class: 'row' }, h('h3', null, t.name), h('span', { class: 'spacer' }), h('span', { class: 'pill', style: `color:${BRANCH_COLORS[t.branch]}` }, BRANCH_NAMES[t.branch]), h('span', { class: 'pill' }, kindTag)),
      h('p', { class: 'small' }, t.desc));
    if (t.group && st !== 'done') card.append(h('p', { class: 'tiny warn' }, 'Exklusiv: Wahl schließt die anderen Doktrinen dieser Gruppe für diesen Durchlauf aus.'));
    if (st === 'available') {
      card.append(h('div', { class: 'row wrap', style: 'gap:6px;justify-content:space-between' }, costEl, h('div', { class: 'row' },
        hasFeature(s, 'autoresearch') && !s.auto.queue.includes(t.id) ? h('button', { class: 'btn ghost small', onclick: () => { this.s.auto.queue.push(t.id); this.invalidate(); } }, '+ Warteschlange') : null, btn)));
      this.bind(() => {
        const cost = techCost(this.s, t);
        patchCosts(costEl, cost, this.s.res, this.game.rates.net);
        btn.disabled = !canResearch(this.s, t.id);
      });
    } else if (st === 'locked' || st === 'blocked' || st === 'excluded') {
      card.append(h('p', { class: 'tiny muted' }, `${STATUS_LABEL[st]}${reqs.length ? ' – benötigt: ' + reqs.join(', ') : ''}`));
      if (st === 'locked' && hasFeature(s, 'autoresearch') && !s.auto.queue.includes(t.id)) card.append(h('button', { class: 'btn ghost tiny', onclick: () => { this.s.auto.queue.push(t.id); this.invalidate(); } }, '+ Warteschlange'));
    } else card.append(h('p', { class: 'tiny good' }, '✓ erforscht'));
    return card;
  }

  private bName(id: string): string {
    return this.app.buildingName(id);
  }

  /** Visual tree: era columns of nodes, links for requirements. */
  private buildTree(): void {
    const s = this.s;
    const era = this.treeEra || s.era;
    const eraSel = h('div', { class: 'row wrap', style: 'gap:4px;margin-bottom:6px' });
    for (let e = 1; e <= s.era; e++) eraSel.append(h('button', { class: `btn tiny ${e === era ? 'primary' : 'ghost'}`, onclick: () => { this.treeEra = e; this.invalidate(); } }, String(e)));
    this.el.append(eraSel);
    const techs = TECHS.filter((t) => t.era === era && (this.branch === 'all' || t.branch === this.branch));
    // depth = longest req chain within this era
    const depth = new Map<string, number>();
    const d = (t: TechDef): number => {
      if (depth.has(t.id)) return depth.get(t.id)!;
      depth.set(t.id, 0);
      let v = 0;
      for (const r of t.req) { const rt = TECH_BY_ID[r]; if (rt && rt.era === era) v = Math.max(v, d(rt) + 1); }
      if (t.kind === 'refine') v = Math.max(v, 1);
      depth.set(t.id, v);
      return v;
    };
    techs.forEach(d);
    const cols: TechDef[][] = [];
    for (const t of techs) (cols[depth.get(t.id)!] ??= []).push(t);
    for (const c of cols) c?.sort((a, b) => a.branch.localeCompare(b.branch) || a.id.localeCompare(b.id));
    const W = 150, H = 46, GX = 40, GY = 10;
    const pos = new Map<string, { x: number; y: number }>();
    let maxY = 0;
    cols.forEach((c, ci) => c?.forEach((t, ri) => { const p = { x: ci * (W + GX) + 10, y: ri * (H + GY) + 10 }; pos.set(t.id, p); maxY = Math.max(maxY, p.y + H); }));
    const width = cols.length * (W + GX) + 20;
    const wrap = h('div', { class: 'tree-wrap' });
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', String(maxY + 20));
    svg.classList.add('tree-links');
    for (const t of techs) {
      const p = pos.get(t.id)!;
      for (const r of t.req) {
        const q = pos.get(r);
        if (!q) continue;
        const path = document.createElementNS(ns, 'path');
        const x1 = q.x + W, y1 = q.y + H / 2, x2 = p.x, y2 = p.y + H / 2;
        path.setAttribute('d', `M${x1},${y1} C${x1 + GX / 2},${y1} ${x2 - GX / 2},${y2} ${x2},${y2}`);
        path.setAttribute('stroke', s.techs[r] ? BRANCH_COLORS[t.branch] : 'rgba(255,255,255,.15)');
        path.setAttribute('fill', 'none');
        svg.append(path);
      }
    }
    const canvas = h('div', { class: 'tree', style: `width:${width}px;height:${maxY + 20}px` });
    canvas.append(svg);
    for (const t of techs) {
      const p = pos.get(t.id)!;
      const st = techStatus(s, t);
      const node = h('button', { 'data-tech': t.id, class: `tnode ${st}${this.selected === t.id ? ' sel' : ''}`, style: `left:${p.x}px;top:${p.y}px;width:${W}px;height:${H}px;--bc:${BRANCH_COLORS[t.branch]}`, title: t.desc,
        onclick: () => { this.selected = this.selected === t.id ? null : t.id; this.invalidate(); } }, h('b', null, t.name), h('small', null, STATUS_LABEL[st]));
      if (st === 'available') this.bind(() => node.classList.toggle('afford', canResearch(this.s, t.id)));
      canvas.append(node);
    }
    wrap.append(canvas);
    this.el.append(wrap);
    if (this.selected && TECH_BY_ID[this.selected]) this.el.append(this.techCard(TECH_BY_ID[this.selected]!));
    else this.el.append(h('p', { class: 'muted small' }, 'Tippe einen Knoten an, um Details zu sehen. Leuchtende Knoten sind sofort bezahlbar.'));
  }
}

