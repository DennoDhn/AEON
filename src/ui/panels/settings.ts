import type { Notation } from '../../core/bignum';
import { Big } from '../../core/bignum';
import { exportSave, importSave } from '../../save/serialize';
import { SLOTS, storage, type BackupRecord, type SlotId, type SlotRecord } from '../../save/storage';
import { deserialize } from '../../save/serialize';
import { fmt, fmtTime, h, seg, toggle } from '../dom';
import { confirmModal, modal } from '../modal';
import { Panel } from '../panel';
import { prefs, savePrefs, type Quality } from '../prefs';

const SLOT_NAMES: Record<SlotId, string> = { main: 'Hauptspielstand', slot2: 'Spielstand 2', slot3: 'Spielstand 3', test: 'Testslot' };

export class SettingsPanel extends Panel {
  id = 'settings';
  title = 'Einstellungen';
  icon = 'settings';
  override wide = true;
  private slots: SlotRecord[] = [];
  private backups: BackupRecord[] = [];
  private loaded = false;
  private versionTaps = 0;

  override structure(): string { return `${this.loaded}|${this.slots.length}|${this.backups.length}|${this.game.slot}|${prefs.devUnlocked}`; }

  override onShow(): void {
    this.loaded = false;
    void this.reload();
    this.invalidate();
  }

  private async reload(): Promise<void> {
    const st = await storage();
    this.slots = await st.listSlots();
    this.backups = (await st.listBackups()).sort((a, b) => b.savedAt - a.savedAt);
    this.loaded = true;
    this.invalidate();
  }

  build(): void {
    this.display();
    this.graphics();
    this.audioSection();
    this.saves();
    this.about();
  }

  private section(title: string, ...rows: (Node | null)[]): void {
    this.el.append(h('div', { class: 'section-title' }, title), h('div', { class: 'card settings' }, ...rows));
  }
  private row(label: string, ctl: Node, hint = ''): HTMLElement {
    return h('div', { class: 'srow' }, h('div', null, h('div', null, label), hint ? h('small', { class: 'muted' }, hint) : null), ctl);
  }

  private display(): void {
    this.section('Anzeige',
      this.row('Zahlenformat', seg<Notation>([['compact', '1.2 Mrd'], ['letters', '1.2 aa'], ['scientific', '1.2e9'], ['engineering', '1.2e9 (3er)']], prefs.notation, (v) => { prefs.notation = v; savePrefs(); }), `Beispiel: ${fmt(Big.fromNumber(1234567890))}`),
      this.row('Prestige bestätigen', toggle(prefs.confirmPrestige, (v) => { prefs.confirmPrestige = v; savePrefs(); }), 'Sicherheitsabfrage vor jedem Reset'),
      this.row('Schwebende Zahlen', toggle(prefs.floaters, (v) => { prefs.floaters = v; savePrefs(); }), 'Zeigt Impulsgewinne als Animation'),
      this.row('Reduzierte Bewegung', toggle(prefs.reducedMotion, (v) => { prefs.reducedMotion = v; savePrefs(); }), 'Weniger Kamerabewegung, keine Blitze'),
      this.row('Filmsequenzen', seg<'full' | 'short' | 'off'>([['full', 'Voll'], ['short', 'Kurz'], ['off', 'Aus']], prefs.sequences, (v) => { prefs.sequences = v; savePrefs(); }), 'Zeitalter, Durchbrüche, Megaprojekte, Prestige – jederzeit überspringbar (Esc)'),
      this.row('Ansicht', seg<'auto' | 'simple' | 'expert'>([['auto', 'Automatisch'], ['simple', 'Einsteiger'], ['expert', 'Experte']], prefs.uiMode, (v) => { prefs.uiMode = v; savePrefs(); this.app.applyUiMode(); }), 'Einsteiger blendet Spezialisierung, Verlagern und die Multiplikator-Tabelle aus. Automatisch: Einsteiger bis Zeitalter 3 oder zum ersten Prestige.'),
      this.row('Berater', toggle(prefs.advisor, (v) => { prefs.advisor = v; savePrefs(); }), 'Hinweise aus deinem aktuellen Spielstand; aus = nur das Zeitalterziel'));
  }

