import { Big } from '../../core/bignum';
import { PROJECTS, projectStageCost } from '../../content/projects';
import { ARTIFACTS } from '../../engine/artifacts';
import { canAfford } from '../../engine/economy';
import { expeditionCost, expeditionDuration, generateSystem, launchExpedition, maxExpeditions, type SystemInfo } from '../../engine/expeditions';
import { hasFeature } from '../../engine/modifiers';
import { contributeProject, projectRemaining, projectState } from '../../engine/progression';
import { patchCosts, fmtTime, h, progress, seg, setProgress, setText } from '../dom';
import { Panel } from '../panel';
import { ico } from '../icons';

type Tab = 'projects' | 'expeditions' | 'artifacts';

export class ExpansionPanel extends Panel {
  id = 'expansion';
  title = 'Expansion';
  icon = 'expansion';
  override wide = true;
  private tab: Tab = 'projects';
  private selSys: number | null = null;

  override visible(): boolean { return hasFeature(this.s, 'projects') || hasFeature(this.s, 'expeditions'); }

  override badge(): boolean {
    const s = this.s;
    if (!hasFeature(s, 'expeditions')) return false;
    return s.exp.active.length < maxExpeditions(s) && s.exp.discovered.some((i) => canAfford(s, expeditionCost(s, generateSystem(s.seed, i))));
  }

  override structure(): string {
    const s = this.s;
    return [this.tab, this.selSys, s.era, hasFeature(s, 'projects'), hasFeature(s, 'expeditions'), s.exp.discovered.join(','), s.exp.active.map((a) => a.sys).join(','),
      PROJECTS.map((p) => s.projects[p.id]?.stage ?? 0).join(','), s.artifacts.length].join('|');
  }

  build(): void {
    const s = this.s;
    const tabs: [Tab, string][] = [];
    if (hasFeature(s, 'projects')) tabs.push(['projects', 'Megaprojekte']);
    if (hasFeature(s, 'expeditions')) tabs.push(['expeditions', 'Expeditionen']);
    tabs.push(['artifacts', `Artefakte ${s.artifacts.length}/${ARTIFACTS.length}`]);
    if (!tabs.some((t) => t[0] === this.tab)) this.tab = tabs[0]![0];
    this.el.append(seg(tabs, this.tab, (v) => { this.tab = v; this.invalidate(); }));
    if (this.tab === 'projects') this.buildProjects();
    else if (this.tab === 'expeditions') this.buildExpeditions();
    else this.buildArtifacts();
  }

  private buildProjects(): void {
    const s = this.s;
    this.el.append(h('p', { class: 'small muted' }, 'Megaprojekte bleiben bis zum nächsten Rebirth erhalten. Jede abgeschlossene Stufe gewährt dauerhafte Boni für diesen Durchlauf. Beiträge können schrittweise erfolgen.'));
    for (const p of PROJECTS) {
      if (p.era > s.era + 1) continue;
      const locked = p.era > s.era;
      const st = projectState(s, p.id);
      const done = st.stage >= p.stages;
      const bar = progress(0, 'gold');
      const stageBar = progress(st.stage / p.stages);
      const costEl = h('div', { class: 'costs-row' });
      const btns = h('div', { class: 'row', style: 'gap:4px' });
      for (const [frac, label] of [[0.1, '10 %'], [0.5, '50 %'], [1, 'Alles']] as [number, string][]) {
        const b = h('button', { class: `btn small ${frac === 1 ? 'gold' : 'ghost'}`, disabled: locked || done, onclick: () => {
          if (contributeProject(this.s, p.id, frac)) { this.app.audio.play('buy'); this.invalidate(); } else this.app.audio.play('error');
        } }, label);
        btns.append(b);
      }
      const card = h('div', { class: `card${locked ? ' locked' : ''}` },
        h('div', { class: 'row' }, h('h3', null, p.name), h('span', { class: 'spacer' }), h('span', { class: 'pill' }, `Z${p.era}`), h('span', { class: 'pill gold' }, `Stufe ${st.stage}/${p.stages}`)),
        h('p', { class: 'small' }, p.desc), h('p', { class: 'small good' }, p.reward), stageBar);
      if (!locked && this.app.world) card.append(h('button', { class: 'btn sm ghost proj-view', onclick: () => this.app.viewProject(p.id) }, ico('eye', 14), ' In der Welt ansehen'));
      if (locked) card.append(h('p', { class: 'tiny muted' }, `Ab Zeitalter ${p.era}.`));
      else if (done) card.append(h('p', { class: 'good small' }, '✓ Vollendet'));
      else {
        card.append(h('div', { class: 'small muted' }, 'Fortschritt dieser Stufe:'), bar, h('div', { class: 'proj-act' }, costEl, btns));
        this.bind(() => {
          const rem = projectRemaining(this.s, p.id);
          if (!rem) return;
          const total = projectStageCost(p, projectState(this.s, p.id).stage);
          let frac = 0, n = 0;
          for (const [r, a] of Object.entries(total)) { frac += 1 - (rem[r] ?? Big.ZERO).div(Math.max(a, 1e-300)).toNumber(); n++; }
          setProgress(bar, n ? frac / n : 0);
          patchCosts(costEl, rem, this.s.res, this.game.rates.net);
        });
      }
      this.el.append(card);
    }
  }

