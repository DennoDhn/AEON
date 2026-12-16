import { CHALLENGE_BASES, CHALLENGE_GOALS, challengeDesc } from '../../content/challenges';
import { ERAS } from '../../content/eras';
import { hasFeature } from '../../engine/modifiers';
import { abandonChallenge, canEnterChallenge, challengeTiersDone, enterChallenge } from '../../engine/prestige';
import { fmtTime, h, setText } from '../dom';
import { confirmModal } from '../modal';
import { Panel } from '../panel';

export class ChallengesPanel extends Panel {
  id = 'challenges';
  title = 'Herausforderungen';
  icon = 'challenges';
  override wide = true;

  override visible(): boolean { return hasFeature(this.s, 'challenges'); }

  override structure(): string {
    const s = this.s;
    return [s.challenge.active, s.challenge.tier, JSON.stringify(s.challenge.completed), hasFeature(s, 'challenges')].join('|');
  }

  build(): void {
    const s = this.s;
    const total = CHALLENGE_BASES.length * CHALLENGE_GOALS.length;
    this.el.append(h('p', { class: 'small muted' }, `Herausforderungen starten einen Rebirth unter besonderen Regeln (ohne Echo-Gewinn). Erreiche das Zielzeitalter, um eine dauerhafte Belohnung zu erhalten. Abgeschlossen: ${challengeTiersDone(s)} / ${total} Stufen.`));
    if (!hasFeature(s, 'challenges')) {
      this.el.append(h('p', { class: 'warn' }, 'Gesperrt: Herausforderungen werden durch die Echo-Verbesserung „Prüfungen“ freigeschaltet.'));
      return;
    }
    if (s.challenge.active) {
      const c = CHALLENGE_BASES.find((x) => x.id === s.challenge.active)!;
      const goal = CHALLENGE_GOALS[s.challenge.tier]!;
      const timer = h('span', { class: 'small' });
      const rules = c.rules(s.challenge.tier);
      this.bind(() => setText(timer, rules.timeLimit ? `Verbleibend: ${fmtTime(rules.timeLimit - this.s.time.run)}` : `Laufzeit: ${fmtTime(this.s.time.run)}`));
      this.el.append(h('div', { class: 'card prestige', style: '--lc:#ff5577' }, h('h3', null, `Aktiv: ${c.name} – Stufe ${s.challenge.tier + 1}`),
        h('p', null, challengeDesc(c, s.challenge.tier)), h('p', { class: 'small' }, `Ziel: Zeitalter ${goal} (${ERAS[goal - 1]!.name}) erreichen.`), timer,
        h('button', { class: 'btn small danger', onclick: async () => {
          if (!(await confirmModal('Herausforderung abbrechen?', [h('p', null, 'Der Durchlauf wird wie bei einem Rebirth zurückgesetzt. Die Belohnung erhältst du nicht.'), h('p', { class: 'tiny muted' }, 'Ein Wiederherstellungspunkt wird angelegt.')], 'Abbrechen', true))) return;
          await this.game.backup(`Vor Abbruch ${c.name}`);
          if (abandonChallenge(this.game.state)) { this.game.refreshRates(); this.invalidate(); }
        } }, 'Herausforderung abbrechen')));
    }
    for (const c of CHALLENGE_BASES) {
      const done = s.challenge.completed[c.id] ?? 0;
      const row = h('div', { class: 'row wrap', style: 'gap:6px' });
      CHALLENGE_GOALS.forEach((goal, tier) => {
        const ok = canEnterChallenge(s, c.id, tier);
        const isDone = done > tier;
        row.append(h('button', { class: `btn small ${isDone ? 'ghost good' : ok ? 'primary' : 'ghost'}`, disabled: !ok || !!s.challenge.active, title: challengeDesc(c, tier),
          onclick: async () => {
            if (!(await confirmModal(`${c.name} (Stufe ${tier + 1}) starten?`, [h('p', null, challengeDesc(c, tier)), h('p', { class: 'small' }, `Ziel: Zeitalter ${goal}. Dein aktueller Durchlauf wird wie bei einem Rebirth zurückgesetzt – ohne Echo-Gewinn.`), h('p', { class: 'tiny muted' }, 'Ein Wiederherstellungspunkt wird angelegt.')], 'Starten', true))) return;
            await this.game.backup(`Vor Herausforderung ${c.name}`);
            if (enterChallenge(this.game.state, c.id, tier)) { this.app.audio.play('prestige'); this.game.refreshRates(); this.invalidate(); }
          } }, `${isDone ? '✓ ' : ok ? '' : 'Gesperrt · '}Stufe ${tier + 1} → Z${goal}`));
      });
      this.el.append(h('div', { class: 'card' }, h('div', { class: 'row' }, h('h3', null, c.name), h('span', { class: 'spacer' }), h('span', { class: 'pill gold' }, `${done}/3`)),
        h('p', { class: 'small' }, challengeDesc(c, Math.min(done, 2))), h('p', { class: 'small good' }, `Belohnung: ${c.rewardText}`), row));
    }
  }
}
