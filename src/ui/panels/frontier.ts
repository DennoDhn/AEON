/**
 * Frontier Operations panel (optional PvE mode, from era 5).
 * Hangar & designs → formation → sectors (threat, predicted chance, warning)
 * → running operation (watch / time left) → reports.
 */
import {
  CHASSIS, DEFENSES, EXPEDITION_TIMES, FORMATIONS, FRONTIER_ERA, WEAPONS, addDesign, buildUnits, canLaunch, fleetSize, frontierUnlocked, hangarCap, launch,
  predict, rewardSeconds, scrapDesign, sector, tierOf, unitCost, unitStats,
  type ChassisId, type DefenseId, type Design, type Formation, type WeaponId,
} from '../../engine/frontier';
import { RES_BY_ID } from '../../content/resources';
import { confirmModal } from '../modal';
import { fmt, fmtCount, fmtTime, h, setText } from '../dom';
import { ico, resGlyph } from '../icons';
import { Panel } from '../panel';

const MK = ['I', 'II', 'III', 'IV'];

export class FrontierPanel extends Panel {
  id = 'frontier';
  title = 'Frontier';
  icon = 'fleet';
  private draft: { chassis: ChassisId; weapon: WeaponId; defense: DefenseId } = { chassis: 'frigate', weapon: 'railgun', defense: 'armor' };
  private editing = false;
  private expTime = EXPEDITION_TIMES[0]!;

  override visible(): boolean { return frontierUnlocked(this.s); }
  override badge(): boolean { const op = this.s.frontier.op; return !op && fleetSize(this.s) > 0 && this.s.frontier.reports.length === 0; }

  override structure(): string {
    const f = this.s.frontier;
    return [frontierUnlocked(this.s), f.designs.map((d) => d.id).join(','), Object.entries(f.units).map(([k, v]) => `${k}${v}`).join(','), f.formation, f.cleared, f.op ? `${f.op.kind}${f.op.sector}${f.op.start}` : '-', f.reports.length ? f.reports[0]!.t : 0, JSON.stringify(f.tier), this.editing, this.expTime].join('|');
  }

