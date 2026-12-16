import { ERAS } from '../../content/eras';
import { fmtTime, h, seg } from '../dom';
import { Panel } from '../panel';
import { ico } from '../icons';

type Tab = 'log' | 'lore';
const KIND_ICON: Record<string, string> = { event: 'info', research: 'research', era: 'world', prestige: 'prestige', achievement: 'achievements', expedition: 'expansion', project: 'target', system: 'settings', challenge: 'challenges' };
const KIND_NAME: Record<string, string> = { event: 'Ereignisse', research: 'Forschung', era: 'Zeitalter', prestige: 'Prestige', achievement: 'Erfolge', expedition: 'Expeditionen', project: 'Projekte', system: 'System', challenge: 'Prüfungen' };

export class ArchivePanel extends Panel {
  id = 'archive';
  title = 'Archiv';
  icon = 'archive';
  override wide = true;
  private tab: Tab = 'log';
  private kind = 'all';

  override structure(): string { return `${this.tab}|${this.kind}|${this.s.log.length}|${this.s.log.at(-1)?.t}|${this.s.stats.maxEra}`; }

  build(): void {
    this.el.append(seg<Tab>([['log', 'Chronik'], ['lore', 'Überlieferung']], this.tab, (v) => { this.tab = v; this.invalidate(); }));
    if (this.tab === 'log') {
      const kinds = ['all', ...Object.keys(KIND_ICON)];
      this.el.append(h('div', { class: 'row wrap', style: 'gap:4px;margin:6px 0' }, ...kinds.map((k) => h('button', { class: `btn tiny ${this.kind === k ? 'primary' : 'ghost'}`, onclick: () => { this.kind = k; this.invalidate(); } }, k === 'all' ? 'Alle' : KIND_NAME[k]!))));
      const list = this.s.log.filter((l) => this.kind === 'all' || l.kind === this.kind).slice().reverse();
      if (!list.length) this.el.append(h('p', { class: 'muted' }, 'Noch keine Einträge.'));
      for (const l of list) this.el.append(h('div', { class: 'logline' }, h('span', { class: 'muted tiny' }, fmtTime(l.t)), h('span', { class: 'lk' }, ico(KIND_ICON[l.kind] ?? 'info', 14)), h('span', null, l.text)));
    } else {
      for (const e of ERAS) {
        const known = e.id <= this.s.stats.maxEra;
        this.el.append(h('div', { class: `card${known ? '' : ' locked'}`, style: known ? `border-left:3px solid ${e.palette.accent}` : '' }, h('h3', null, known ? `${e.id}. ${e.name}` : `${e.id}. ???`), h('p', { class: 'small' }, known ? e.lore : 'Dieses Kapitel ist noch nicht geschrieben.')));
      }
    }
  }
}