  private buildExpeditions(): void {
    const s = this.s;
    const max = maxExpeditions(s);
    this.el.append(h('p', { class: 'small muted' }, `Sternensysteme werden prozedural aus deinem Weltensamen erzeugt. Laufende Expeditionen: ${s.exp.active.length}/${max}. Abgeschlossen: ${s.exp.done}. Kolonien: ${s.exp.colonized.length}.`));
    // active
    for (const a of s.exp.active) {
      const sys = generateSystem(s.seed, a.sys);
      const bar = progress(0);
      const t = h('span', { class: 'small muted' });
      this.el.append(h('div', { class: 'card' }, h('div', { class: 'row' }, h('b', { style: `color:${sys.star.color}` }, '✦ '), h('h3', null, sys.name), h('span', { class: 'spacer' }), t), bar));
      this.bind(() => {
        const run = this.s.exp.active.find((x) => x.sys === a.sys);
        if (!run) return;
        setProgress(bar, 1 - run.remaining / run.total);
        setText(t, `noch ${fmtTime(run.remaining)}`);
      });
    }
    // star map
    const systems = s.exp.discovered.map((i) => generateSystem(s.seed, i));
    const map = h('div', { class: 'starmap' });
    const maxR = Math.max(...systems.map((x) => Math.hypot(x.pos[0], x.pos[2])), 1);
    map.append(h('div', { class: 'home', title: 'Heimatsystem' }));
    for (const sys of systems) {
      const x = 50 + (sys.pos[0] / maxR) * 44, y = 50 + (sys.pos[2] / maxR) * 44;
      const running = s.exp.active.some((a) => a.sys === sys.index);
      map.append(h('button', { class: `star${this.selSys === sys.index ? ' sel' : ''}${running ? ' run' : ''}`, title: sys.name,
        style: `left:${x}%;top:${y}%;--c:${sys.star.color};--s:${6 + sys.star.size * 5}px`, onclick: () => { this.selSys = sys.index; this.invalidate(); } }, h('span', null, sys.name)));
    }
    this.el.append(map);
    const sel = systems.find((x) => x.index === this.selSys) ?? systems[0];
    if (sel) this.el.append(this.systemCard(sel));
  }

  private systemCard(sys: SystemInfo): HTMLElement {
    const s = this.s;
    const running = s.exp.active.some((a) => a.sys === sys.index);
    const costEl = h('div', { class: 'costs-row' });
    const btn = h('button', { class: 'btn primary', onclick: () => {
      if (launchExpedition(this.s, sys.index)) { this.app.audio.play('launch'); this.invalidate(); } else this.app.audio.play('error');
    } }, running ? 'Unterwegs …' : 'Expedition starten');
    const planets = h('div', { class: 'planets' }, ...sys.planets.map((p) => h('span', { class: 'planet', title: p.kind, style: `background:${p.color};width:${8 + p.size * 8}px;height:${8 + p.size * 8}px;${p.ring ? 'box-shadow:0 0 0 2px rgba(255,255,255,.35)' : ''}` })));
    const dangerTxt = sys.danger < 0.25 ? 'gering' : sys.danger < 0.5 ? 'mittel' : sys.danger < 0.75 ? 'hoch' : 'extrem';
    this.bind(() => {
      patchCosts(costEl, expeditionCost(this.s, sys), this.s.res, this.game.rates.net);
      btn.disabled = running || this.s.exp.active.length >= maxExpeditions(this.s) || !canAfford(this.s, expeditionCost(this.s, sys));
    });
    return h('div', { class: 'card' },
      h('div', { class: 'row' }, h('h3', null, sys.name), h('span', { class: 'spacer' }), h('span', { class: 'pill', style: `color:${sys.star.color}` }, sys.star.name)),
      planets,
      h('div', { class: 'kv small' },
        h('span', null, 'Entfernung'), h('b', null, `${sys.distance} Lj`),
        h('span', null, 'Planeten'), h('b', null, String(sys.planets.length)),
        h('span', null, 'Gefahr'), h('b', { class: sys.danger > 0.5 ? 'bad' : '' }, `${dangerTxt} (${Math.round(sys.danger * 25)} % Verlustrisiko)`),
        h('span', null, 'Reichtum'), h('b', null, `×${sys.richness.toFixed(2)}`),
        h('span', null, 'Kolonisierbar'), h('b', null, sys.colonizable ? (s.exp.colonized.includes(sys.index) ? 'bereits kolonisiert' : 'ja (55 %)') : 'nein'),
        h('span', null, 'Dauer'), h('b', null, fmtTime(expeditionDuration(s, sys)))),
      h('div', { class: 'row wrap', style: 'justify-content:space-between;gap:6px' }, costEl, btn));
  }

  private buildArtifacts(): void {
    const s = this.s;
    this.el.append(h('div', { class: 'card' }, h('h3', null, 'Artefaktarchiv'),
      h('p', { class: 'small' }, 'Alle Artefakte – auch Funde aus Erkundungen und Frontier-Einsätzen – mit Inventar, Katalog, Fundgeschichte, Rekonstruktion und Fähigkeiten.'),
      h('button', { class: 'btn gold', onclick: () => this.app.open('relics') }, 'Archiv öffnen')));
    this.el.append(h('p', { class: 'small muted' }, 'Vorläufer-Artefakte werden auf Expeditionen gefunden und bleiben über alle Resets hinweg erhalten.'));
    for (const a of ARTIFACTS) {
      const have = s.artifacts.includes(a.id);
      this.el.append(h('div', { class: `card${have ? '' : ' locked'}` }, h('h3', null, have ? a.name : '???'), h('p', { class: 'small' }, have ? a.desc : 'Noch nicht entdeckt.')));
    }
  }
}
