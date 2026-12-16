import { Big } from '../core/bignum';
import { ACHIEVEMENTS, type AchCond } from '../content/achievements';
import { totalBuildings } from './economy';
import { markDirty } from './modifiers';
import { challengeTiersDone } from './prestige';
import { pushLog, type GameState } from './state';

export function condMet(s: GameState, c: AchCond): boolean {
  switch (c.k) {
    case 'total': return (s.allTotal[c.res] ?? Big.ZERO).gte(c.amount);
    case 'owned': return (s.buildings[c.b] ?? 0) >= c.count;
    case 'eraBuildings': return totalBuildings(s, c.era) >= c.count;
    case 'era': return s.stats.maxEra >= c.era;
    case 'prestige': return (s.prestige[c.layer as keyof GameState['prestige']]?.count ?? 0) >= c.count;
    case 'challenges': return challengeTiersDone(s) >= c.count;
    case 'techs': return Object.keys(s.techs).length >= c.count;
    case 'clicks': return s.stats.clicks >= c.count;
    case 'projects': return s.stats.projectStages >= c.count;
    case 'expeditions': return s.exp.done >= c.count;
    case 'events': return s.events.decided >= c.count;
    case 'secret': return !!s.secrets[c.id];
  }
}

/** Checks secret conditions that depend on live state, then all achievements. Returns newly unlocked ids. */
export function checkAchievements(s: GameState, now = Date.now()): string[] {
  if ((s.buildings.spark_cell ?? 0) === 42) s.secrets.answer = 1;
  const h = new Date(now).getHours();
  if (h === 3) s.secrets.night = 1;
  if ((s.res.energy ?? Big.ZERO).isZero() && totalBuildings(s) >= 20) s.secrets.void_stare = 1;
  if (s.era >= 2 && totalBuildings(s) <= 30 && s.stats.maxEra <= 2) s.secrets.minimalist = 1;
  if (s.auto.rules.filter((r) => r.enabled).length >= 5) s.secrets.architect = 1;
  if (s.time.played >= 100 * 3600) s.secrets.loyal = 1;
  const fresh: string[] = [];
  for (const a of ACHIEVEMENTS) {
    if (s.achievements[a.id]) continue;
    if (condMet(s, a.cond)) {
      s.achievements[a.id] = Math.floor(s.time.played);
      fresh.push(a.id);
      pushLog(s, 'achievement', `Errungenschaft: ${a.name}`);
    }
  }
  if (fresh.length) markDirty(s);
  return fresh;
}
