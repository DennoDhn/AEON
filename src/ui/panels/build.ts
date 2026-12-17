import { RES_BY_ID } from '../../content/resources';
import { BUILDINGS, type BuildingDef } from '../../content/buildings';
import { ERAS } from '../../content/eras';
import { buildingCost, buyBuilding, canAfford, isBuildingUnlocked, maxBuyable } from '../../engine/economy';
import { hasFeature, markDirty, milestoneCount, nextMilestone } from '../../engine/modifiers';
import { TECH_BY_ID } from '../../content/techs';
import { fmt, fmtCount, h, patchCosts, resName, setText, toggle } from '../dom';
import { resGlyph } from '../icons';
import { Panel } from '../panel';
import { prefs, savePrefs } from '../prefs';
import { NODE_BY_ID } from '../../content/atlas';
import { accepts, siteCapacity, siteLoad } from '../../engine/world';
import { ico } from '../icons';

/** where new units of a type go: the site being viewed (if it takes them and has room), else automatic placement */
export function buildTarget(s: import('../../engine/state').GameState, place: string, b: BuildingDef, n = 1): string | null {
  const node = NODE_BY_ID[place];
  if (!node || node.level !== 'site' || !s.world.sites[place] || !accepts(place, b)) return null;
  return siteLoad(s, place) + n <= siteCapacity(s, place) ? place : null;
}

export class BuildPanel extends Panel {
  id = 'build';
  title = 'Bauen';
  icon = 'build';
  private collapsed = new Set<number>();
  private showLocked = false;

  override badge(): boolean {
    const s = this.s;
    return BUILDINGS.some((b) => b.era === s.era && isBuildingUnlocked(s, b) && (s.buildings[b.id] ?? 0) === 0 && maxBuyable(s, b.id) > 0);
  }

  override structure(): string {
    const s = this.s;
    return [s.era, BUILDINGS.filter((b) => isBuildingUnlocked(s, b)).length, [...this.collapsed].join(','), this.showLocked, hasFeature(s, 'autobuyer'), prefs.buyAmount, s.challenge.active].join('|');
  }

  private amount(): number | 'max' {
    return prefs.buyAmount === 'max' ? 'max' : prefs.buyAmount;
  }

  build(): void {
    const s = this.s;
    const amounts: [number | 'max', string][] = [[1, '×1'], [10, '×10'], [100, '×100'], [1000, '×1000'], ['max', 'MAX'], [-1, `×${prefs.customBuy}`]];
    const segEl = h('div', { class: 'seg' });
    for (const [v, label] of amounts) {
      const val = v === -1 ? prefs.customBuy : v;
      const on = prefs.buyAmount === val && (v !== -1 || ![1, 10, 100, 1000].includes(prefs.customBuy));
      segEl.append(h('button', { class: on ? 'on' : '', onclick: () => {
        if (v === -1) {
          const n = Number(prompt('Benutzerdefinierte Kaufmenge', String(prefs.customBuy)));
          if (Number.isFinite(n) && n >= 1) prefs.customBuy = Math.floor(Math.min(n, 1e6));
          prefs.buyAmount = prefs.customBuy;
        } else prefs.buyAmount = v;
        savePrefs();
        this.invalidate();
      } }, label));
    }
    this.el.append(h('div', { class: 'row wrap', style: 'margin-bottom:6px' }, segEl, h('span', { class: 'spacer' }),
      h('label', { class: 'row small muted' }, toggle(this.showLocked, (v) => { this.showLocked = v; this.invalidate(); }), 'Gesperrte zeigen')));
    const where = h('p', { class: 'small muted build-where' });
    this.bind(() => {
      const p = NODE_BY_ID[this.app.place];
      const site = p?.level === 'site' && this.s.world.sites[p.id] ? p : null;
      setText(where, site ? `Baustandort: ${site.name} (${siteLoad(this.s, site.id)}/${siteCapacity(this.s, site.id)} belegt) – passende Anlagen entstehen hier, solange Platz ist; sonst am besten freien Standort.` : 'Neue Anlagen entstehen automatisch am besten freien Standort (Vorkommen, Spezialisierung, Fläche).');
    });
    this.el.append(where);
    if (s.challenge.active) this.el.append(h('p', { class: 'small warn' }, 'Herausforderung aktiv – besondere Regeln gelten (siehe Herausforderungen).'));
    for (let era = s.era; era >= 1; era--) {
      const list = BUILDINGS.filter((b) => b.era === era && (isBuildingUnlocked(s, b) || this.showLocked));
      if (!list.length) continue;
      const e = ERAS[era - 1]!;
      const col = this.collapsed.has(era) || (era < s.era - 1 && !this.collapsed.has(-era));
      const title = h('div', { class: 'section-title', onclick: () => {
        if (col) { this.collapsed.delete(era); this.collapsed.add(-era); } else { this.collapsed.add(era); this.collapsed.delete(-era); }
        this.invalidate();
      } }, `${col ? '▸' : '▾'} ${era}. ${e.name}`);
      this.el.append(title);
      if (col) continue;
      for (const b of list) this.el.append(this.card(b));
    }
    const locked = BUILDINGS.filter((b) => b.era <= s.era && !isBuildingUnlocked(s, b)).length;
    if (locked && !this.showLocked) this.el.append(h('p', { class: 'muted small' }, `${locked} weitere Gebäude dieses Zeitalters werden durch Forschung freigeschaltet.`));
  }

