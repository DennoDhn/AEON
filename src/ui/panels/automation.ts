import { BUILDINGS } from '../../content/buildings';
import { FEATURE_NAMES, type Feature } from '../../content/effects';
import { LAYERS, type LayerId } from '../../content/prestige';
import { PROJECTS } from '../../content/projects';
import { PRODUCIBLE } from '../../content/resources';
import { TECHS, TECH_BY_ID } from '../../content/techs';
import { evalCond, newRule } from '../../engine/automation';
import { isBuildingUnlocked } from '../../engine/economy';
import { getMods } from '../../engine/modifiers';
import { isLayerUnlocked } from '../../engine/prestige';
import { ABILITIES } from '../../engine/sim';
import type { AbilityId, CondOp, Rule, RuleAction, RuleCond } from '../../engine/state';
import { h, toggle } from '../dom';
import { Panel } from '../panel';

const OPS: CondOp[] = ['>', '>=', '<', '<='];
const COND_TYPES: [RuleCond['type'], string][] = [
  ['res', 'Ressource'], ['rate', 'Rate/s'], ['capPct', 'Lager %'], ['bld', 'Gebäudeanzahl'], ['era', 'Zeitalter'], ['gain', 'Prestige-Gewinn'], ['runTime', 'Laufzeit (min)'],
];
const ACTION_TYPES: [RuleAction['type'], string][] = [
  ['buy', 'Gebäude kaufen'], ['research', 'Erforschen'], ['ability', 'Fähigkeit nutzen'], ['project', 'Megaprojekt beitragen'], ['advanceEra', 'Zeitalter wechseln'], ['prestige', 'Prestige auslösen'],
];

function sel<T extends string>(options: [T, string][], value: T, onChange: (v: T) => void, cls = ''): HTMLSelectElement {
  const s = h('select', { class: cls }, ...options.map(([v, l]) => h('option', { value: v, selected: v === value }, l)));
  s.addEventListener('change', () => onChange(s.value as T));
  return s;
}
function num(value: string | number, onChange: (v: string) => void, width = 90): HTMLInputElement {
  const i = h('input', { type: 'text', value: String(value), style: `width:${width}px`, inputmode: 'decimal' });
  i.addEventListener('change', () => onChange(i.value.trim()));
  return i;
}

export class AutomationPanel extends Panel {
  id = 'automation';
  title = 'Automatik';
  icon = 'automation';
  override wide = true;

  override visible(): boolean {
    const f = getMods(this.s).features;
    return f.has('autobuyer') || f.has('autoresearch') || f.has('rules') || f.has('autoEra') || f.has('autoExpedition');
  }

  override structure(): string {
    const s = this.s;
    const m = getMods(s);
    return [[...m.features].join(','), m.ruleSlots, s.auto.rules.length, s.era, JSON.stringify(s.auto.rules.map((r) => [r.conds.length, r.action.type, r.mode, !!r.reserve, r.conds.map((c) => c.type)]))].join('|');
  }

