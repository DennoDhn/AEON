/**
 * AEON balancing simulator. Plays the game headlessly with several bot
 * personalities over several horizons and writes a markdown report.
 *
 *   npm run balance                 # default matrix
 *   npm run balance -- quick        # short matrix (CI)
 *   npm run balance -- active 30d   # single bot, single horizon
 *   BALANCE_JOBS=2 npm run balance  # limit parallel child processes
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { BOTS, runBot, type BotKind, type BotStats } from '../src/balance/bot';
import { Big, formatBig } from '../src/core/bignum';
import { BUILDINGS } from '../src/content/buildings';
import { ERAS } from '../src/content/eras';
import { LAYERS } from '../src/content/prestige';
import { RESOURCES } from '../src/content/resources';
import { computeRates } from '../src/engine/economy';
import { challengeTiersDone } from '../src/engine/prestige';
import { CHALLENGE_COUNT } from '../src/content/challenges';
import { createState, type GameState } from '../src/engine/state';
import { simulateOffline } from '../src/engine/offline';
import { validateState } from '../src/save/serialize';
import { deserialize, serialize } from '../src/save/serialize';

const H = 3600, D = 86400;
const HORIZONS: Record<string, number> = { '10m': 600, '1h': H, '24h': D, '7d': 7 * D, '30d': 30 * D, '90d': 90 * D, '365d': 365 * D };

interface RunResult {
  bot: BotKind; horizon: string; wall: number; maxEra: number; eraTimes: Record<number, number>;
  prestiges: Record<string, number>; currencies: Record<string, string>; stall: number; issues: string[];
  boughtEver: Set<string>; topValue: [string, number][]; techs: number; achievements: number; finalLog: number; challenges: string;
}

function fmtT(sec: number): string {
  if (sec < 3600) return `${(sec / 60).toFixed(1)} min`;
  if (sec < 86400) return `${(sec / 3600).toFixed(1)} h`;
  return `${(sec / 86400).toFixed(1)} d`;
}

function topValueShare(s: GameState): [string, number][] {
  const rates = computeRates(s, 1);
  const out: [string, number][] = [];
  let total = 0;
  const vals: Record<string, number> = {};
  for (const [bid, outs] of Object.entries(rates.bOut)) {
    let v = Big.ZERO;
    for (const [r, amt] of Object.entries(outs)) v = v.add(amt.mul(Big.pow10(RESOURCES.find((x) => x.id === r)!.lv)));
    vals[bid] = v.log10();
  }
  const maxL = Math.max(...Object.values(vals), -Infinity);
  for (const [k, l] of Object.entries(vals)) { const w = Math.pow(10, l - maxL); vals[k] = w; total += w; }
  for (const [k, w] of Object.entries(vals)) out.push([k, w / total]);
  return out.sort((a, b) => b[1] - a[1]).slice(0, 5);
}

function run(bot: BotKind, horizon: string, seed: number): RunResult {
  const s = createState(seed, 0);
  const t0 = Date.now();
  const bought = new Set<string>();
  const st: BotStats = runBot(s, BOTS[bot], HORIZONS[horizon]!, seed);
  for (const k of Object.keys(st.purchases)) bought.add(k);
  const issues = validateState(s).map((i) => `${i.path}: ${i.problem}`);
  // round-trip save check
  try {
    const back = deserialize(serialize(s));
    if (back.era !== s.era || !back.res.energy!.eq(s.res.energy!)) issues.push('Save-Roundtrip weicht ab');
  } catch (e) { issues.push(`Save-Roundtrip-Fehler: ${(e as Error).message}`); }
  const currencies: Record<string, string> = {};
  for (const l of LAYERS) currencies[l.currency] = formatBig(s.res[l.currency] ?? Big.ZERO);
  let finalLog = 0;
  for (const r of RESOURCES) if (!r.meta) finalLog = Math.max(finalLog, (s.allTotal[r.id] ?? Big.ZERO).log10() + r.lv);
  return {
    bot, horizon, wall: (Date.now() - t0) / 1000, maxEra: s.stats.maxEra, eraTimes: s.stats.eraTimes, prestiges: st.prestiges,
    currencies, stall: st.longestStall, issues, boughtEver: bought, topValue: topValueShare(s), techs: Object.keys(s.techs).length,
    achievements: Object.keys(s.achievements).length, finalLog,
    challenges: `${challengeTiersDone(s)}/${CHALLENGE_COUNT} (${st.challengesStarted} gestartet, ${st.challengesFailed} abgebrochen)`,
  };
}

function offlineCheck(): string[] {
  // Same state simulated online (1s ticks) vs offline engine must agree closely.
  const lines: string[] = [];
  const a = createState(9, 0);
  runBot(a, BOTS.active, 1800, 3);
  const b = deserialize(serialize(a));
  const c = deserialize(serialize(a));
  const t0 = Date.now();
  for (let i = 0; i < 3600; i++) simulateOffline(b, 1, { maxSteps: 2 });
  const sum = simulateOffline(c, 3600);
  const cnt = (s: GameState) => Object.values(s.buildings).reduce((a, n) => a + n, 0);
  const row = (name: string, x: string, y: string, d: string) => lines.push(`| ${name} | ${x} | ${y} | ${d} |`);
  row('Gebäude gesamt', String(cnt(b)), String(cnt(c)), `${(Math.abs(cnt(b) - cnt(c)) / Math.max(1, cnt(b)) * 100).toFixed(2)} %`);
  row('Techs', String(Object.keys(b.techs).length), String(Object.keys(c.techs).length), '');
  row('Zeitalter', String(b.era), String(c.era), '');
  const vb = computeRates(b, 1).valueRate, vc = computeRates(c, 1).valueRate;
  row('Wertrate (log10)', vb.log10().toFixed(3), vc.log10().toFixed(3), Math.abs(vb.log10() - vc.log10()).toFixed(4));
  for (const r of ['energy', 'matter', 'data', 'metal']) {
    const x = b.allTotal[r]!, y = c.allTotal[r]!;
    row(`${r}: produziert gesamt`, formatBig(x), formatBig(y), Math.abs(x.log10() - y.log10()).toFixed(4));
    const pb = computeRates(b, 1).prod[r], pc = computeRates(c, 1).prod[r];
    if (pb && pc) row(`${r}: Produktion/s`, formatBig(pb), formatBig(pc), Math.abs(pb.log10() - pc.log10()).toFixed(4));
    row(`${r}: Bestand (Momentaufnahme)`, formatBig(b.res[r]!), formatBig(c.res[r]!), '(Sägezahn, s. u.)');
  }
  lines.push('', 'Der *Bestand* ist kein Kapazitätsmaß: Der Autokäufer gibt Ressourcen in Schüben aus, der Bestand ist daher ein Sägezahn,',
    'dessen Wert vom Messzeitpunkt relativ zum letzten Kauf abhängt (die frühere „Faktor-27-Abweichung“ bei Energie). Maßgeblich sind',
    'Gebäude, Techs, Wertrate, Produktion/s und Gesamtproduktion; diese sind per Regressionstest auf < 1 % bzw. Δlog10 < 0.02 abgesichert.');
  lines.push(`\nOffline-Engine: ${sum.steps} Schritte, ${sum.wallMs.toFixed(0)} ms für 1 h (Referenz ${Date.now() - t0} ms).`);
  return lines;
}

function extremeCheck(): string[] {
  const s = createState(5, 0);
  for (const r of RESOURCES) s.res[r.id] = Big.raw(9.99, 1e6);
  for (const b of BUILDINGS) s.buildings[b.id] = 5000;
  s.era = 12; s.stats.maxEra = 12;
  const out: string[] = [];
  try {
    simulateOffline(s, 7 * D);
    const issues = validateState(s);
    out.push(issues.length ? `Probleme: ${issues.map((i) => i.path).join(', ')}` : 'Keine NaN/Infinity/negativen Werte nach 7 d mit 1e1000000-Ressourcen und 5000 Gebäuden je Typ.');
    out.push(`Größte Ressource: ${formatBig(Object.values(s.res).reduce((a, b) => a.max(b)))}`);
  } catch (e) { out.push(`FEHLER: ${(e as Error).message}`); }
  return out;
}

const args = process.argv.slice(2);

// Quick mode: only the online/offline comparison.
if (args[0] === '--offline') {
  console.log(offlineCheck().join('\n'));
  process.exit(0);
}

// Child mode: run one configuration and print the result as JSON.
if (args[0] === '--one') {
  const r = run(args[1] as BotKind, args[2]!, Number(args[3]));
  process.stdout.write(JSON.stringify({ ...r, boughtEver: [...r.boughtEver] }));
  process.exit(0);
}

let matrix: [BotKind, string][] = [];
if (args[0] === 'quick') {
  matrix = [['active', '1h'], ['casual', '24h'], ['idle', '24h'], ['random', '1h']];
} else if (args.length === 2) {
  matrix = [[args[0] as BotKind, args[1]!]];
} else {
  const bots: BotKind[] = ['active', 'casual', 'idle', 'researcher', 'industrialist', 'optimizer', 'prestiger', 'random'];
  for (const b of bots) for (const h of ['10m', '1h', '24h', '7d']) matrix.push([b, h]);
  for (const b of ['active', 'casual', 'idle'] as BotKind[]) matrix.push([b, '30d']);
  for (const b of ['casual', 'idle'] as BotKind[]) matrix.push([b, '90d']);
  matrix.push(['idle', '365d']);
}

/** Runs the matrix in parallel child processes (one per CPU core, longest first). */
async function runMatrix(): Promise<RunResult[]> {
  const jobs = matrix.map((m, i) => ({ m, i, seed: 1000 + i })).sort((a, b) => HORIZONS[b.m[1]]! - HORIZONS[a.m[1]]!);
  const out: RunResult[] = new Array(matrix.length);
  const width = Math.max(1, Math.min(availableParallelism() - 0, Number(process.env.BALANCE_JOBS ?? 99)));
  let next = 0;
  const script = fileURLToPath(import.meta.url);
  async function worker(): Promise<void> {
    while (next < jobs.length) {
      const job = jobs[next++]!;
      const text = await new Promise<string>((resolve, reject) => {
        const child = spawn(process.execPath, [...process.execArgv, script, '--one', job.m[0], job.m[1], String(job.seed)], { stdio: ['ignore', 'pipe', 'inherit'] });
        let buf = '';
        child.stdout.on('data', (d) => (buf += d));
        child.on('close', (code) => (code === 0 ? resolve(buf) : reject(new Error(`${job.m.join(' ')} exit ${code}`))));
      });
      const r = JSON.parse(text) as RunResult & { boughtEver: string[] };
      out[job.i] = { ...r, boughtEver: new Set(r.boughtEver) };
      console.log(`${job.m[0]} ${job.m[1]}: era ${r.maxEra} (${r.wall.toFixed(1)} s) ${JSON.stringify(r.prestiges)}`);
    }
  }
  await Promise.all(Array.from({ length: width }, worker));
  return out;
}

