/**
 * Campaign panel: current chapter with its missions (direct "Los" navigation),
 * side mission, advisor hints, repeatable tasks, long-term goals and the list
 * of completed chapters. Skippable, can be hidden and reopened at any time.
 */
import {
  CHAPTERS, LONG_GOALS, REPEATS, canClaimRepeat, chapterDone, claimRepeat, currentChapter, done, progressOf, repeatNeed, rewardText, skipChapter, skipped,
  type MissionDef,
} from '../../engine/campaign';
import { advise } from '../advisor';
import { confirmModal } from '../modal';
import { fmtCount, h, setText } from '../dom';
import { ico, resGlyph } from '../icons';
import { Panel } from '../panel';
import { RES_BY_ID } from '../../content/resources';

export class CampaignPanel extends Panel {
  id = 'campaign';
  title = 'Kampagne';
  icon = 'target';

  override badge(): boolean { return REPEATS.some((r) => canClaimRepeat(this.s, r)); }

  override structure(): string {
    const s = this.s;
    const c = currentChapter(s);
    return [c?.id ?? 'end', Object.keys(s.campaign.done).length, s.campaign.hidden, REPEATS.map((r) => `${s.campaign.reps[r.id] ?? 0}${canClaimRepeat(s, r) ? '!' : ''}`).join(','), s.era].join('|');
  }

  private mission(m: MissionDef, side = false): HTMLElement {
    const s = this.s;
    const ok = done(s, m.id);
    const bar = h('i');
    const num = h('span', { class: 'num mprog' });
    const el = h('div', { class: `mcard${ok ? ' done' : ''}${side ? ' side' : ''}`, 'data-m': m.id },
      h('span', { class: 'mchk' }, ok ? ico('check', 16) : ico(side ? 'star' : 'target', 16)),
      h('div', { class: 'mbody' },
        h('b', null, m.title),
        h('p', { class: 'small' }, m.text),
        h('div', { class: 'mmeta' }, h('span', { class: 'mbar' }, bar), num),
        h('small', { class: 'muted' }, ok ? (skipped(s, m.id) ? 'Übersprungen' : 'Erledigt') : `Belohnung: ${rewardText(s, m.reward) || '—'}`)),
      ok || !m.go ? null : h('button', { class: 'btn sm primary mgo', onclick: () => this.app.goMission(m) }, 'Los'));
    this.bind(() => {
      const p = m.goal(s);
      const f = ok ? 1 : progressOf(s, m);
      bar.style.width = `${(f * 100).toFixed(1)}%`;
      setText(num, ok ? '✓' : p.log ? `${Math.round(f * 100)} %` : `${fmtCount(Math.floor(p.have))}/${fmtCount(p.need)}`);
    });
    return el;
  }