  private card(b: BuildingDef): HTMLElement {
    const s = this.s;
    const unlocked = isBuildingUnlocked(s, b);
    const countEl = h('span', { class: 'bcount' }, '0');
    const costEl = h('div', { class: 'costs' });
    const buyN = h('span', { class: 'bn num' }, '');
    const buyBtn = h('button', { class: 'btn primary bbtn', disabled: !unlocked }, h('span', null, 'Bauen'), buyN);
    const outEl = h('div', { class: 'small muted line' });
    const effEl = h('div', { class: 'eff line' }, '\u00a0');
    const msBar = h('div', { class: 'progress gold', style: 'height:3px' }, h('i'));
    const msTxt = h('span', { class: 'tiny muted' });
    buyBtn.addEventListener('click', () => {
      const amt = this.amount();
      const n = buyBuilding(this.s, b.id, amt, 0, buildTarget(this.s, this.app.place, b, amt === 'max' ? 1 : amt));
      if (n > 0) { this.app.audio.play(n >= 10 ? 'buyBig' : 'buy'); this.app.world?.pulse(); }
      else this.app.audio.play('error');
    });
    const det = h('button', { class: 'btn tiny ghost', title: 'Anlage in der Welt: Standorte, Leistung, Steuerung', onclick: () => {
      const st = this.s;
      const here = st.world.sites[this.app.place]?.b[b.id] ? this.app.place : Object.entries(st.world.sites).filter(([, x]) => (x.b[b.id] ?? 0) > 0).sort((x, y) => (y[1].b[b.id] ?? 0) - (x[1].b[b.id] ?? 0))[0]?.[0];
      if (here) this.app.openFacility(here, b.id); else this.game.toast('Noch keine Anlage dieses Typs gebaut.', 'info');
    } }, ico('info', 13), ' Details');
    const kindLbl = { producer: 'Produzent', converter: 'Umwandler', booster: 'Verstärker', storage: 'Speicher' }[b.kind];
    const meta = h('div', { class: 'bmeta' }, h('span', { class: 'pill' }, kindLbl), det);
    if (b.kind === 'converter') meta.append(h('span', { class: 'pill' }, 'verbraucht: ', ...Object.keys(b.cons).map((r) => h('span', { class: 'cg', title: resName(r), style: `color:${RES_BY_ID[r]?.color}` }, resGlyph(r, 12)))));
    const right = h('div', { class: 'bbuy' }, costEl, buyBtn);
    const card = h('div', { class: `card bcard${unlocked ? '' : ' locked'}`, 'data-bid': b.id },
      h('div', { class: 'bmain' }, h('div', { class: 'bname' }, countEl, h('h3', null, b.name)), h('p', { class: 'bdesc' }, b.desc), outEl, effEl),
      right, meta, h('div', { class: 'ms' }, msBar, msTxt));
    if (!unlocked && b.requires) card.append(h('p', { class: 'small warn', style: 'grid-column:1/-1' }, `Benötigt Forschung: ${TECH_BY_ID[b.requires]?.name ?? b.requires}`));
    if (unlocked && (b.kind === 'converter' || b.kind === 'producer')) {
      const pb = h('button', { class: 'btn tiny ghost pbtn', title: 'Betrieb pausieren/fortsetzen (keine Produktion, kein Verbrauch)' });
      const sync = () => { const on = !!this.s.paused[b.id]; pb.textContent = on ? 'Fortsetzen' : 'Pause'; pb.classList.toggle('warn', on); card.classList.toggle('paused', on); };
      pb.addEventListener('click', () => {
        if (this.s.paused[b.id]) { delete this.s.paused[b.id]; this.s.auto.goalPaused = this.s.auto.goalPaused.filter((x) => x !== b.id); }
        else this.s.paused[b.id] = 1;
        markDirty(this.s);
        this.game.refreshRates();
        sync();
        this.app.audio.play('toggle');
      });
      this.bind(sync);
      meta.append(pb);
    }
    if (hasFeature(s, 'autobuyer') && unlocked) {
      const prio = h('span', { class: 'prio', title: 'Priorität des Autokäufers' });
      for (const p of [0, 1, 2]) {
        const btn = h('button', { class: (s.auto.priority[b.id] ?? 1) === p ? 'on' : '', onclick: () => { this.s.auto.priority[b.id] = p; prio.querySelectorAll('button').forEach((x, i) => x.classList.toggle('on', i === p)); } }, ['▽', '◇', '△'][p]!);
        prio.append(btn);
      }
      meta.append(h('span', { class: 'spacer' }), h('label', { class: 'row tiny muted', title: 'Autokäufer' }, 'Auto', toggle(!!s.auto.autobuy[b.id], (v) => { this.s.auto.autobuy[b.id] = v; this.app.audio.play('toggle'); })), prio);
    }
    this.bind(() => {
      const st = this.s;
      const rates = this.game.rates;
      const c = st.buildings[b.id] ?? 0;
      setText(countEl, fmtCount(c));
      const amt = this.amount();
      const mx = maxBuyable(st, b.id);
      const n = amt === 'max' ? Math.max(1, mx) : amt;
      const cost = buildingCost(st, b.id, n);
      const ok = unlocked && (amt === 'max' ? mx > 0 : canAfford(st, cost));
      patchCosts(costEl, cost, st.res, rates.net);
      buyBtn.disabled = !ok;
      setText(buyN, `×${fmtCount(amt === 'max' ? mx : n)}`);
      // output description
      const outs = rates.bOut[b.id];
      if (b.kind === 'booster' && b.boost) {
        setText(outEl, `+${(b.boost.perUnit * 100).toFixed(0)} % je Einheit (Basis) · aktiv: ${c}`);
      } else if (b.kind === 'storage') {
        setText(outEl, `Kapazität: ${Object.entries(b.storage).map(([r, v]) => `+${fmt(v)} ${resName(r)} je Einheit`).join(', ')}`);
      } else if (outs && c > 0) {
        setText(outEl, Object.entries(outs).map(([r, v]) => `${resName(r)} ${fmt(v)}/s (${fmt(v.div(c))} je Einheit)`).join(' · '));
      } else {
        setText(outEl, `Basis: ${Object.entries(b.prod).map(([r, v]) => `${resName(r)} ${fmt(v)}/s`).join(' · ')}`);
      }
      if (outEl.title !== outEl.textContent) outEl.title = outEl.textContent ?? '';
      const eff = rates.eff[b.id];
      if (st.paused[b.id]) {
        setText(effEl, st.auto.goalPaused.includes(b.id) ? 'Pausiert durch Zielschutz (schont Ressourcen für das nächste Zeitalter)' : 'Pausiert');
        effEl.className = 'eff line warn';
      } else if (eff !== undefined && eff < 0.995) {
        const short = Object.keys(b.cons).filter((r) => rates.bottlenecks.includes(r));
        setText(effEl, `Auslastung ${(eff * 100).toFixed(0).padStart(2, '\u2007')} % – Engpass: ${short.map(resName).join(', ')}`);
        effEl.className = 'eff line bad';
      } else { setText(effEl, '\u00a0'); effEl.className = 'eff line'; }
      const nm = nextMilestone(c);
      const prev = [0, 25, 50, 100, 200].filter((x) => x <= c).pop()!;
      const base = c >= 200 ? nm - 100 : prev;
      (msBar.firstElementChild as HTMLElement).style.width = `${Math.min(100, ((c - base) / Math.max(1, nm - base)) * 100)}%`;
      setText(msTxt, `Meilenstein ${nm}: Produktion ×${milestoneCount(nm) <= 4 ? 2 : 1.5} · erreicht: ${milestoneCount(c)}`);
      card.classList.toggle('hl', ok && c === 0);
    });
    return card;
  }
}