  build(): void {
    const s = this.s;
    const f = s.frontier;
    if (!frontierUnlocked(s)) {
      this.el.append(h('p', { class: 'muted' }, `Frontier Operations öffnen sich ab Zeitalter ${FRONTIER_ERA}.`));
      return;
    }
    // intro / status
    const cap = hangarCap(s);
    this.el.append(h('div', { class: 'ft-head' },
      h('p', { class: 'small' }, 'Optionaler Einsatzmodus: Baue Schiffe aus Bauteilen, wähle eine Formation und sichere Sektoren am Rand deines Reichs. Kosten und Beute werden in Minuten deiner eigenen Produktion gemessen – die Wirtschaft bleibt der Kern des Spiels.'),
      h('div', { class: 'ft-stats' },
        h('span', null, h('b', { class: 'num' }, `${fmtCount(fleetSize(s))}/${fmtCount(cap)}`), h('small', null, 'Hangar')),
        h('span', null, h('b', { class: 'num' }, String(f.cleared)), h('small', null, 'Sektoren gesichert')),
        h('span', null, h('b', { class: 'num' }, `${f.wins}:${f.losses}`), h('small', null, 'Siege : Rückzüge')))));
    // running operation
    if (f.op) {
      const op = f.op;
      const bar = h('i');
      const left = h('span', { class: 'num' });
      this.el.append(h('div', { class: 'card ft-op' },
        h('div', { class: 'row' }, ico(op.kind === 'battle' ? 'fleet' : 'expansion', 18), h('b', null, `${op.kind === 'battle' ? 'Gefecht' : 'Expedition'} läuft · Sektor ${op.sector} ${sector(s.seed, op.sector).name}`)),
        h('div', { class: 'mmeta' }, h('span', { class: 'mbar' }, bar), left),
        h('p', { class: 'tiny muted' }, `${op.squads.reduce((a, q) => a + q.n, 0)} Schiffe im Einsatz. Das Ergebnis steht fest, sobald die Zeit abläuft – auch wenn du das Spiel schließt.`),
        h('button', { class: 'btn primary ft-watch', onclick: () => this.app.battle.show(op) }, ico('play', 16), op.kind === 'battle' ? ' Gefecht ansehen' : ' Einsatz ansehen')));
      this.bind(() => {
        const t = Math.max(0, op.end - s.time.played);
        bar.style.width = `${Math.min(100, ((s.time.played - op.start) / Math.max(1, op.end - op.start)) * 100).toFixed(1)}%`;
        setText(left, `noch ${fmtTime(t)}`);
      });
    }
    // hangar / designs
    this.el.append(h('h4', { class: 'sec' }, 'Hangar & Baupläne'));
    const list = h('div', { class: 'ft-designs' });
    for (const d of f.designs) list.append(this.designCard(d));
    this.el.append(list);
    if (this.editing) this.el.append(this.editor());
    else if (f.designs.length < 6) this.el.append(h('button', { class: 'btn sm ghost ft-new', onclick: () => { this.editing = true; this.invalidate(); } }, ico('build', 14), ' Neuer Bauplan'));
    // formation
    this.el.append(h('h4', { class: 'sec' }, 'Formation'));
    this.el.append(h('div', { class: 'ft-form' }, ...(Object.keys(FORMATIONS) as Formation[]).map((k) => h('button', {
      class: `ft-fbtn${f.formation === k ? ' on' : ''}`, 'data-f': k, disabled: !!f.op,
      onclick: () => { f.formation = k; this.invalidate(); },
    }, h('b', null, FORMATIONS[k].name), h('small', null, FORMATIONS[k].desc)))));
    // sectors
    this.el.append(h('h4', { class: 'sec' }, 'Sektoren'));
    const top = f.cleared + 1;
    const from = Math.max(1, top - 3);
    const box = h('div', { class: 'ft-sectors' });
    for (let n = top; n >= from; n--) box.append(this.sectorCard(n));
    this.el.append(box);
    this.el.append(h('div', { class: 'row wrap ft-exp' }, h('small', { class: 'muted' }, 'Expeditionsdauer:'),
      h('div', { class: 'seg' }, ...EXPEDITION_TIMES.map((t) => h('button', { class: t === this.expTime ? 'on' : '', onclick: () => { this.expTime = t; this.invalidate(); } }, `${t / 60} min`)))));
    // reports
    if (f.reports.length) {
      this.el.append(h('h4', { class: 'sec' }, 'Berichte'));
      this.el.append(h('div', { class: 'ft-reports' }, ...f.reports.map((r) => h('div', { class: `ft-rep ${r.won ? 'win' : 'loss'}` },
        h('b', null, `${r.won ? 'Sieg' : 'Rückzug'} · ${r.kind === 'battle' ? 'Gefecht' : 'Expedition'} Sektor ${r.sector}`),
        h('small', null, `${r.killed} Gegner zerstört · ${Object.values(r.lost).reduce((a, n) => a + n, 0)} eigene Verluste${r.reward ? ` · ${r.reward}` : ''}`)))));
    }
    this.el.append(h('details', { class: 'ft-help' }, h('summary', null, 'Wie funktioniert der Kampf?'),
      h('ul', { class: 'small' },
        h('li', null, 'Laser (Energie) – kurze Reichweite, schmelzen Panzerung, scheitern an Schilden.'),
        h('li', null, 'Railguns (kinetisch) – große Reichweite, durchschlagen Schilde, prallen an Panzerung ab.'),
        h('li', null, 'Raketen (explosiv) – Allrounder, werden von Punktverteidigung abgefangen.'),
        h('li', null, 'Schnelle Korvetten schließen rasch auf, Kreuzer halten viel aus. Jedes dritte gesicherte Sektor verbessert ein Bauteil (Mk II–IV).'),
        h('li', null, 'Ein verlorenes Gefecht kostet nur Schiffe – nie Ressourcen, Gebäude oder Fortschritt.'))));
  }

