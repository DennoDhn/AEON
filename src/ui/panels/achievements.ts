import { ACHIEVEMENTS } from '../../content/achievements';
import { getMods } from '../../engine/modifiers';
import { h } from '../dom';
import { Panel } from '../panel';

export class AchievementsPanel extends Panel {
  id = 'achievements';
  title = 'Errungenschaften';
  icon = 'achievements';
  override wide = true;
  private group = 'Alle';

  override structure(): string { return `${Object.keys(this.s.achievements).length}|${this.group}`; }

  build(): void {
    const s = this.s;
    const got = Object.keys(s.achievements).length;
    const bonus = Math.pow(10, getMods(s).achCount * Math.log10(1.01));
    this.el.append(h('p', { class: 'small' }, `${got} / ${ACHIEVEMENTS.length} freigeschaltet · Bonus: gesamte Produktion ×${bonus.toFixed(2)} (+1 % je Errungenschaft, multiplikativ)`));
    const groups = ['Alle', ...new Set(ACHIEVEMENTS.map((a) => a.group))];
    const sel = h('select', { onchange: (e: Event) => { this.group = (e.target as HTMLSelectElement).value; this.invalidate(); } }, ...groups.map((g) => {
      const list = ACHIEVEMENTS.filter((a) => g === 'Alle' || a.group === g);
      return h('option', { value: g, selected: g === this.group }, `${g} (${list.filter((a) => s.achievements[a.id]).length}/${list.length})`);
    }));
    this.el.append(h('div', { class: 'row', style: 'margin-bottom:8px' }, sel));
    const grid = h('div', { class: 'ach-grid' });
    for (const a of ACHIEVEMENTS) {
      if (this.group !== 'Alle' && a.group !== this.group) continue;
      const have = !!s.achievements[a.id];
      const hidden = a.hidden && !have;
      grid.append(h('div', { class: `ach${have ? ' got' : ''}`, title: hidden ? 'Geheim' : a.desc },
        h('b', null, hidden ? '???' : a.name), h('small', null, hidden ? 'Ein Geheimnis wartet darauf, entdeckt zu werden.' : a.desc)));
    }
    this.el.append(grid);
  }
}
