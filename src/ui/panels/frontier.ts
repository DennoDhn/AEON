/**
 * Frontier Operations panel (optional PvE mode, from era 5).
 * Hangar & designs → formation → sectors (threat, predicted chance, warning)
 * → running operation (watch / time left) → reports.
 */
import {
  ABILITIES, BOSS_EVERY, CHASSIS, COMMANDERS, DEFENSES, EXPEDITION_TIMES, FACTIONS, FORMATIONS, FRONTIER_ERA, OP_NAMES, POWER_PRESETS, TARGETS, WEAPONS, addDesign, buildUnits, canLaunch,
  chassisUnlocked, commanderUnlocked, fleetSize, frontierUnlocked, hangarCap, launch, patrolDef, predict, rewardSeconds, scrapDesign, sector, shipsUnlocked, tierOf, unitCost, unitStats,
  type ChassisId, type CmdAbility, type CommanderId, type DefenseId, type Design, type Formation, type OpKind, type Operation, type TargetPrio, type WeaponId,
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
  private draft: { chassis: ChassisId; weapon: WeaponId; defense: DefenseId } = { chassis: 'drone', weapon: 'missiles', defense: 'armor' };
  private editing = false;
  private expTime = EXPEDITION_TIMES[0]!;

  override visible(): boolean { return frontierUnlocked(this.s); }
  override badge(): boolean { const op = this.s.frontier.op; return !op && fleetSize(this.s) > 0 && this.s.frontier.reports.length === 0; }

  override structure(): string {
    const f = this.s.frontier;
    return [frontierUnlocked(this.s), shipsUnlocked(this.s), f.patrol, f.commander, JSON.stringify(f.orders), f.designs.map((d) => d.id).join(','), Object.entries(f.units).map(([k, v]) => `${k}${v}`).join(','), f.formation, f.cleared, f.op ? `${f.op.kind}${f.op.sector}${f.op.start}` : '-', f.reports.length ? f.reports[0]!.t : 0, JSON.stringify(f.tier), this.editing, this.expTime].join('|');
  }

  build(): void {
    const s = this.s;
    const f = s.frontier;
    if (!frontierUnlocked(s)) {
      this.el.append(h('p', { class: 'muted' }, 'Frontier Operations öffnen sich ab Zeitalter 3 mit Drohnenpatrouillen.'));
      return;
    }
    const ships = shipsUnlocked(s);
    // intro / status
    const cap = hangarCap(s);
    this.el.append(h('div', { class: 'ft-head' },
      h('p', { class: 'small' }, 'Optionaler Einsatzmodus: Baue Schiffe aus Bauteilen, wähle eine Formation und sichere Sektoren am Rand deines Reichs. Kosten und Beute werden in Minuten deiner eigenen Produktion gemessen – die Wirtschaft bleibt der Kern des Spiels.'),
      h('div', { class: 'ft-stats' },
        h('span', null, h('b', { class: 'num' }, `${fmtCount(fleetSize(s))}/${fmtCount(cap)}`), h('small', null, 'Hangar')),
        h('span', null, h('b', { class: 'num' }, ships ? String(f.cleared) : String(f.patrol)), h('small', null, ships ? 'Sektoren gesichert' : 'Patrouillen')),
        h('span', null, h('b', { class: 'num' }, `${f.wins}:${f.losses}`), h('small', null, 'Siege : Rückzüge')))));
    // running operation
    if (f.op) {
      const op = f.op;
      const bar = h('i');
      const left = h('span', { class: 'num' });
      this.el.append(h('div', { class: 'card ft-op' },
        h('div', { class: 'row' }, ico(op.kind === 'expedition' ? 'expansion' : 'fleet', 18), h('b', null, `${OP_NAMES[op.kind]} läuft · ${op.kind === 'patrol' ? `Patrouille ${op.sector}` : `Sektor ${op.sector} ${sector(s.seed, op.sector).name}`}`)),
        h('div', { class: 'mmeta' }, h('span', { class: 'mbar' }, bar), left),
        h('p', { class: 'tiny muted' }, `${op.squads.reduce((a, q) => a + q.n, 0)} Einheiten im Einsatz. ${op.kind === 'expedition' ? 'Das Ergebnis steht fest, sobald die Zeit abläuft – auch wenn du das Spiel schließt.' : 'Ohne Eingriff führt deine Doktrin das Gefecht (auch offline). In der Gefechtsansicht kannst du live Befehle geben.'}`),
        h('button', { class: 'btn primary ft-watch', onclick: () => this.app.battle.show(op) }, ico('play', 16), op.kind === 'expedition' ? ' Einsatz ansehen' : ' Gefecht führen')));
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
    // command doctrine (Frontier 2.0)
    this.el.append(h('h4', { class: 'sec' }, 'Kommando'));
    this.el.append(this.command());
    // formation
    this.el.append(h('h4', { class: 'sec' }, 'Formation'));
    this.el.append(h('div', { class: 'ft-form' }, ...(Object.keys(FORMATIONS) as Formation[]).map((k) => h('button', {
      class: `ft-fbtn${f.formation === k ? ' on' : ''}`, 'data-f': k, disabled: !!f.op,
      onclick: () => { f.formation = k; this.invalidate(); },
    }, h('b', null, FORMATIONS[k].name), h('small', null, FORMATIONS[k].desc)))));
    // drone patrols (from era 3)
    this.el.append(h('h4', { class: 'sec' }, 'Drohnenpatrouillen'));
    const pbox = h('div', { class: 'ft-sectors' });
    for (let n = f.patrol + 1; n >= Math.max(1, f.patrol - 1); n--) pbox.append(this.patrolCard(n));
    this.el.append(pbox);
    // sectors
    this.el.append(h('h4', { class: 'sec' }, 'Sektoren'));
    if (!ships) {
      this.el.append(h('p', { class: 'small muted ft-locked' }, `Korvetten, Fregatten, Kreuzer und die Sektoren am Rand deines Reichs öffnen sich ab Zeitalter ${FRONTIER_ERA}.`));
    } else {
      const top = f.cleared + 1;
      const from = Math.max(1, top - 3);
      const box = h('div', { class: 'ft-sectors' });
      for (let n = top; n >= from; n--) box.append(this.sectorCard(n));
      this.el.append(box);
      this.el.append(h('div', { class: 'row wrap ft-exp' }, h('small', { class: 'muted' }, 'Expeditionsdauer:'),
        h('div', { class: 'seg' }, ...EXPEDITION_TIMES.map((t) => h('button', { class: t === this.expTime ? 'on' : '', onclick: () => { this.expTime = t; this.invalidate(); } }, `${t / 60} min`)))));
    }
    // reports
    if (f.reports.length) {
      this.el.append(h('h4', { class: 'sec' }, 'Berichte'));
      this.el.append(h('div', { class: 'ft-reports' }, ...f.reports.map((r) => h('div', { class: `ft-rep ${r.won ? 'win' : 'loss'}` },
        h('b', null, `${r.won ? 'Sieg' : 'Rückzug'} · ${OP_NAMES[r.kind] ?? r.kind}${r.boss ? ' (Flaggschiff)' : ''} ${r.kind === 'patrol' ? r.sector : `Sektor ${r.sector}`}`),
        h('small', null, `${r.killed} Gegner zerstört · ${Object.values(r.lost).reduce((a, n) => a + n, 0)} eigene Verluste${r.reward ? ` · ${r.reward}` : ''}`)))));
    }
    this.el.append(h('details', { class: 'ft-help' }, h('summary', null, 'Wie funktioniert der Kampf?'),
      h('ul', { class: 'small' },
        h('li', null, 'Laser (Energie) – kurze Reichweite, schmelzen Panzerung, scheitern an Schilden.'),
        h('li', null, 'Railguns (kinetisch) – große Reichweite, durchschlagen Schilde, prallen an Panzerung ab.'),
        h('li', null, 'Raketen (explosiv) – Allrounder, werden von Punktverteidigung abgefangen.'),
        h('li', null, 'Schnelle Korvetten schließen rasch auf, Kreuzer halten viel aus. Jedes dritte gesicherte Sektor verbessert ein Bauteil (Mk II–IV).'),
        h('li', null, 'Energieverteilung: Waffen erhöhen den Schaden, Schilde senken erlittenen Schaden, Triebwerke beschleunigen Anflug und Rückzug.'),
        h('li', null, 'Fähigkeiten haben eine Abklingzeit. Automatisch setzt die Doktrin sie ein (auch offline); in der Gefechtsansicht kannst du sie selbst auslösen.'),
        h('li', null, `Fraktionen haben eigene Taktiken; jeder ${BOSS_EVERY}. Sektor wird von einem Flaggschiff bewacht.`),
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
    const unlocked = chassisUnlocked(s, d.chassis);
    this.bind(() => {
      const c = unitCost(s, d, 1);
      cost.replaceChildren(resGlyph(c.res, 13), ` ${fmt(c.amt)}`);
      const full = fleetSize(s) >= hangarCap(s);
      const have = s.res[c.res];
      const ok = unlocked && !!have && have.gte(c.amt) && !full && !f.op;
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
      unlocked ? h('div', { class: 'row ft-buy' }, h('small', { class: 'muted' }, 'je Einheit'), cost, h('span', { class: 'sp' }), b1, b5)
        : h('small', { class: 'tiny muted' }, `${CHASSIS[d.chassis].name}: ab Zeitalter ${CHASSIS[d.chassis].era}`));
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
      pick('Rumpf', Object.fromEntries((Object.keys(CHASSIS) as ChassisId[]).filter((c) => chassisUnlocked(s, c)).map((c) => [c, CHASSIS[c]])) as unknown as Record<ChassisId, { name: string; desc: string }>, chassisUnlocked(s, dr.chassis) ? dr.chassis : 'drone', (v) => { dr.chassis = v; }),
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
    const go = async (kind: OpKind) => {
      const pe = kind === 'battle' ? p.chance : predict(s, n).chance;
      if (kind === 'battle' && pe < 0.6) {
        const ok = await confirmModal(`Riskantes Gefecht in Sektor ${n}`, [
          h('p', null, `Die Simulation sagt eine Siegchance von etwa ${Math.round(pe * 100)} % voraus.`),
          h('p', { class: 'small' }, 'Bei einer Niederlage gehen Schiffe verloren, die Überlebenden kehren zurück. Ressourcen, Gebäude und dein Fortschritt bleiben in jedem Fall unberührt.')], 'Trotzdem starten');
        if (!ok) return;
      }
      this.start(kind, n);
    };
    const rewardMin = Math.round(rewardSeconds(s, { kind: 'battle', sector: n, start: 0, end: 0, squads: [], tiers: [], formation: 'line', seed: 0, result: { won: true, ticks: 0, stacks: [], frames: [] } }) / 60);
    return h('div', { class: `card ft-sector${fresh ? ' fresh' : ''}`, 'data-sector': String(n) },
      h('div', { class: 'row' }, h('b', null, `${n}. ${sec.name}`), h('small', { class: 'muted' }, `${FACTIONS[sec.faction].name} · ${sec.trait}`), sec.boss ? h('em', { class: 'tag boss' }, 'Flaggschiff') : null, fresh ? h('em', { class: 'tag' }, 'neu') : h('em', { class: 'tag ok' }, 'gesichert')),
      h('small', { class: 'tiny muted' }, FACTIONS[sec.faction].tactic),
      h('div', { class: 'ft-threat tiny' },
        h('span', null, `Bedrohung ${fmtCount(Math.round(sec.threat))}`),
        h('span', null, `Deine Flotte ${fmtCount(Math.round(p.mine))}`),
        h('span', { class: `ft-risk ${risk}` }, p.mine ? `Siegchance ${Math.round(p.chance * 100)} %` : 'keine Schiffe')),
      h('small', { class: 'tiny muted' }, `Gegner: ${sec.stacks.map((x) => `${x.n}× ${x.design.name} Mk ${MK[x.tier - 1]}`).join(', ')}`),
      h('small', { class: 'tiny' }, `Beute bei Sieg: ≈ ${rewardMin} min Produktion${fresh && n % 3 === 0 ? ' + Bauteil-Verbesserung' : ''}${fresh ? ' (Erstsicherung)' : ''}`),
      h('div', { class: 'row ft-go' },
        h('button', { class: 'btn sm primary', 'data-go': 'battle', disabled: !chk.ok, title: chk.ok ? '' : chk.why, onclick: () => void go('battle') }, ico('fleet', 14), ' Gefecht'),
        h('button', { class: 'btn sm', 'data-go': 'expedition', disabled: !chk.ok, title: chk.ok ? '' : chk.why, onclick: () => void go('expedition') }, ico('expansion', 14), ` Expedition ${this.expTime / 60} min`),
        !fresh ? h('button', { class: 'btn sm', 'data-go': 'raid', disabled: !canLaunch(s, n, 'raid').ok, title: 'Überfall: 90 s, verstärkter Gegner; Beute nach zerstörtem Anteil, wiederholbar.', onclick: () => void go('raid') }, ico('target', 14), ' Überfall') : null,
        chk.ok ? null : h('small', { class: 'tiny muted' }, chk.why)));
  }

  private start(kind: OpKind, n: number): void {
    const s = this.s;
    const op = launch(s, kind, n, this.expTime);
    if (!op) { this.app.toast(canLaunch(s, n, kind).ok ? 'Start nicht möglich.' : (canLaunch(s, n, kind) as { why: string }).why, 'warn'); return; }
    this.app.toast(kind === 'expedition' ? `Expedition nach Sektor ${n} – zurück in ${fmtTime(op.end - op.start)}.` : `${OP_NAMES[kind]} startet – Dauer ${fmtTime(op.end - op.start)}.`, 'info');
    void this.game.save('frontier');
    this.invalidate();
    if (kind !== 'expedition') void this.app.battle.show(op as Operation);
  }

  private command(): HTMLElement {
    const s = this.s;
    const f = s.frontier;
    const o = f.orders;
    const lock = !!f.op;
    const segOf = <T extends string>(cls: string, opts: [T, string, string][], cur: T, set: (v: T) => void) =>
      h('div', { class: `seg ${cls}` }, ...opts.map(([v, label, title]) => h('button', { class: v === cur ? 'on' : '', title, disabled: lock, 'data-v': v, onclick: () => { set(v); this.invalidate(); } }, label)));
    const cmdrs = (Object.keys(COMMANDERS) as CommanderId[]).map((k) => {
      const c = COMMANDERS[k];
      const ok = commanderUnlocked(s, k);
      return h('button', { class: `ft-cmdr${f.commander === k ? ' on' : ''}`, disabled: lock || !ok, 'data-c': k, onclick: () => { f.commander = k; this.invalidate(); } },
        h('b', null, c.name), h('small', null, ok ? `${c.title}: ${c.desc}` : `Ab ${c.unlock} gesicherten Sektoren`));
    });
    const presetId = POWER_PRESETS.find((p) => p.p.w === o.power.w && p.p.s === o.power.s && p.p.e === o.power.e)?.id ?? 'bal';
    return h('div', { class: 'card ft-cmd' },
      h('div', { class: 'ft-cmdrs' }, ...cmdrs),
      h('small', { class: 'muted' }, 'Energieverteilung'),
      segOf('ft-power', POWER_PRESETS.map((p) => [p.id, p.name, p.desc] as [string, string, string]), presetId, (v) => { o.power = { ...POWER_PRESETS.find((p) => p.id === v)!.p }; }),
      h('small', { class: 'muted' }, 'Zielpriorität'),
      segOf<TargetPrio>('ft-target', (Object.keys(TARGETS) as TargetPrio[]).map((k) => [k, TARGETS[k].name, TARGETS[k].desc]), o.target, (v) => { o.target = v; }),
      h('small', { class: 'muted' }, 'Rückzug, wenn die Flotte unter … fällt'),
      segOf<string>('ft-retreat', [['0', 'Nie', 'Kämpft bis zum Ende.'], ['25', '25 %', 'Rückzug bei unter 25 % Struktur.'], ['50', '50 %', 'Rückzug bei unter 50 % Struktur – schont Schiffe, kostet Siege.']], String(o.retreat), (v) => { o.retreat = Number(v); }),
      h('small', { class: 'muted' }, 'Kommandofähigkeit'),
      segOf<CmdAbility>('ft-ability', (Object.keys(ABILITIES) as CmdAbility[]).map((k) => [k, ABILITIES[k].name, `${ABILITIES[k].desc} Abklingzeit ${ABILITIES[k].cd} s.`]), o.ability, (v) => { o.ability = v; }),
      h('label', { class: 'row ft-auto small' }, h('input', { type: 'checkbox', checked: o.autoAbility, disabled: lock, onchange: (e: Event) => { o.autoAbility = (e.target as HTMLInputElement).checked; this.invalidate(); } }),
        ' Fähigkeit automatisch einsetzen (Doktrin – gilt auch offline)'),
      lock ? h('small', { class: 'tiny muted' }, 'Während eines Einsatzes befiehlst du live in der Gefechtsansicht.') : null);
  }

  private patrolCard(n: number): HTMLElement {
    const s = this.s;
    const f = s.frontier;
    const def = patrolDef(s.seed, n);
    const fresh = n > f.patrol;
    const drones = f.designs.filter((d) => d.chassis === 'drone').reduce((a, d) => a + (f.units[d.id] ?? 0), 0);
    const p = predict(s, n, 'patrol');
    const ok = !f.op && drones > 0 && n <= f.patrol + 1;
    const mk = { kind: 'patrol' as const, sector: n, start: 0, end: 0, squads: [], tiers: [], formation: 'line' as const, seed: 0, result: { won: true, ticks: 0, stacks: [], frames: [] } };
    const rewardMin = Math.max(1, Math.round(rewardSeconds(s, mk) / 60));
    return h('div', { class: `card ft-sector ft-patrol${fresh ? ' fresh' : ''}`, 'data-patrol': String(n) },
      h('div', { class: 'row' }, h('b', null, def.name), h('small', { class: 'muted' }, def.trait), fresh ? h('em', { class: 'tag' }, 'neu') : h('em', { class: 'tag ok' }, 'gesichert')),
      h('small', { class: 'tiny muted' }, `Gegner: ${def.stacks.map((x) => `${x.n}× ${x.design.name}`).join(', ')} · Bedrohung ${fmtCount(Math.round(def.threat))}`),
      h('small', { class: 'tiny' }, `${drones ? `Siegchance ${Math.round(p.chance * 100)} % · ` : ''}Beute ≈ ${rewardMin} min Produktion`),
      h('div', { class: 'row ft-go' },
        h('button', { class: 'btn sm primary', 'data-go': 'patrol', disabled: !ok, onclick: () => this.start('patrol', n) }, ico('fleet', 14), ' Drohnen starten'),
        !drones ? h('small', { class: 'tiny muted' }, 'Baue zuerst Drohnen (Bauplan „Wespe“).') : null));
  }
}