const results: RunResult[] = await runMatrix();

const md: string[] = [];
md.push(`# AEON – Balancing-Bericht`, '', `Erzeugt: ${new Date().toISOString()}`, '');
md.push('## Fortschritt je Spielertyp und Zeitraum', '', '| Bot | Zeitraum | Max. Zeitalter | Zeitalter erreicht nach | Prestiges | Währungen | Längster Stillstand | Techs | Erfolge | Herausforderungen | Wall |', '|---|---|---|---|---|---|---|---|---|---|---|');
for (const r of results) {
  const eras = Object.entries(r.eraTimes).filter(([e]) => Number(e) > 1).map(([e, t]) => `Z${e}: ${fmtT(t)}`).join(', ');
  const cur = Object.entries(r.currencies).filter(([, v]) => v !== '0').map(([k, v]) => `${k} ${v}`).join(', ');
  md.push(`| ${r.bot} | ${r.horizon} | ${r.maxEra} – ${ERAS[r.maxEra - 1]!.name} | ${eras} | ${JSON.stringify(r.prestiges).replace(/[{}"]/g, '')} | ${cur} | ${fmtT(r.stall)} | ${r.techs} | ${r.achievements} | ${r.challenges} | ${r.wall.toFixed(1)} s |`);
}
md.push('', '## Dominante Produzenten (Anteil am Produktionswert am Ende)', '');
for (const r of results.filter((x) => ['7d', '30d', '90d', '365d'].includes(x.horizon))) {
  md.push(`- **${r.bot} ${r.horizon}:** ${r.topValue.map(([k, v]) => `${k} ${(v * 100).toFixed(0)} %`).join(', ')}`);
}
const ever = new Set<string>();
for (const r of results) for (const b of r.boughtEver) ever.add(b);
const never = BUILDINGS.filter((b) => !ever.has(b.id));
md.push('', '## Nie gekaufte Gebäude (über alle Läufe)', '', never.length ? never.map((b) => `- ${b.name} (Zeitalter ${b.era})`).join('\n') : 'Keine – alle Gebäude wurden von mindestens einem Bot genutzt.');
md.push('', '## Zustandsprüfungen', '');
const allIssues = results.flatMap((r) => r.issues.map((i) => `${r.bot}/${r.horizon}: ${i}`));
md.push(allIssues.length ? allIssues.map((i) => `- ${i}`).join('\n') : 'Alle Läufe: keine NaN-, Infinity- oder Negativwerte, Save-Roundtrip identisch.');
md.push('', '## Online- vs. Offline-Simulation (1 h, gleicher Startzustand)', '', '| Kennzahl | 3600 Einzelschritte | Offline-Engine | Abweichung |', '|---|---|---|---|', ...offlineCheck());
md.push('', '## Extremwerte', '', ...extremeCheck().map((l) => `- ${l}`));
mkdirSync('reports', { recursive: true });
writeFileSync('reports/balance-report.md', md.join('\n') + '\n');
console.log('\nBericht: reports/balance-report.md');
