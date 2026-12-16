import { h } from '../dom';
import { Panel } from '../panel';
import { ico } from '../icons';

/** Overflow menu for secondary panels (progressive disclosure). */
export class MorePanel extends Panel {
  id = 'more';
  title = 'Mehr';
  icon = 'more';

  override badge(): boolean { return this.app.panels.some((p) => !this.app.tabs.includes(p) && p.id !== 'more' && p.visible() && p.badge()); }

  override structure(): string { return this.app.panels.map((p) => `${p.id}:${p.visible()}`).join(','); }

  build(): void {
    const grid = h('div', { class: 'more-grid' });
    for (const p of this.app.panels) {
      if (p === this || this.app.tabs.includes(p) || !p.visible() || p.id === 'dev') continue;
      grid.append(h('button', { class: 'more-item', onclick: () => this.app.open(p.id) }, h('span', { class: 'mi' }, ico(p.icon, 22)), h('span', null, p.title)));
    }
    this.el.append(grid);
    this.el.append(h('p', { class: 'tiny muted', style: 'margin-top:12px' }, 'AEON – Beyond Infinity · Von Nichts. Über alles hinaus.'));
  }
}
