// End-to-end test against the production build (vite preview).
// Usage: npm run build && npm run e2e   (starts its own preview server)
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { loadPlaywright } from './pw.mjs';

const PORT = 4179;
const BASE = `http://localhost:${PORT}/`;
const SHOTS = new URL('../reports/e2e/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore', detached: true });
await new Promise((r) => setTimeout(r, 2500));

const { chromium } = await loadPlaywright();
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const results = [];
let failed = 0;
const errors = [];

async function test(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push(`✓ ${name} (${Date.now() - t0} ms)`);
  } catch (e) {
    failed++;
    results.push(`✗ ${name}: ${e.message.split('\n')[0]}`);
  }
}
function assert(c, msg) { if (!c) throw new Error(msg); }

const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

const ev = (f, arg) => page.evaluate(f, arg);

await test('Boot: UI und Spielstand laden', async () => {
  await page.goto(BASE);
  await page.waitForSelector('#boot', { state: 'detached', timeout: 15000 });
  await page.waitForSelector('.topbar');
  const era = await ev(() => window.aeon.game.state.era);
  assert(era === 1, `era ${era}`);
});

await test('Renderer läuft (WebGL, FPS > 0)', async () => {
  await page.waitForTimeout(2500);
  const fps = await ev(() => window.aeon.app.world?.fps ?? 0);
  assert(fps > 0, `fps ${fps}`);
});

await test('Impuls erzeugt Energie', async () => {
  const before = await ev(() => window.aeon.game.state.res.energy.toNumber());
  for (let i = 0; i < 5; i++) await page.click('.pulse');
  const after = await ev(() => window.aeon.game.state.res.energy.toNumber());
  assert(after > before, `${before} -> ${after}`);
});

await test('Gebäude kaufen über Bau-Menü', async () => {
  await page.click('.tabbar button[data-tab=build]');
  await page.waitForSelector('.bcard');
  await ev(() => { const g = window.aeon.game; g.state.res.energy = g.state.res.energy.constructor.fromNumber(500); });
  await page.waitForTimeout(300);
  await page.locator('.bcard .btn.primary').first().click();
  const n = await ev(() => window.aeon.game.state.buildings.spark_cell ?? 0);
  assert(n >= 1, `spark_cell ${n}`);
  await page.screenshot({ path: SHOTS + '01-build.png' });
});

await test('Produktion läuft über Zeit', async () => {
  const a = await ev(() => window.aeon.game.state.runTotal.energy.toNumber());
  await page.waitForTimeout(1500);
  const b = await ev(() => window.aeon.game.state.runTotal.energy.toNumber());
  assert(b > a, `${a} -> ${b}`);
});

const panels = ['build', 'research', 'automation', 'expansion', 'prestige', 'more', 'challenges', 'achievements', 'stats', 'archive', 'settings', 'dev'];
await test('Testprofil „Fortgeschritten“ laden', async () => {
  await ev(() => window.aeon.loadProfile('advanced'));
  await page.waitForTimeout(800);
  const s = await ev(() => ({ era: window.aeon.game.state.era, test: window.aeon.game.state.meta.isTest }));
  assert(s.era === 6 && s.test, JSON.stringify(s));
});

for (const p of panels) {
  await test(`Panel „${p}“ öffnet ohne Fehler`, async () => {
    const before = errors.length;
    await ev((id) => window.aeon.app.open(id), p);
    await page.waitForTimeout(500);
    const html = await page.locator('.drawer .drawer-body').innerHTML();
    assert(html.length > 50, 'leer');
    assert(!html.includes('Fehler beim Aufbau'), 'Panel-Fehler');
    assert(errors.length === before, errors.slice(before).join(' | '));
    await page.screenshot({ path: `${SHOTS}panel-${p}.png` });
  });
}

await test('Forschung: Baumansicht', async () => {
  await ev(() => window.aeon.app.open('research'));
  await page.getByText('Baum', { exact: true }).click();
  await page.waitForSelector('.tnode');
  await page.screenshot({ path: SHOTS + 'research-tree.png' });
});