  build(): void {
    const s = this.s;
    const c = currentChapter(s);
    const doneCh = CHAPTERS.filter((x) => chapterDone(s, x));
    // current chapter
    if (c) {
      const fr = c.missions.filter((m) => done(s, m.id)).length;
      this.el.append(h('div', { class: 'chead' },
        h('small', { class: 'muted' }, `Kapitel ${c.n} von ${CHAPTERS.length} · ${c.sub}`),
        h('h3', null, c.title),
        h('p', { class: 'small' }, c.story),
        h('div', { class: 'cdots' }, ...CHAPTERS.map((x) => h('i', { class: chapterDone(s, x) ? 'on' : x === c ? 'cur' : '' })), h('span', { class: 'muted tiny' }, `${fr}/${c.missions.length}`))));
      this.el.append(h('div', { class: 'mlist' }, ...c.missions.map((m) => this.mission(m))));
      if (c.side.length) {
        this.el.append(h('h4', { class: 'sec' }, 'Nebenmission'));
        this.el.append(h('div', { class: 'mlist' }, ...c.side.map((m) => this.mission(m, true))));
      }
      this.el.append(h('div', { class: 'row wrap camp-act' },
        h('button', { class: 'btn sm ghost', onclick: async () => {
          if (!(await confirmModal(`Kapitel ${c.n} überspringen?`, [h('p', null, 'Die restlichen Hauptmissionen gelten als erledigt – ohne Belohnung. Dein Spielstand ändert sich sonst nicht.')], 'Überspringen'))) return;
          skipChapter(s);
          this.app.toast(`Kapitel ${c.n} übersprungen.`, 'info');
          this.invalidate();
        } }, ico('skip', 14), ' Kapitel überspringen'),
        h('button', { class: 'btn sm ghost', onclick: () => { s.campaign.hidden = !s.campaign.hidden; this.app.toast(s.campaign.hidden ? 'Kampagne ausgeblendet – jederzeit hier unter „Mehr → Kampagne“ wieder einblendbar.' : 'Kampagne eingeblendet.', 'info'); this.invalidate(); } },
          ico(s.campaign.hidden ? 'eye' : 'hide', 14), s.campaign.hidden ? ' Missionen anzeigen' : ' Missionen ausblenden'),
        h('button', { class: 'btn sm ghost', onclick: () => this.app.showChapterCard(c, true) }, ico('play', 14), ' Kapiteltext')));
    } else {
      this.el.append(h('div', { class: 'chead' }, h('h3', null, 'Kampagne abgeschlossen'), h('p', { class: 'small' }, 'Alle 15 Kapitel liegen hinter dir. Langzeitziele und wiederholbare Aufgaben bleiben.')));
    }

    // advisor
    const hints = advise(s, this.game.rates).slice(0, 4);
    if (hints.length) {
      this.el.append(h('h4', { class: 'sec' }, 'Berater'));
      this.el.append(h('div', { class: 'advice compact' }, ...hints.map((x) => h('div', { class: `hint k-${x.kind}` },
        h('span', { class: 'hi' }, x.res ? resGlyph(x.res, 16, RES_BY_ID[x.res]?.color) : ico('advisor', 16)),
        h('div', { class: 'hb' }, h('b', null, x.title), h('p', null, x.why)),
        x.action ? h('button', { class: 'btn sm', onclick: () => this.app.runHint(x) }, x.action.label) : null))));
    }

    // repeatable tasks
    this.el.append(h('h4', { class: 'sec' }, 'Wiederholbare Aufgaben'));
    this.el.append(h('div', { class: 'mlist' }, ...REPEATS.map((r) => {
      const reps = s.campaign.reps[r.id] ?? 0;
      const need = repeatNeed(r, reps);
      const can = canClaimRepeat(s, r);
      const bar = h('i'); const num = h('span', { class: 'num mprog' });
      this.bind(() => { const v = r.measure(s); bar.style.width = `${Math.min(100, (v / need) * 100).toFixed(1)}%`; setText(num, `${fmtCount(Math.min(v, need))}/${fmtCount(need)}`); });
      return h('div', { class: `mcard rep${can ? ' ready' : ''}`, 'data-r': r.id },
        h('span', { class: 'mchk' }, ico('recent', 16)),
        h('div', { class: 'mbody' }, h('b', null, `${r.title}${reps ? ` · Stufe ${reps + 1}` : ''}`), h('p', { class: 'small' }, r.text),
          h('div', { class: 'mmeta' }, h('span', { class: 'mbar' }, bar), num), h('small', { class: 'muted' }, `Belohnung: ${rewardText(s, r.reward)}`)),
        h('button', { class: `btn sm ${can ? 'gold' : 'ghost'} mclaim`, disabled: !can, onclick: () => { if (claimRepeat(s, r.id)) { this.app.toast(`${r.title}: ${rewardText(s, r.reward)}`, 'good'); this.app.audio.play('achievement'); this.invalidate(); } } }, can ? 'Abholen' : '…'));
    })));

    // long-term goals
    this.el.append(h('h4', { class: 'sec' }, 'Langzeitziele'));
    this.el.append(h('div', { class: 'mlist' }, ...LONG_GOALS.map((m) => this.mission(m, true))));

    // completed chapters
    if (doneCh.length) {
      this.el.append(h('h4', { class: 'sec' }, `Abgeschlossene Kapitel (${doneCh.length})`));
      this.el.append(h('div', { class: 'chdone' }, ...doneCh.map((x) => h('button', { class: 'chd', onclick: () => this.app.showChapterCard(x, true) },
        h('b', null, String(x.n)), h('span', null, x.title), h('small', null, x.missions.every((m) => skipped(s, m.id)) ? 'übersprungen' : x.sub)))));
    }
  }
}