  private designCard(d: Design): HTMLElement {
    const s = this.s;
    const f = s.frontier;
    const tier = tierOf(s, d);
    const u = unitStats(d, tier);
    const n = f.units[d.id] ?? 0;
    const cost = h('span', { class: 'num ft-cost' });
    const mk = (k: number) => h('button', { class: 'btn sm', 'data-n': String(k), disabled: !!f.op, onclick: () => {
      const got = buildUnits(s, d.id, k);
      if (!got) this.app.toast(fleetSize(s) >= hangarCap(s) ? 'Hangar voll.' : 'Nicht genug Ressourcen.', 'warn');
      this.invalidate();
    } }, `+${k}`);
    const b1 = mk(1), b5 = mk(5);
    this.bind(() => {
      const c = unitCost(s, d, 1);
      cost.replaceChildren(resGlyph(c.res, 13), ` ${fmt(c.amt)}`);
      const full = fleetSize(s) >= hangarCap(s);
      const have = s.res[c.res];
      const ok = !!have && have.gte(c.amt) && !full && !f.op;
      b1.disabled = !ok; b5.disabled = !ok;
      cost.classList.toggle('bad', !!have && have.lt(c.amt));
    });
    return h('div', { class: 'card ft-design', 'data-design': d.id },
      h('div', { class: 'row' },
        h('b', null, d.name),
        h('small', { class: 'muted' }, `${CHASSIS[d.chassis].name} · ${WEAPONS[d.weapon].name} · ${DEFENSES[d.defense].name} · Mk ${MK[tier - 1]}`),
        h('span', { class: 'ft-count num', title: 'im Hangar' }, `×${fmtCount(n)}`),
        f.designs.length > 1 && !n && !f.op?.squads.some((q) => q.design === d.id) ? h('button', { class: 'ft-scrap', title: 'Bauplan verwerfen', 'aria-label': `Bauplan ${d.name} verwerfen`, onclick: () => { if (scrapDesign(s, d.id)) this.invalidate(); } }, ico('close', 12)) : null),
      h('div', { class: 'ft-statrow tiny' },
        h('span', null, `Struktur ${Math.round(u.hp)}`), u.shield ? h('span', null, `Schild ${Math.round(u.shield)}`) : null,
        h('span', null, `Schaden ${Math.round(u.dmg)}`), h('span', null, `Reichweite ${u.range}`), h('span', null, `Tempo ${u.speed}`)),
      h('div', { class: 'row ft-buy' }, h('small', { class: 'muted' }, 'je Schiff'), cost, h('span', { class: 'sp' }), b1, b5));
  }

  private editor(): HTMLElement {
    const s = this.s;
    const dr = this.draft;
    const pick = <T extends string>(label: string, defs: Record<T, { name: string; desc: string }>, cur: T, set: (v: T) => void) =>
      h('div', { class: 'ft-pick' }, h('small', { class: 'muted' }, label), h('div', { class: 'seg' }, ...(Object.keys(defs) as T[]).map((k) => h('button', { class: k === cur ? 'on' : '', title: defs[k].desc, onclick: () => { set(k); this.invalidate(); } }, defs[k].name))),
        h('small', { class: 'tiny muted' }, defs[cur].desc));
    const preview: Design = { id: 'x', name: '', ...dr };
    const u = unitStats(preview, tierOf(s, preview));
    const c = unitCost(s, preview, 1);
    return h('div', { class: 'card ft-editor' },
      h('b', null, 'Neuer Bauplan'),
      pick('Rumpf', CHASSIS, dr.chassis, (v) => { dr.chassis = v; }),
      pick('Waffe', WEAPONS, dr.weapon, (v) => { dr.weapon = v; }),
      pick('Verteidigung', DEFENSES, dr.defense, (v) => { dr.defense = v; }),
      h('small', { class: 'tiny' }, `Struktur ${Math.round(u.hp)}${u.shield ? ` · Schild ${Math.round(u.shield)}` : ''} · Schaden ${Math.round(u.dmg)} · Reichweite ${u.range} · Kosten ${fmt(c.amt)} ${RES_BY_ID[c.res]?.name ?? ''}`),
      h('div', { class: 'row' },
        h('button', { class: 'btn sm ghost', onclick: () => { this.editing = false; this.invalidate(); } }, 'Abbrechen'),
        h('button', { class: 'btn sm primary ft-save', onclick: () => {
          const name = `${CHASSIS[dr.chassis].name.slice(0, 4)}-${WEAPONS[dr.weapon].name.slice(0, 3)}-${DEFENSES[dr.defense].name.slice(0, 3)}`;
          if (addDesign(s, { name, ...dr })) this.app.toast(`Bauplan „${name}“ angelegt.`, 'good');
          this.editing = false; this.invalidate();
        } }, 'Anlegen')));
  }