  build(): void {
    const s = this.s;
    const m = getMods(s);
    const feats: Feature[] = ['autobuyer', 'autoReserve', 'autoresearch', 'rules', 'autoEra', 'autoExpedition', 'autoProjects', 'autoRebirth', 'autoAscend', 'autoDoctrine'];
    // master
    this.el.append(h('div', { class: 'card' }, h('div', { class: 'row' }, h('h3', null, 'Hauptschalter'), h('span', { class: 'spacer' }), toggle(s.auto.master, (v) => { this.s.auto.master = v; this.app.audio.play('toggle'); })),
      h('p', { class: 'small muted' }, 'Pausiert alle Automatisierungen auf einmal – nützlich vor manuellen Entscheidungen.'),
      h('div', { class: 'chips' }, ...feats.map((f) => h('span', { class: `pill ${m.features.has(f) ? 'good' : 'muted'}` }, (m.features.has(f) ? '✓ ' : '🔒 ') + FEATURE_NAMES[f])))));

    if (m.features.has('autobuyer')) {
      const reserveIn = h('input', { type: 'range', min: '0', max: '90', step: '5', value: String(s.auto.reserve), disabled: !m.features.has('autoReserve') });
      const reserveLbl = h('span', { class: 'small' }, `${s.auto.reserve} %`);
      reserveIn.addEventListener('input', () => { this.s.auto.reserve = Number(reserveIn.value); reserveLbl.textContent = `${reserveIn.value} %`; });
      const byEra = h('div', { class: 'row wrap', style: 'gap:4px' });
      for (let e = 1; e <= s.era; e++) {
        const list = BUILDINGS.filter((b) => b.era === e && isBuildingUnlocked(s, b));
        if (!list.length) continue;
        const allOn = list.every((b) => s.auto.autobuy[b.id]);
        byEra.append(h('button', { class: `btn tiny ${allOn ? 'primary' : 'ghost'}`, 'data-autobuy-era': String(e), onclick: () => { for (const b of list) this.s.auto.autobuy[b.id] = !allOn; this.invalidate(); } }, `Z${e} ${allOn ? 'aus' : 'an'}`));
      }
      this.el.append(h('div', { class: 'card' }, h('h3', null, 'Gebäude-Autokäufer'),
        h('div', { class: 'row small' }, toggle(s.auto.smart, (v) => { this.s.auto.smart = v; }), h('span', null, 'Intelligenter Modus: Engpässe zuerst beheben, Umwandler bei Mangel pausieren, Speicher erst bei 80 % Füllstand.')),
        h('div', { class: 'row small' }, toggle(s.auto.protectGoal, (v) => { this.s.auto.protectGoal = v; if (!v) { for (const id of this.s.auto.goalPaused) delete this.s.paused[id]; this.s.auto.goalPaused = []; } }), h('span', null, 'Zielschutz: Umwandler pausieren, die eine für das nächste Zeitalter benötigte Ressource aufzehren.')),
        h('div', { class: 'row small' }, h('span', null, 'Reserve:'), reserveIn, reserveLbl, m.features.has('autoReserve') ? null : h('span', { class: 'tiny muted' }, '(Forschung „Reserven“ nötig)')),
        h('p', { class: 'small muted' }, 'Autokäufer pro Gebäude im Bau-Menü schalten (Priorität ▽◇△). Schnellschalter je Zeitalter:'), byEra));
    }

    const misc = h('div', { class: 'card' }, h('h3', null, 'Weitere Automatik'));
    const row = (on: boolean, label: string, f: (v: boolean) => void, enabled = true) => misc.append(h('div', { class: `row small${enabled ? '' : ' muted'}` }, enabled ? toggle(on, f) : h('span', null, '🔒'), h('span', null, label)));
    row(s.auto.autoEra, 'Automatisch ins nächste Zeitalter wechseln', (v) => { this.s.auto.autoEra = v; }, m.features.has('autoEra'));
    row(s.auto.autoExpedition, 'Automatisch Expeditionen starten', (v) => { this.s.auto.autoExpedition = v; }, m.features.has('autoExpedition'));
    row(s.auto.autoProjects, 'Automatisch 5 % in Megaprojekte investieren', (v) => { this.s.auto.autoProjects = v; }, m.features.has('autoProjects'));
    row(s.auto.eventPolicy === 'default', 'Ereignisse automatisch mit der sicheren Option entscheiden', (v) => { this.s.auto.eventPolicy = v ? 'default' : 'manual'; });
    for (const [key, layer, f] of [['autoRebirth', 'rebirth', 'autoRebirth'], ['autoAscend', 'ascension', 'autoAscend']] as const) {
      const cfg = s.auto[key];
      const L = LAYERS.find((l) => l.id === layer)!;
      const ok = m.features.has(f);
      misc.append(h('div', { class: `row small wrap${ok ? '' : ' muted'}` }, ok ? toggle(cfg.enabled, (v) => { this.s.auto[key].enabled = v; }) : h('span', null, '🔒'),
        h('span', null, `Automatischer ${L.name} ab Gewinn ≥`), num(cfg.minGain, (v) => { this.s.auto[key].minGain = v || '1'; }, 80), h('span', null, L.currency)));
    }
    this.el.append(misc);

    if (m.features.has('rules')) this.buildRules(m.ruleSlots);
    else this.el.append(h('p', { class: 'muted small' }, 'Gesperrt: Der visuelle Regel-Editor („WENN … DANN … BIS“) wird durch Forschung freigeschaltet.'));
  }

  private buildRules(slots: number): void {
    const s = this.s;
    const head = h('div', { class: 'row' }, h('h3', null, `Regeln (${s.auto.rules.length}/${slots} aktiv ausführbar)`), h('span', { class: 'spacer' }),
      h('button', { class: 'btn primary small', onclick: () => { this.s.auto.rules.push(newRule(this.s)); this.invalidate(); } }, '+ Regel'));
    this.el.append(h('div', { class: 'section-title' }, 'Regel-Editor'), head,
      h('p', { class: 'small muted' }, 'Regeln werden jede Sekunde von oben nach unten geprüft. Nur die ersten Plätze (Regel-Slots) werden ausgeführt. „BIS“ legt eine Reserve fest, die nie unterschritten wird.'));
    s.auto.rules.forEach((r, i) => this.el.append(this.ruleCard(r, i, i < slots)));
  }