await test('Regel-Editor: Regel anlegen', async () => {
  await ev(() => window.aeon.app.open('automation'));
  const n0 = await ev(() => window.aeon.game.state.auto.rules.length);
  await page.getByText('+ Regel').click();
  await page.waitForTimeout(400);
  const n1 = await ev(() => window.aeon.game.state.auto.rules.length);
  assert(n1 === n0 + 1, `${n0} -> ${n1}`);
  await page.screenshot({ path: SHOTS + 'rules.png' });
});

await test('Alle 12 Ära-Welten rendern', async () => {
  await ev(() => window.aeon.app.close());
  for (let e = 1; e <= 12; e++) {
    await ev((n) => window.aeon.app.world.showEra(n, true, 'instant'), e);
    await page.waitForTimeout(1500);
    const st = await ev(() => ({ view: window.aeon.app.world.view, calls: Number(window.aeon.app.world.info()['Draw Calls']) }));
    assert(st.view === e && st.calls > 3, `era ${e}: ${JSON.stringify(st)}`);
    await page.screenshot({ path: `${SHOTS}era-${String(e).padStart(2, '0')}.png` });
  }
  await ev(() => window.aeon.app.world.followEra());
  assert(errors.length === 0, errors.join(' | '));
});

await test('Offline-Simulation 1 h liefert Zusammenfassung', async () => {
  const sum = await ev(async () => {
    const s = await window.aeon.game.runOffline(3600, false);
    return { secs: s.seconds, steps: s.steps };
  });
  assert(sum.secs === 3600 && sum.steps > 10, JSON.stringify(sum));
});

await test('Prestige: Rebirth durchführen', async () => {
  await ev(() => window.aeon.app.open('prestige'));
  await page.waitForTimeout(300);
  const echoes0 = await ev(() => window.aeon.game.state.res.echoes.toNumber());
  await page.locator('.card.prestige .btn.gold').click();
  await page.locator('.modal .btn.gold').click();
  await page.waitForTimeout(800);
  const st = await ev(() => ({ era: window.aeon.game.state.era, echoes: window.aeon.game.state.res.echoes.toNumber() }));
  assert(st.echoes > echoes0 && st.era <= 2, JSON.stringify(st));
});

await test('Sequenz: erstes Rebirth zeigt Filmsequenz, Überspringen funktioniert', async () => {
  await page.waitForSelector('.seq', { timeout: 3000 });
  const title = await page.locator('.seq-title').innerText();
  assert(/R\s*E\s*B\s*I\s*R\s*T\s*H/i.test(title.replace(/\n/g, '')), title);
  await page.locator('.seq-skip').click();
  await page.waitForSelector('.seq', { state: 'detached', timeout: 3000 });
  const inSeq = await ev(() => document.body.classList.contains('in-seq'));
  assert(!inSeq, 'body.in-seq still set');
});

await test('Berater: Hinweise aus dem Spielstand, Aktion ausführbar', async () => {
  await ev(() => window.aeon.app.close());
  const hints = await ev(() => window.aeon.app.hints.map((h) => h.id));
  assert(hints.length > 0, 'no hints');
  await page.click('.guide');
  await page.waitForSelector('.modal .advice .hint');
  await page.locator('.modal .btn.primary').click();
});

await test('Welt-Steuerung: Ära-Ansicht, Kinomodus an/aus', async () => {
  await page.click('.wdock .d-world');
  await page.waitForSelector('.wsheet.open .ws-era');
  await page.locator('.wsheet .ws-era').first().click();
  await page.waitForTimeout(300);
  const view = await ev(() => window.aeon.app.world?.view);
  assert(view === 1, `view ${view}`);
  await ev(() => window.aeon.app.setCinematic(true));
  assert(await ev(() => document.body.classList.contains('cinematic')), 'cinematic not set');
  await page.keyboard.press('Escape');
  assert(!(await ev(() => document.body.classList.contains('cinematic'))), 'cinematic not left');
  await ev(() => { window.aeon.app.toggleWorldSheet(false); window.aeon.app.world?.followEra(); });
});