  private sectorCard(n: number): HTMLElement {
    const s = this.s;
    const f = s.frontier;
    const sec = sector(s.seed, n);
    const fresh = n > f.cleared;
    const p = predict(s, n);
    const chk = canLaunch(s, n);
    const risk = p.chance >= 0.8 ? 'gut' : p.chance >= 0.5 ? 'unsicher' : 'schlecht';
    const go = async (kind: 'battle' | 'expedition') => {
      const pe = kind === 'battle' ? p.chance : predict(s, n).chance;
      if (kind === 'battle' && pe < 0.6) {
        const ok = await confirmModal(`Riskantes Gefecht in Sektor ${n}`, [
          h('p', null, `Die Simulation sagt eine Siegchance von etwa ${Math.round(pe * 100)} % voraus.`),
          h('p', { class: 'small' }, 'Bei einer Niederlage gehen Schiffe verloren, die Überlebenden kehren zurück. Ressourcen, Gebäude und dein Fortschritt bleiben in jedem Fall unberührt.')], 'Trotzdem starten');
        if (!ok) return;
      }
      const op = launch(s, kind, n, this.expTime);
      if (!op) return;
      this.app.toast(kind === 'battle' ? `Flotte startet in Sektor ${n} – Dauer ${fmtTime(op.end - op.start)}.` : `Expedition nach Sektor ${n} – zurück in ${fmtTime(op.end - op.start)}.`, 'info');
      void this.game.save('frontier');
      this.invalidate();
      if (kind === 'battle') void this.app.battle.show(op);
    };
    const rewardMin = Math.round(rewardSeconds(s, { kind: 'battle', sector: n, start: 0, end: 0, squads: [], tiers: [], formation: 'line', seed: 0, result: { won: true, ticks: 0, stacks: [], frames: [] } }) / 60);
    return h('div', { class: `card ft-sector${fresh ? ' fresh' : ''}`, 'data-sector': String(n) },
      h('div', { class: 'row' }, h('b', null, `${n}. ${sec.name}`), h('small', { class: 'muted' }, sec.trait), fresh ? h('em', { class: 'tag' }, 'neu') : h('em', { class: 'tag ok' }, 'gesichert')),
      h('div', { class: 'ft-threat tiny' },
        h('span', null, `Bedrohung ${fmtCount(Math.round(sec.threat))}`),
        h('span', null, `Deine Flotte ${fmtCount(Math.round(p.mine))}`),
        h('span', { class: `ft-risk ${risk}` }, p.mine ? `Siegchance ${Math.round(p.chance * 100)} %` : 'keine Schiffe')),
      h('small', { class: 'tiny muted' }, `Gegner: ${sec.stacks.map((x) => `${x.n}× ${x.design.name} Mk ${MK[x.tier - 1]}`).join(', ')}`),
      h('small', { class: 'tiny' }, `Beute bei Sieg: ≈ ${rewardMin} min Produktion${fresh && n % 3 === 0 ? ' + Bauteil-Verbesserung' : ''}${fresh ? ' (Erstsicherung)' : ''}`),
      h('div', { class: 'row ft-go' },
        h('button', { class: 'btn sm primary', 'data-go': 'battle', disabled: !chk.ok, title: chk.ok ? '' : chk.why, onclick: () => void go('battle') }, ico('fleet', 14), ' Gefecht'),
        h('button', { class: 'btn sm', 'data-go': 'expedition', disabled: !chk.ok, title: chk.ok ? '' : chk.why, onclick: () => void go('expedition') }, ico('expansion', 14), ` Expedition ${this.expTime / 60} min`),
        chk.ok ? null : h('small', { class: 'tiny muted' }, chk.why)));
  }
}
