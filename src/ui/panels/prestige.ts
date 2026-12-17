import { Big } from '../../core/bignum';
import { LAYERS, LAYER_BY_ID, REALITIES, type LayerDef, type LayerId } from '../../content/prestige';
import { RES_BY_ID } from '../../content/resources';
import { PASSIVE_EXP } from '../../engine/economy';
import { buyUpgrade, isLayerUnlocked, nextGainAt, performPrestige, prestigeGain, upgradeCost, INFINITY_LIMIT } from '../../engine/prestige';
import { fmt, fmtTime, h, setText } from '../dom';
import { modal } from '../modal';
import { Panel } from '../panel';
import { prefs } from '../prefs';

export class PrestigePanel extends Panel {
  id = 'prestige';
  title = 'Prestige';
  icon = 'prestige';
  override wide = true;
  private layer: LayerId = 'rebirth';

  override visible(): boolean { return LAYERS.some((l) => isLayerUnlocked(this.s, l.id)) || this.s.era >= 3; }

  override badge(): boolean {
    const s = this.s;
    return LAYERS.some((l) => isLayerUnlocked(s, l.id) && prestigeGain(s, l.id).gte(Big.ONE.add(s.res[l.currency] ?? Big.ZERO)));
  }

  override structure(): string {
    const s = this.s;
    return [this.layer, LAYERS.map((l) => isLayerUnlocked(s, l.id)).join(','), LAYERS.map((l) => JSON.stringify(s.prestige[l.id].upgrades) + s.prestige[l.id].count).join(';'), s.reality].join('|');
  }

  build(): void {
    const s = this.s;
    const unlocked = LAYERS.filter((l) => isLayerUnlocked(s, l.id));
    const tabs = h('div', { class: 'seg' });
    for (const l of LAYERS) {
      const ok = isLayerUnlocked(s, l.id);
      tabs.append(h('button', { class: this.layer === l.id ? 'on' : '', disabled: !ok, style: ok ? `color:${l.color}` : '', onclick: () => { this.layer = l.id; this.invalidate(); } }, ok ? l.name : '🔒'));
    }
    this.el.append(tabs);
    if (!unlocked.length) {
      const l = LAYERS[0]!;
      this.el.append(h('div', { class: 'card' }, h('h3', null, `${l.name} – ab Zeitalter ${l.unlockEra}`), h('p', null, l.desc), h('p', { class: 'muted small' }, 'Prestige-Ebenen setzen deinen Fortschritt teilweise zurück und gewähren dafür dauerhafte Währungen und Verbesserungen.')));
      return;
    }
    if (!isLayerUnlocked(s, this.layer)) this.layer = unlocked[0]!.id;
    const l = LAYER_BY_ID[this.layer];
    this.el.append(this.layerCard(l));
    if (l.id === 'reality') this.el.append(h('div', { class: 'card' }, h('h3', null, `Aktuelle Realität: ${REALITIES.find((r) => r.id === s.reality)?.name ?? s.reality}`),
      h('p', { class: 'small muted' }, 'Bei einem Reality Reset wählst du die nächste Realität. Jede verändert die Spielregeln und den Splitter-Gewinn.')));
    this.el.append(h('div', { class: 'section-title' }, `${l.name}-Verbesserungen`));
    for (const u of l.upgrades) {
      const lvl = s.prestige[l.id].upgrades[u.id] ?? 0;
      const max = lvl >= u.maxLevel;
      const cost = upgradeCost(l.id, u.id, lvl);
      const btn = h('button', { class: 'btn gold small', disabled: max, onclick: () => {
        if (buyUpgrade(this.s, l.id, u.id)) { this.app.audio.play('buyBig'); this.invalidate(); } else this.app.audio.play('error');
      } }, max ? 'MAX' : `${fmt(cost)} ${RES_BY_ID[l.currency]!.name}`);
      if (!max) this.bind(() => { btn.disabled = (this.s.res[l.currency] ?? Big.ZERO).lt(cost); });
      this.el.append(h('div', { class: 'card upg' }, h('div', null, h('h3', null, u.name, h('span', { class: 'muted small' }, ` Stufe ${lvl}${u.maxLevel > 1 ? `/${u.maxLevel}` : ''}`)), h('p', { class: 'small' }, u.desc)), btn));
    }
  }