  private graphics(): void {
    const res = h('input', { type: 'range', min: '0.5', max: '1', step: '0.05', value: String(prefs.resolution) });
    res.addEventListener('change', () => { prefs.resolution = Number(res.value); savePrefs(); });
    this.section('Grafik',
      this.row('Weltdarstellung', seg<'auto' | '2d'>([['auto', '3D (wenn möglich)'], ['2d', '2D-Karte']], prefs.renderer, (v) => { prefs.renderer = v; savePrefs(); this.app.toast('Wird nach dem Neuladen der Seite wirksam.', 'info'); }), this.app.world?.kind === '2d' ? `Aktiv: 2D-Karte${(this.app.world as unknown as { reason?: string }).reason ? ` – ${(this.app.world as unknown as { reason?: string }).reason}` : ''}` : 'Die 2D-Karte läuft auf jedem Gerät und spart Akku'),
      this.row('Qualität', seg<Quality>([['auto', 'Auto'], ['eco', 'Eco'], ['low', 'Niedrig'], ['medium', 'Mittel'], ['high', 'Hoch'], ['ultra', 'Ultra'], ['cinematic', 'Kino']], prefs.quality, (v) => { prefs.quality = v; savePrefs(); this.app.world?.setQuality(v); }), 'Auto passt sich an die gemessene Bildrate an'),
      this.row('Auflösung', res, 'Renderauflösung relativ zum Bildschirm'),
      this.row('Bildraten-Limit', seg<number>([[30, '30'], [60, '60'], [0, 'Max']], prefs.fpsCap, (v) => { prefs.fpsCap = v as 0 | 30 | 60; savePrefs(); })),
      this.row('Energiesparmodus', toggle(prefs.powerSave, (v) => { prefs.powerSave = v; savePrefs(); }), '30 FPS, keine Nachbearbeitung, weniger Partikel'));
  }