  private ruleCard(r: Rule, idx: number, active: boolean): HTMLElement {
    const s = this.s;
    const res = PRODUCIBLE.filter((x) => x.era <= s.era).map((x) => [x.id, x.name] as [string, string]);
    const blds = BUILDINGS.filter((b) => isBuildingUnlocked(s, b)).map((b) => [b.id, b.name] as [string, string]);
    const rerender = () => this.invalidate();
    const status = h('span', { class: 'pill' });
    const condWrap = h('div', { class: 'rule-conds' });
    r.conds.forEach((c, ci) => {
      const parts: Node[] = [];
      parts.push(sel(COND_TYPES, c.type, (t) => { r.conds[ci] = this.defaultCond(t); rerender(); }));
      if (c.type === 'res' || c.type === 'rate' || c.type === 'capPct') parts.push(sel(res, c.res, (v) => { c.res = v; }));
      if (c.type === 'bld') parts.push(sel(blds.length ? blds : [[c.b, c.b]], c.b, (v) => { c.b = v; }));
      if (c.type === 'gain') parts.push(sel(LAYERS.filter((l) => isLayerUnlocked(s, l.id)).map((l) => [l.id, l.name] as [LayerId, string]).concat([[c.layer, c.layer]]).filter((v, i, a) => a.findIndex((x) => x[0] === v[0]) === i), c.layer, (v) => { c.layer = v; }));
      parts.push(sel(OPS.map((o) => [o, o] as [CondOp, string]), c.op, (v) => { c.op = v; }));
      parts.push(num(c.value, (v) => {
        if (c.type === 'res' || c.type === 'rate' || c.type === 'gain') c.value = v || '0';
        else (c as { value: number }).value = Number(v) || 0;
      }));
      parts.push(h('button', { class: 'btn tiny ghost', title: 'Bedingung entfernen', onclick: () => { r.conds.splice(ci, 1); rerender(); } }, '✕'));
      condWrap.append(h('div', { class: 'rule-line' }, h('span', { class: 'kw' }, ci === 0 ? 'WENN' : r.mode === 'all' ? 'UND' : 'ODER'), ...parts));
    });
    const act = r.action;
    const actParts: Node[] = [sel(ACTION_TYPES, act.type, (t) => { r.action = this.defaultAction(t); rerender(); })];
    if (act.type === 'buy') {
      actParts.push(sel(blds.length ? blds : [[act.b, act.b]], act.b, (v) => { act.b = v; }));
      actParts.push(sel<string>([['1', '×1'], ['10', '×10'], ['100', '×100'], ['max', 'MAX']], String(act.amount), (v) => { act.amount = v === 'max' ? 'max' : Number(v); }));
    } else if (act.type === 'research') {
      const techs = TECHS.filter((t) => t.era <= s.era && !s.techs[t.id]).slice(0, 200).map((t) => [t.id, t.name] as [string, string]);
      if (!techs.some((t) => t[0] === act.tech)) techs.unshift([act.tech, TECH_BY_ID[act.tech]?.name ?? act.tech]);
      actParts.push(sel(techs, act.tech, (v) => { act.tech = v; }));
    } else if (act.type === 'ability') {
      actParts.push(sel((Object.keys(ABILITIES) as AbilityId[]).map((a) => [a, ABILITIES[a].name] as [AbilityId, string]), act.id, (v) => { act.id = v; }));
    } else if (act.type === 'project') {
      actParts.push(sel(PROJECTS.filter((p) => p.era <= s.era).map((p) => [p.id, p.name] as [string, string]).concat([[act.id, act.id]]).filter((v, i, a) => a.findIndex((x) => x[0] === v[0]) === i), act.id, (v) => { act.id = v; }));
    } else if (act.type === 'prestige') {
      actParts.push(sel(LAYERS.map((l) => [l.id, l.name] as [LayerId, string]), act.layer, (v) => { act.layer = v; }));
    }
    const reserveParts: Node[] = r.reserve
      ? [sel(res, r.reserve.res, (v) => { r.reserve!.res = v; }), h('span', null, 'nicht unter'), num(r.reserve.pct, (v) => { r.reserve!.pct = Math.max(0, Math.min(100, Number(v) || 0)); }, 50), h('span', null, '% (des Lagers bzw. Bestands)'),
        h('button', { class: 'btn tiny ghost', onclick: () => { r.reserve = null; rerender(); } }, '✕')]
      : [h('button', { class: 'btn tiny ghost', onclick: () => { r.reserve = { res: 'energy', pct: 20 }; rerender(); } }, '+ Reserve')];
    const nameIn = h('input', { type: 'text', value: r.name, style: 'flex:1;min-width:80px' });
    nameIn.addEventListener('change', () => { r.name = nameIn.value.slice(0, 40); });
    const card = h('div', { class: `card rule${active ? '' : ' inactive'}` },
      h('div', { class: 'row' }, toggle(r.enabled, (v) => { r.enabled = v; }), nameIn, status,
        idx > 0 ? h('button', { class: 'btn tiny ghost', title: 'nach oben', onclick: () => { const a = this.s.auto.rules; [a[idx - 1], a[idx]] = [a[idx]!, a[idx - 1]!]; rerender(); } }, '▲') : null,
        h('button', { class: 'btn tiny ghost', title: 'duplizieren', onclick: () => { const c = JSON.parse(JSON.stringify(r)) as Rule; c.id += 'c'; c.fired = 0; this.s.auto.rules.splice(idx + 1, 0, c); rerender(); } }, '⧉'),
        h('button', { class: 'btn tiny danger', title: 'löschen', onclick: () => { this.s.auto.rules.splice(idx, 1); rerender(); } }, 'Löschen')),
      condWrap,
      h('div', { class: 'row small' }, h('button', { class: 'btn tiny ghost', onclick: () => { r.conds.push(this.defaultCond('res')); rerender(); } }, '+ Bedingung'),
        r.conds.length > 1 ? sel<'all' | 'any'>([['all', 'alle müssen gelten'], ['any', 'eine genügt']], r.mode, (v) => { r.mode = v; rerender(); }) : null),
      h('div', { class: 'rule-line' }, h('span', { class: 'kw' }, 'DANN'), ...actParts),
      h('div', { class: 'rule-line' }, h('span', { class: 'kw' }, 'BIS'), ...reserveParts));
    if (!active) card.append(h('p', { class: 'tiny warn' }, 'Kein freier Regel-Slot – diese Regel wird nicht ausgeführt.'));
    this.bind(() => {
      const ok = r.conds.length > 0 && (r.mode === 'all' ? r.conds.every((c) => evalCond(this.s, c, this.game.rates)) : r.conds.some((c) => evalCond(this.s, c, this.game.rates)));
      status.textContent = `${ok ? '● erfüllt' : '○ wartet'} · ${r.fired}×`;
      status.className = `pill ${ok ? 'good' : 'muted'}`;
    });
    return card;
  }