  private layerCard(l: LayerDef): HTMLElement {
    const s = this.s;
    const cur = RES_BY_ID[l.currency]!;
    const gainEl = h('b', { class: 'big', style: `color:${l.color}` });
    const nextEl = h('span', { class: 'small muted' });
    const rateEl = h('span', { class: 'small muted' });
    const haveEl = h('b');
    const passiveEl = h('span', { class: 'small' });
    const btn = h('button', { class: 'btn gold big', 'data-layer': l.id, onclick: () => void this.confirm(l) }, l.verb);
    this.bind(() => {
      const st = this.s;
      const g = prestigeGain(st, l.id);
      setText(gainEl, `+${fmt(g)} ${cur.name}`);
      setText(haveEl, `${fmt(st.res[l.currency] ?? Big.ZERO)} ${cur.name}`);
      const t = Math.max(1, st.time.layer[l.id]);
      setText(rateEl, `Laufzeit ${fmtTime(st.time.layer[l.id])} · ${fmt(g.div(t / 60))}/min`);
      if (l.id === 'infinity' && (st.res.existence ?? Big.ZERO).lt(INFINITY_LIMIT)) setText(nextEl, `Benötigt ${fmt(INFINITY_LIMIT)} Existenz.`);
      else setText(nextEl, `Nächste Einheit bei ${fmt(nextGainAt(st, l.id))} erzeugtem Wert (aktuell ${fmt(st.layerValue[l.id])}).`);
      const pexp = PASSIVE_EXP[l.id] ?? 0.5;
      setText(passiveEl, `Passiv: ${l.passive} → aktuell ×${fmt(Big.ONE.add(st.res[l.currency] ?? Big.ZERO).pow(pexp))}`);
      btn.disabled = g.lt(1);
    });
    return h('div', { class: 'card prestige', style: `--lc:${l.color}` },
      h('div', { class: 'row' }, h('h2', null, l.name), h('span', { class: 'spacer' }), h('span', { class: 'pill' }, `${s.prestige[l.id].count}× durchgeführt`)),
      h('p', null, l.desc),
      h('div', { class: 'row wrap', style: 'gap:10px;align-items:baseline' }, h('span', null, 'Gewinn jetzt:'), gainEl, rateEl),
      nextEl, h('div', { class: 'small' }, 'Besitz: ', haveEl), passiveEl,
      h('div', { class: 'cols2 small' },
        h('div', null, h('b', { class: 'bad' }, 'Wird zurückgesetzt'), h('ul', null, ...l.resets.map((x) => h('li', null, x)))),
        h('div', null, h('b', { class: 'good' }, 'Bleibt erhalten'), h('ul', null, ...l.keeps.map((x) => h('li', null, x))))),
      h('div', { class: 'row', style: 'justify-content:flex-end' }, btn));
  }

  async confirm(l: LayerDef, challenge?: { id: string; tier: number }): Promise<void> {
    const s = this.s;
    const gain = prestigeGain(s, l.id);
    let reality: string | undefined;
    if (l.id === 'reality') {
      const opts = REALITIES.map((r) => ({ label: r.name, cls: r.id === s.reality ? 'primary' : 'ghost', value: r.id }));
      const body: (Node | string)[] = REALITIES.map((r) => h('p', { class: 'small' }, h('b', null, r.name), ` – ${r.desc} (Splitter ×${r.shardMul})`));
      reality = await modal('Nächste Realität wählen', body, [...opts, { label: 'Abbrechen', cls: 'ghost', value: '' }]);
      if (!reality) return;
    }
    if (prefs.confirmPrestige || l.order >= 2) {
      const ok = await modal(`${l.name} durchführen?`, [
        h('p', null, `Du erhältst `, h('b', { style: `color:${l.color}` }, `${fmt(gain)} ${RES_BY_ID[l.currency]!.name}`), '.'),
        h('div', { class: 'cols2 small' },
          h('div', null, h('b', { class: 'bad' }, 'Verloren'), h('ul', null, ...l.resets.map((x) => h('li', null, x)))),
          h('div', null, h('b', { class: 'good' }, 'Behalten'), h('ul', null, ...l.keeps.map((x) => h('li', null, x))))),
        h('p', { class: 'tiny muted' }, 'Vorher wird automatisch ein Wiederherstellungspunkt angelegt (Einstellungen → Sicherungen).'),
      ], [{ label: 'Abbrechen', cls: 'ghost', value: '' }, { label: l.verb, cls: 'gold', value: 'ok' }]);
      if (ok !== 'ok') return;
    }
    await this.game.backup(`Vor ${l.name}`);
    if (performPrestige(this.game.state, l.id, { reality, challenge })) {
      this.app.audio.play('prestige');
      this.game.refreshRates();
      this.app.prestigeFlash(l.color);
      void this.game.save('prestige');
      this.invalidate();
    }
  }
}