  private audioSection(): void {
    const slider = (key: keyof typeof prefs.vol) => {
      const i = h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(prefs.vol[key]) });
      i.addEventListener('input', () => { prefs.vol[key] = Number(i.value); savePrefs(); this.app.audio.applyVolumes(); });
      return i;
    };
    this.section('Audio',
      this.row('Stumm', toggle(prefs.muted, (v) => { prefs.muted = v; savePrefs(); this.app.audio.applyVolumes(); }), `Status: ${this.app.audio.state()}`),
      this.row('Gesamt', slider('master')), this.row('Musik', slider('music')), this.row('Atmosphäre', slider('ambient')),
      this.row('Oberfläche', slider('ui')), this.row('Effekte', slider('sfx')));
  }

  private saves(): void {
    const g = this.game;
    const slotRows: Node[] = [];
    for (const id of SLOTS) {
      const rec = this.slots.find((r) => r.slot === id);
      const cur = g.slot === id;
      slotRows.push(h('div', { class: `srow${cur ? ' current' : ''}` },
        h('div', null, h('div', null, `${SLOT_NAMES[id]}${cur ? ' (aktiv)' : ''}`, rec?.isTest || id === 'test' ? h('span', { class: 'pill warn' }, 'Test') : null),
          h('small', { class: 'muted' }, rec ? `Zeitalter ${rec.era} · ${fmtTime(rec.played)} gespielt · ${new Date(rec.savedAt).toLocaleString()}` : 'leer')),
        h('div', { class: 'row', style: 'gap:4px' },
          cur ? h('button', { class: 'btn small primary', onclick: () => void g.save('manual') }, 'Speichern')
            : h('button', { class: 'btn small', onclick: () => void this.switchSlot(id) }, rec ? 'Laden' : 'Neu beginnen'),
          rec && !cur ? h('button', { class: 'btn small danger', onclick: () => void this.deleteSlot(id) }, 'Löschen') : null)));
    }
    this.section('Spielstände', ...slotRows,
      h('div', { class: 'row wrap', style: 'gap:6px;margin-top:8px' },
        h('button', { class: 'btn', onclick: () => void this.export() }, 'Exportieren'),
        h('button', { class: 'btn', onclick: () => void this.import() }, 'Importieren'),
        h('button', { class: 'btn', onclick: () => void g.backup('Manuelle Sicherung').then(() => { g.toast('Wiederherstellungspunkt angelegt', 'good'); void this.reload(); }) }, 'Sicherung anlegen'),
        h('button', { class: 'btn danger', onclick: () => void this.hardReset() }, 'Neues Spiel')));
    const list = this.backups.filter((b) => b.slot === g.slot).slice(0, 12);
    this.section('Wiederherstellungspunkte', ...(list.length ? list.map((b) => h('div', { class: 'srow' },
      h('div', null, h('div', null, b.reason), h('small', { class: 'muted' }, `${new Date(b.savedAt).toLocaleString()} · ${(b.data.length / 1024).toFixed(1)} KB`)),
      h('button', { class: 'btn small', onclick: () => void this.restore(b) }, 'Wiederherstellen'))) : [h('p', { class: 'muted small' }, this.loaded ? 'Noch keine Sicherungen für diesen Slot.' : 'Lade …')]));
  }

  private about(): void {
    const ver = h('span', { class: 'muted small', onclick: () => {
      if (++this.versionTaps >= 7 && !prefs.devUnlocked) { prefs.devUnlocked = true; savePrefs(); this.game.toast('Entwicklerwerkzeuge freigeschaltet', 'info'); this.invalidate(); }
    } }, `Version ${__APP_VERSION__} · Speicherformat v${this.s.version} · Speicher: ${this.game.diag.backend}`);
    this.section('Über AEON',
      h('p', { class: 'small' }, 'AEON – Beyond Infinity. Von Nichts. Über alles hinaus. Ein Inkrementalspiel ohne Werbung, ohne Käufe, vollständig offline spielbar.'),
      ver,
      h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn ghost tiny', style: 'opacity:.55', onclick: () => {
        if (!prefs.devUnlocked) { prefs.devUnlocked = true; savePrefs(); }
        this.app.open('dev');
      } }, 'Entwicklerwerkzeuge')));
  }

  private async switchSlot(id: SlotId): Promise<void> {
    await this.game.save('switch');
    this.game.slot = id;
    await this.game.loadSlot(id, true);
    if (id === 'test' && !this.game.state.meta.isTest) this.game.markTest('Testslot');
    this.app.toast(`${SLOT_NAMES[id]} geladen`, 'good');
    await this.game.save('switch');
    void this.reload();
  }

  private async deleteSlot(id: SlotId): Promise<void> {
    if (!(await confirmModal(`${SLOT_NAMES[id]} löschen?`, [h('p', null, 'Der Spielstand wird endgültig gelöscht. Wiederherstellungspunkte bleiben erhalten.')], 'Löschen', true))) return;
    const st = await storage();
    const rec = await st.getSlot(id);
    if (rec) await st.addBackup({ slot: id, data: rec.data, savedAt: Date.now(), reason: 'Vor dem Löschen' });
    await st.deleteSlot(id);
    try { localStorage.removeItem(`aeon.rescue.${id}`); } catch { /* ignore */ }
    void this.reload();
  }

  private async export(): Promise<void> {
    const text = exportSave(this.s);
    const ta = h('textarea', { class: 'export', readonly: true, rows: 6 }, text);
    let copied = false;
    try { await navigator.clipboard.writeText(text); copied = true; } catch { /* ignore */ }
    const dl = h('button', { class: 'btn small', onclick: () => {
      const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: `aeon-${new Date().toISOString().slice(0, 10)}.txt` });
      a.click();
    } }, 'Als Datei herunterladen');
    await modal('Spielstand exportieren', [h('p', { class: 'small' }, copied ? '✓ In die Zwischenablage kopiert.' : 'Kopiere den Text:'), ta, dl]);
  }

  private async import(): Promise<void> {
    const ta = h('textarea', { class: 'export', rows: 6, placeholder: 'AEON1:… einfügen' });
    const file = h('input', { type: 'file', accept: '.txt,text/plain' });
    file.addEventListener('change', async () => { const f = file.files?.[0]; if (f) ta.value = await f.text(); });
    const v = await modal('Spielstand importieren', [ta, file, h('p', { class: 'tiny muted' }, 'Der aktuelle Stand wird vorher gesichert.')], [{ label: 'Abbrechen', cls: 'ghost', value: '' }, { label: 'Importieren', cls: 'primary', value: 'ok' }]);
    if (v !== 'ok') return;
    try {
      const st = importSave(ta.value);
      await this.game.backup('Vor Import');
      this.game.replaceState(st, 'Spielstand importiert');
      await this.game.save('import');
    } catch (e) {
      this.game.toast(`Import fehlgeschlagen: ${(e as Error).message}`, 'bad');
    }
  }

  private async restore(b: BackupRecord): Promise<void> {
    if (!(await confirmModal('Wiederherstellen?', [h('p', null, `Stand „${b.reason}“ vom ${new Date(b.savedAt).toLocaleString()} laden? Der aktuelle Stand wird vorher gesichert.`)]))) return;
    try {
      const st = deserialize(b.data);
      await this.game.backup('Vor Wiederherstellung');
      this.game.replaceState(st, 'Wiederhergestellt');
      await this.game.save('restore');
      void this.reload();
    } catch (e) { this.game.toast(`Fehler: ${(e as Error).message}`, 'bad'); }
  }

  private async hardReset(): Promise<void> {
    if (!(await confirmModal('Wirklich neu beginnen?', [h('p', null, 'Der gesamte Fortschritt dieses Slots wird zurückgesetzt – inklusive aller Prestige-Ebenen. Eine Sicherung wird angelegt.')], 'Alles zurücksetzen', true))) return;
    await this.game.newGame();
    void this.reload();
  }
}