  private defaultCond(t: RuleCond['type']): RuleCond {
    const s = this.s;
    const b = BUILDINGS.find((x) => isBuildingUnlocked(s, x))?.id ?? 'spark_cell';
    switch (t) {
      case 'res': return { type: 'res', res: 'energy', op: '>', value: '1000' };
      case 'rate': return { type: 'rate', res: 'energy', op: '<', value: '0' };
      case 'capPct': return { type: 'capPct', res: 'energy', op: '>=', value: 90 };
      case 'bld': return { type: 'bld', b, op: '<', value: 50 };
      case 'era': return { type: 'era', op: '>=', value: s.era };
      case 'gain': return { type: 'gain', layer: 'rebirth', op: '>=', value: '10' };
      case 'runTime': return { type: 'runTime', op: '>=', value: 30 };
    }
  }

  private defaultAction(t: RuleAction['type']): RuleAction {
    const s = this.s;
    switch (t) {
      case 'buy': return { type: 'buy', b: BUILDINGS.find((x) => isBuildingUnlocked(s, x))?.id ?? 'spark_cell', amount: 1 };
      case 'research': return { type: 'research', tech: TECHS.find((x) => x.era <= s.era && !s.techs[x.id])?.id ?? TECHS[0]!.id };
      case 'ability': return { type: 'ability', id: 'overdrive' };
      case 'project': return { type: 'project', id: PROJECTS[0]!.id };
      case 'advanceEra': return { type: 'advanceEra' };
      case 'prestige': return { type: 'prestige', layer: 'rebirth' };
    }
  }
}