await test('Speichern + Neuladen behält Fortschritt (IndexedDB)', async () => {
  await ev(() => window.aeon.game.save('manual'));
  const echoes = await ev(() => window.aeon.game.state.res.echoes.toNumber());
  await page.reload();
  await page.waitForSelector('#boot', { state: 'detached', timeout: 15000 });
  const after = await ev(() => window.aeon.game.state.res.echoes.toNumber());
  assert(Math.abs(after - echoes) / Math.max(1, echoes) < 0.01, `${echoes} vs ${after}`);
});

for (const prof of ['corrupt', 'oldV1', 'extreme', 'endgame']) {
  await test(`Testprofil „${prof}“ lädt robust`, async () => {
    const before = errors.length;
    await ev((p) => window.aeon.loadProfile(p), prof);
    await page.waitForTimeout(1500);
    const s = await ev(() => {
      const st = window.aeon.game.state;
      const bad = Object.entries(st.res).filter(([, v]) => !Number.isFinite(v.m) || !Number.isFinite(v.e) || v.m < 0).map(([k]) => k);
      return { era: st.era, bad, version: st.version };
    });
    assert(s.bad.length === 0, `ungültige Ressourcen: ${s.bad}`);
    assert(s.era >= 1 && s.era <= 12, `era ${s.era}`);
    assert(errors.length === before, errors.slice(before).join(' | '));
    await ev(() => window.aeon.app.open('stats'));
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SHOTS}profile-${prof}.png` });
  });
}

await test('Export/Import Roundtrip', async () => {
  const r = await ev(async () => {
    const g = window.aeon.game;
    const text = await window.aeon.exportSave();
    const era = g.state.era, played = g.state.time.played;
    await window.aeon.importSave(text);
    return { ok: text.startsWith('AEON1:'), era, era2: g.state.era, played, played2: g.state.time.played };
  });
  assert(r.ok && r.era === r.era2 && Math.abs(r.played - r.played2) < 2, JSON.stringify(r));
  const bad = await ev(async () => { try { await window.aeon.importSave('AEON1:abc:kaputt'); return 'akzeptiert'; } catch (e) { return 'abgelehnt'; } });
  assert(bad === 'abgelehnt', 'beschädigter Import wurde akzeptiert');
});

await test('PWA: Service Worker aktiv und Offline-Neustart', async () => {
  await page.goto(BASE);
  await page.waitForSelector('#boot', { state: 'detached', timeout: 15000 });
  const ready = await ev(async () => { const r = await navigator.serviceWorker.ready; return !!r.active; });
  assert(ready, 'kein aktiver SW');
  await page.reload();
  await page.waitForTimeout(1000);
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForSelector('#boot', { state: 'detached', timeout: 15000 });
  const era = await ev(() => window.aeon.game.state.era);
  await ctx.setOffline(false);
  assert(era >= 1, 'kein Spielstand offline');
});

await test('Desktop-Layout', async () => {
  const p2 = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await p2.goto(BASE);
  await p2.waitForSelector('#boot', { state: 'detached', timeout: 15000 });
  await p2.evaluate(() => window.aeon.app.open('build'));
  await p2.waitForTimeout(1500);
  await p2.screenshot({ path: SHOTS + 'desktop.png' });
  await p2.close();
});

await test('Keine Laufzeitfehler insgesamt', async () => {
  const real = errors.filter((e) => !/GPU stall|GL Driver/.test(e));
  assert(real.length === 0, real.slice(0, 5).join(' | '));
});

await browser.close();
try { process.kill(-server.pid, 'SIGTERM'); } catch { server.kill(); }
console.log(results.join('\n'));
console.log(`\n${results.length - failed}/${results.length} bestanden`);
process.exit(failed ? 1 : 0);
