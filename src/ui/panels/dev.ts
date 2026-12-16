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
  buildProfile, completeChallenges, completeProjects, grantArtifacts, grantBuildings, grantPrestige, markTest, modifyResource, PROFILES,
  resetSubsystem, scaleAllResources, setEra, unlockAchievements, unlockTechs, type ProfileId, type ResOp, type Subsystem,
} from '../../dev/tools';
import { getMods, markDirty } from '../../engine/modifiers';
import { eraRequirements } from '../../engine/progression';
import { tick } from '../../engine/sim';
import { deserialize, serialize, validateState } from '../../save/serialize';
import { fmt, fmtTime, h, seg, setText } from '../dom';
import { confirmModal } from '../modal';
import { Panel } from '../panel';

type Tab = 'res' | 'unlock' | 'time' | 'diag' | 'profiles';

export class DevPanel extends Panel {
  id = 'dev';
  title = 'Entwicklerwerkzeuge';
  icon = '🛠';
  override wide = true;
  private tab: Tab = 'res';
  private res = 'energy';
  private busy = '';

  override visible(): boolean { return false; } // reached via settings only

  override structure(): string { return `${this.tab}|${this.res}|${this.busy}|${this.s.era}|${this.s.meta.isTest}`; }

  build(): void {
    const s = this.s;
    this.el.append(h('div', { class: 'card warn-card' }, h('b', null, '⚠ Entwicklerwerkzeuge'),
      h('p', { class: 'small' }, 'Jede Manipulation legt vorher automatisch einen Wiederherstellungspunkt an und markiert den Spielstand dauerhaft als Testprofil. Für gefahrloses Testen den Testslot verwenden (Einstellungen → Spielstände).'),
      s.meta.isTest ? h('p', { class: 'small warn' }, `Dieser Stand ist ein Testprofil: ${s.meta.testReason}`) : null));
    this.el.append(seg<Tab>([['res', 'Ressourcen'], ['unlock', 'Freischalten'], ['time', 'Zeit'], ['diag', 'Diagnose'], ['profiles', 'Testprofile']], this.tab, (v) => { this.tab = v; this.invalidate(); }));
    if (this.busy) this.el.append(h('p', { class: 'warn' }, this.busy));
    if (this.tab === 'res') this.resTab();
    else if (this.tab === 'unlock') this.unlockTab();
    else if (this.tab === 'time') this.timeTab();
    else if (this.tab === 'diag') this.diagTab();
    else this.profilesTab();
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
      ...RESOURCES.map((r) => h('option', { value: r.id, selected: r.id === this.res }, `${r.icon} ${r.name}${r.meta ? ' (Meta)' : ''}`)));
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
    const pause = this.btn(g.paused ? '▶ Fortsetzen' : '⏸ Pausieren', () => { g.paused = !g.paused; this.invalidate(); }, g.paused ? 'primary' : 'ghost');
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
