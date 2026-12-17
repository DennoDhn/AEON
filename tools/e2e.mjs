// End-to-end test against the production build (vite preview).
// Usage: npm run build && npm run e2e   (starts its own preview server)
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { loadPlaywright } from './pw.mjs';

// E2E_PORT: test an already running server (e.g. a static copy of dist) instead of starting vite preview
const PORT = Number(process.env.E2E_PORT ?? 4179);
const BASE = `http://localhost:${PORT}/`;
const SHOTS = new URL('../reports/e2e/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

const server = process.env.E2E_PORT ? null : spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore', detached: true });
if (server) await new Promise((r) => setTimeout(r, 2500));

const { chromium } = await loadPlaywright();
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const results = [];
let failed = 0;
const errors = [];

// ONLY=<regex> runs just the matching tests (plus the boot test they rely on)
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY, 'i') : null;
async function test(name, fn) {
  if (ONLY && !ONLY.test(name) && !name.startsWith('Boot')) return;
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
/** a fresh game opens with the chapter-1 card: start the campaign through its button (real tap/click) */
async function intro(p) {
  const b = p.locator('.modal-back .btn.primary', { hasText: 'Los geht' });
  try { await b.waitFor({ timeout: 3000 }); } catch { return false; }
  if (await p.evaluate(() => matchMedia('(pointer: coarse)').matches)) await b.tap(); else await b.click();
  await p.waitForTimeout(300);
  return true;
}

const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

const ev = (f, arg) => page.evaluate(f, arg);

await test('Boot: UI und Spielstand laden', async () => {
  await page.goto(BASE);
  await page.waitForSelector('#boot', { state: 'detached', timeout: 15000 });
  await intro(page);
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

await test('Speicher: drei Runden durch alle 12 Zeitalter, GPU-Ressourcen bleiben gleich', async () => {
  await ev(() => window.aeon.app.close());
  const res = [];
  for (let round = 0; round < 3; round++) {
    for (let e = 1; e <= 12; e++) { await ev((n) => window.aeon.app.world.showEra(n, true, 'instant'), e); await page.waitForTimeout(400); }
    await ev(() => window.aeon.app.world.showEra(1, true, 'instant'));
    await page.waitForTimeout(800);
    res.push(await ev(() => { const i = window.aeon.app.world.info(); return { geo: Number(i['Geometrien']), tex: Number(i['Texturen']), prog: Number(i['Shader-Programme']) }; }));
  }
  await ev(() => window.aeon.app.world.followEra());
  assert(res[1].geo === res[2].geo && res[1].tex === res[2].tex && res[2].prog <= res[1].prog + 1, `Ressourcen je Runde: ${JSON.stringify(res)}`);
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
  try { await page.waitForSelector('.seq', { timeout: 6000 }); } catch {
    const d = await ev(() => ({ body: document.body.className, modal: document.querySelector('.modal')?.innerText.slice(0, 120), toasts: [...document.querySelectorAll('.toast')].map((t) => t.innerText.slice(0, 60)), fresh: window.aeon.game.state.relics.fresh, prestige: window.aeon.game.state.prestige.rebirth.count }));
    throw new Error(`keine Sequenz: ${JSON.stringify(d)}`);
  }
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
  // campaign + advisor overview via the guide's side button; advisor's full sheet via its key
  await page.click('.guide .g-more');
  await page.waitForSelector('.drawer.open .advice .hint');
  await ev(() => window.aeon.app.close());
  await page.keyboard.press('a');
  await page.waitForSelector('.modal .advice .hint');
  await page.locator('.modal .btn.primary').click();
});

await test('Welt-Steuerung: Atlas, Kinomodus an/aus', async () => {
  await page.click('.wdock .d-world');
  await page.waitForSelector('.wsheet.open .ws-node');
  await page.locator('.wsheet .ws-node', { hasText: 'Erste Basis' }).first().click();
  await page.waitForTimeout(2500);
  const place = await ev(() => window.aeon.app.place);
  assert(place === 's_base', `place ${place}`);
  await ev(() => window.aeon.app.setCinematic(true));
  assert(await ev(() => document.body.classList.contains('cinematic')), 'cinematic not set');
  await page.keyboard.press('Escape');
  assert(!(await ev(() => document.body.classList.contains('cinematic'))), 'cinematic not left');
  await ev(() => { window.aeon.app.toggleWorldSheet(false); window.aeon.app.world?.followEra(); });
});

// ---------------------------------------------------------------- world system (Phase III)
await test('Welt: frisches Spiel – Anlage bauen, in der Welt wählen, Betriebsmodus ändert Produktion', async () => {
  await ev(() => window.aeon.loadProfile('fresh'));
  assert(await intro(page), 'Startkarte nach neuem Spiel fehlt');
  await ev(() => document.querySelectorAll('.modal-back').forEach((m) => m.remove()));
  await ev(() => { window.aeon.game.state.res.energy = window.aeon.game.state.res.energy.add(50); });
  await ev(() => window.aeon.app.open('build'));
  await page.locator('.bcard .bbuy .btn.primary:not([disabled])').first().click();
  await ev(() => window.aeon.app.close());
  await page.waitForSelector('.bpin', { timeout: 8000 });
  await page.waitForTimeout(600);
  await page.locator('.bpin').first().click();
  await page.waitForSelector('.drawer.open .mul-tbl');
  const id = await ev(() => window.aeon.app.current?.id);
  assert(id === 'facility', `panel ${id}`);
  const r0 = await ev(() => window.aeon.game.rates.net.energy.toNumber());
  await page.locator('.ctl .seg button', { hasText: 'Volllast' }).click();
  await page.waitForTimeout(400);
  const r1 = await ev(() => window.aeon.game.rates.net.energy.toNumber());
  assert(Math.abs(r1 / r0 - 1.5) < 0.01, `${r0} -> ${r1}`);
  await page.screenshot({ path: SHOTS + 'world-facility.png' });
});

await test('Welt: Ebene hinauf, Gebiet erkunden und erschließen, dort bauen, zurück zur Basis', async () => {
  await ev(() => window.aeon.app.close());
  await page.click('.pb-up');
  await page.waitForTimeout(2500);
  assert(await ev(() => window.aeon.app.place) === 'r_valley', 'nicht in der Region');
  await ev(() => { window.aeon.game.state.res.data = window.aeon.game.state.res.data.add(100); });
  await page.waitForSelector('.npin[data-id="s_vents"]');
  await page.click('.npin[data-id="s_vents"]');
  await page.waitForSelector('.pl-open .btn.primary:not([disabled])');
  await page.click('.pl-open .btn.primary');
  await ev(() => { window.aeon.game.speed = 50; });
  await page.waitForFunction(() => !window.aeon.game.state.world.scan, null, { timeout: 20000 });
  await ev(() => { window.aeon.game.speed = 1; const s = window.aeon.game.state; s.res.energy = s.res.energy.add(1e6); s.res.matter = s.res.matter.add(1e6); s.res.data = s.res.data.add(1e4); });
  await page.waitForSelector('.pl-open .btn.primary:not([disabled])', { timeout: 5000 });
  await page.click('.pl-open .btn.primary');
  await page.waitForTimeout(2500);
  assert(await ev(() => window.aeon.app.place) === 's_vents', 'neues Gebiet nicht betreten');
  await ev(() => window.aeon.app.openPlace('s_vents'));
  await page.locator('.blist .btn.primary:not([disabled])').first().click();
  const n = await ev(() => Object.values(window.aeon.game.state.world.sites.s_vents.b).reduce((a, b) => a + b, 0));
  assert(n >= 1, 'keine Anlage im neuen Gebiet');
  await page.screenshot({ path: SHOTS + 'world-new-site.png' });
  await ev(() => window.aeon.app.close());
  await page.click('.wdock .d-world');
  await page.locator('.wsheet .ws-node', { hasText: 'Erste Basis' }).first().click();
  await page.waitForTimeout(2500);
  assert(await ev(() => window.aeon.app.place) === 's_base', 'Basis nicht wieder besucht');
  await ev(() => window.aeon.app.toggleWorldSheet(false));
});

await test('Welt: Regionalverwaltung erschließt und verwaltet selbständig', async () => {
  await ev(() => window.aeon.loadProfile('bot10m'));
  await page.waitForTimeout(800);
  await ev(() => document.querySelectorAll('.modal-back').forEach((m) => m.remove()));
  // the 10-minute bot sits right at the era-3 threshold; region governance needs era 3
  await ev(async () => { const s = window.aeon.game.state; if (s.era < 3) { (await window.aeon.devTools()).setEra(s, 3); window.aeon.game.refreshRates(); } });
  const before = await ev(() => Object.keys(window.aeon.game.state.world.sites).filter((k) => ['s_campus', 's_crater', 's_lanth'].includes(k)).length);
  for (let i = 0; i < 20 && await page.$('.seq'); i++) { await page.click('.seq-skip').catch(() => {}); await page.waitForTimeout(250); }
  await ev(() => window.aeon.app.openPlace('r_tech'));
  await page.click('.gov .toggle');
  await ev(() => { window.aeon.game.speed = 40; });
  await page.waitForFunction((b) => Object.keys(window.aeon.game.state.world.sites).filter((k) => ['s_campus', 's_crater', 's_lanth'].includes(k)).length > b, before, { timeout: 60000 });
  await ev(() => { window.aeon.game.speed = 1; });
});

await test('Welt: alle Maßstabsebenen rendern (Standort bis Multiversum)', async () => {
  await ev(() => window.aeon.loadProfile('allEras'));
  await page.waitForTimeout(800);
  await ev(() => document.querySelectorAll('.modal-back').forEach((m) => m.remove()));
  for (const id of ['s_base', 'r_valley', 'c_kerrah', 'p_home', 'sys_home', 'g_home', 'u_prime', 'mv', 's_omega']) {
    await ev((i) => window.aeon.app.world.showNode(i, true, 'instant'), id);
    await page.waitForTimeout(500);
    const at = await ev(() => window.aeon.app.place);
    assert(at === id, `${id} -> ${at}`);
  }
  await ev(() => window.aeon.app.world.followEra());
});

await test('Speichern + Neuladen behält Fortschritt (IndexedDB)', async () => {
  await ev(() => window.aeon.game.save('manual'));
  const echoes = await ev(() => window.aeon.game.state.res.echoes.toNumber());
  await page.reload();
  await page.waitForSelector('#boot', { state: 'detached', timeout: 15000 });
  await intro(page);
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
  await intro(page);
  const ready = await ev(async () => { const r = await navigator.serviceWorker.ready; return !!r.active; });
  assert(ready, 'kein aktiver SW');
  await page.reload();
  await page.waitForTimeout(1000);
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForSelector('#boot', { state: 'detached', timeout: 15000 });
  await intro(page);
  const era = await ev(() => window.aeon.game.state.era);
  await ctx.setOffline(false);
  assert(era >= 1, 'kein Spielstand offline');
});

await test('Desktop-Layout', async () => {
  const p2 = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await p2.goto(BASE);
  await p2.waitForSelector('#boot', { state: 'detached', timeout: 15000 });
  await intro(p2);
  await p2.evaluate(() => window.aeon.app.open('build'));
  await p2.waitForTimeout(1500);
  await p2.screenshot({ path: SHOTS + 'desktop.png' });
  await p2.close();
});

await test('Ohne WebGL: 2D-Karte übernimmt, Orte und Anlagen bedienbar', async () => {
  const b2 = await chromium.launch({ args: ['--disable-3d-apis', '--disable-webgl'] });
  const p2 = await (await b2.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  const errs2 = [];
  p2.on('pageerror', (e) => errs2.push(e.message));
  await p2.goto(BASE);
  await p2.waitForSelector('#boot', { state: 'detached', timeout: 15000 });
  await intro(p2);
  await p2.waitForFunction(() => window.aeon.app.world?.kind === '2d', null, { timeout: 15000 });
  await p2.evaluate(() => { const s = window.aeon.game.state; s.res.energy = s.res.energy.add(100); window.aeon.app.open('build'); });
  await p2.locator('.bcard .bbuy .btn.primary:not([disabled])').first().click();
  await p2.evaluate(() => window.aeon.app.close());
  await p2.waitForSelector('.bpin');
  await p2.waitForTimeout(500);
  await p2.locator('.bpin').first().click();
  await p2.waitForSelector('.drawer.open .mul-tbl');
  await p2.evaluate(() => window.aeon.app.close());
  await p2.click('.pb-up');
  await p2.waitForSelector('.npin[data-id="s_vents"]');
  await p2.screenshot({ path: SHOTS + 'world-2d.png' });
  await b2.close();
  assert(errs2.length === 0, errs2.join(' | '));
});

await test('Kontextverlust: 3D schaltet nach 5 s auf die 2D-Karte um, Spiel läuft weiter', async () => {
  const p2 = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const errs2 = [];
  p2.on('pageerror', (e) => errs2.push(e.message));
  p2.on('console', (m) => { if (m.type() === 'error') errs2.push(m.text()); });
  await p2.goto(BASE);
  await p2.waitForFunction(() => window.aeon?.app?.world?.kind === '3d', null, { timeout: 30000 });
  await p2.waitForTimeout(1000);
  await p2.evaluate(() => document.querySelector('canvas#world').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
  await p2.waitForFunction(() => window.aeon.app.world?.kind === '2d', null, { timeout: 12000 });
  const t0 = await p2.evaluate(() => window.aeon.game.state.time.played);
  await p2.waitForTimeout(1500);
  const t1 = await p2.evaluate(() => window.aeon.game.state.time.played);
  assert(t1 > t0, `Spielzeit steht: ${t0} -> ${t1}`);
  await p2.close();
  assert(errs2.filter((e) => !/GPU stall|GL Driver/.test(e)).length === 0, errs2.join(' | '));
});

// UI stability: resources jump across 150 orders of magnitude every 120 ms;
// no button may move, resize or lose its scroll position in any panel
async function measureStability(pg, label) {
  const sample = () => pg.evaluate(() => {
    const out = {};
    window.__jid = window.__jid ?? 0;
    const root = document.querySelector('.drawer.open .drawer-body') ?? document.body;
    root.querySelectorAll('button').forEach((b) => {
      if (b.closest('.pins')) return; // world-anchored pins follow the camera by design
      const r = b.getBoundingClientRect();
      if (r.width === 0 || r.bottom < 0 || r.top > innerHeight) return;
      if (!b.__jid) b.__jid = ++window.__jid;
      out[b.__jid] = [r.x, r.y, r.width, r.height, (b.textContent || '').trim().slice(0, 24)];
    });
    return { out, scroll: document.querySelector('.drawer.open .drawer-body')?.scrollTop ?? 0 };
  });
  const S = [];
  for (let i = 0; i < 16; i++) { S.push(await sample()); await pg.waitForTimeout(130); }
  const bad = [];
  for (const k of Object.keys(S[0].out)) {
    const xs = S.map((s) => s.out[k]).filter(Boolean);
    if (xs.length < 2) continue;
    const d = Math.max(...[0, 1, 2, 3].map((j) => Math.max(...xs.map((x) => x[j])) - Math.min(...xs.map((x) => x[j]))));
    if (d > 0.5) bad.push(`${label}: „${xs[0][4]}“ ${d.toFixed(0)} px`);
  }
  const sc = S.map((s) => s.scroll);
  if (Math.max(...sc) - Math.min(...sc) > 0.5) bad.push(`${label}: Scrollposition ${Math.min(...sc)}→${Math.max(...sc)}`);
  return { bad, n: Object.keys(S[0].out).length };
}
for (const vp of [{ name: 'Telefon', o: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true } }, { name: 'Desktop', o: { viewport: { width: 1440, height: 900 } } }]) {
  await test(`UI-Stabilität (${vp.name}): Knöpfe bewegen sich bei extrem schwankenden Werten nicht`, async () => {
    const p2 = await (await browser.newContext(vp.o)).newPage();
    await p2.goto(BASE);
    await p2.waitForSelector('#boot', { state: 'detached', timeout: 15000 });
  await intro(p2);
    await p2.evaluate(() => window.aeon.loadProfile('advanced'));
    await p2.waitForTimeout(1200);
    await p2.evaluate(() => document.querySelectorAll('.modal-back').forEach((m) => m.remove()));
    await p2.evaluate(async () => { const t = await window.aeon.devTools(); window.__stopStorm = t.startResourceStorm(() => window.aeon.game.state, 120, () => window.aeon.game.refreshRates()); });
    const bad = [];
    let buttons = 0;
    for (const id of ['build', 'research', 'automation', 'expansion', 'prestige', 'place', 'facility', 'stats', 'archive', 'settings', null]) {
      if (id === 'facility') await p2.evaluate(() => { const s = window.aeon.game.state; const [site, st] = Object.entries(s.world.sites).find(([, x]) => Object.keys(x.b).length); window.aeon.app.openFacility(site, Object.keys(st.b)[0]); });
      else if (id) await p2.evaluate((i) => window.aeon.app.open(i), id);
      else await p2.evaluate(() => window.aeon.app.close());
      await p2.waitForTimeout(id ? 500 : 900);
      await p2.evaluate(() => document.fonts.ready);
      if (id) await p2.evaluate(() => { const b = document.querySelector('.drawer.open .drawer-body'); if (b) b.scrollTop = 300; });
      await p2.waitForTimeout(300);
      const r = await measureStability(p2, id ?? 'Hauptansicht');
      bad.push(...r.bad); buttons += r.n;
    }
    await p2.evaluate(() => window.__stopStorm());
    await p2.screenshot({ path: `${SHOTS}ui-stability-${vp.name}.png` });
    await p2.close();
    assert(buttons > 60, `zu wenige Knöpfe gemessen: ${buttons}`);
    assert(bad.length === 0, bad.slice(0, 6).join(' | '));
  });
}

// ---------------------------------------------------------------- cinematic mode
async function cineCheck(pg, label) {
  // the exit button must be visible, on top (nothing covers its centre) and inside the viewport
  return pg.evaluate((lbl) => {
    const b = document.querySelector('.cine-exit');
    if (!b) return `${lbl}: kein Beenden-Knopf`;
    const r = b.getBoundingClientRect();
    const cs = getComputedStyle(b);
    if (cs.display === 'none' || Number(cs.opacity) < 0.5 || r.width < 40 || r.height < 40) return `${lbl}: Knopf unsichtbar/zu klein (${cs.display}, ${cs.opacity}, ${r.width}×${r.height})`;
    if (r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) return `${lbl}: Knopf außerhalb des Bildschirms`;
    const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    if (!top || !(top === b || b.contains(top))) return `${lbl}: Knopf verdeckt von ${top?.className}`;
    return '';
  }, label);
}
const uiRestored = (pg) => pg.evaluate(() => !document.body.classList.contains('cinematic') && getComputedStyle(document.querySelector('.tabbar')).opacity === '1' && getComputedStyle(document.querySelector('.cine-exit')).display === 'none');

await test('Kinomodus: Ein- und Ausstieg (Knopf, Esc, Kamerafahrt, Ziehen, Sequenz, Panel-Taste)', async () => {
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const p2 = await ctx2.newPage();
  await p2.goto(BASE);
  await p2.waitForSelector('#boot', { state: 'detached', timeout: 15000 });
  await intro(p2);
  await p2.waitForFunction(() => window.aeon.app.world?.kind === '3d', null, { timeout: 20000 });
  await p2.waitForTimeout(1500);
  const pose = () => p2.evaluate(() => window.aeon.app.world.rig.pose());
  // 1) enter via the dock, exit via the button (touch)
  await p2.waitForFunction(() => { const r = window.aeon.app.world.rig; return !r.flight && Math.abs(r.pose().dist - r.dist) < 0.05; }, null, { timeout: 15000 });
  const p0 = await pose();
  await p2.locator('.d-cine').tap();
  await p2.waitForTimeout(400);
  let m = await cineCheck(p2, 'Eintritt'); assert(!m, m);
  await p2.screenshot({ path: SHOTS + 'cinema-phone.png' });
  await p2.waitForTimeout(4600); // dimmed but still visible
  m = await cineCheck(p2, 'nach 5 s'); assert(!m, m);
  await p2.locator('.cine-exit').tap();
  await p2.waitForTimeout(1600);
  assert(await uiRestored(p2), 'UI nach Knopf nicht wiederhergestellt');
  const p1 = await pose();
  assert(Math.abs(p1.dist - p0.dist) / p0.dist < 0.05 && Math.abs(p1.pitch - p0.pitch) < 0.05, `Kamera nicht zurück: ${JSON.stringify(p0)} → ${JSON.stringify(p1)}`);
  // 2) exit mid-flight (right after entering)
  await p2.evaluate(() => window.aeon.app.setCinematic(true));
  await p2.waitForTimeout(150);
  await p2.locator('.cine-exit').tap();
  await p2.waitForTimeout(300);
  assert(await uiRestored(p2), 'Ausstieg während Kamerafahrt fehlgeschlagen');
  // 3) dragging the camera pauses the autopilot but keeps the mode consistent
  await p2.evaluate(() => window.aeon.app.setCinematic(true));
  await p2.waitForTimeout(500);
  await p2.mouse.move(200, 420); await p2.mouse.down(); await p2.mouse.move(260, 440, { steps: 6 }); await p2.mouse.up();
  await p2.waitForTimeout(300);
  assert(await p2.evaluate(() => document.body.classList.contains('cinematic') && window.aeon.app.world.rig.cinematic), 'Ziehen hinterlässt halben Kinomodus');
  m = await cineCheck(p2, 'nach Ziehen'); assert(!m, m);
  // 4) keys other than Esc do not open panels underneath; Esc exits
  await p2.keyboard.press('b');
  await p2.waitForTimeout(200);
  assert(await p2.evaluate(() => document.body.classList.contains('cinematic') && !document.querySelector('.drawer.open')), 'Taste öffnete ein Panel unter dem Kinomodus');
  await p2.keyboard.press('Escape');
  await p2.waitForTimeout(300);
  assert(await uiRestored(p2), 'Esc beendet den Kinomodus nicht');
  // 5) inside a running sequence: exit button on top, Esc exits, the sequence can still be skipped
  await p2.evaluate(() => { window.aeon.app.setCinematic(true); window.aeon.app.seq.play({ kind: 'breakthrough', kicker: 'Test', title: 'Sequenz', subtitle: 'x' }, true); });
  await p2.waitForTimeout(900);
  m = await cineCheck(p2, 'in Sequenz'); assert(!m, m);
  await p2.keyboard.press('Escape');
  await p2.waitForTimeout(300);
  assert(await p2.evaluate(() => !document.body.classList.contains('cinematic') && getComputedStyle(document.querySelector('.cine-exit')).display === 'none' && window.aeon.app.seq.running), 'Esc in Sequenz beendet den Kinomodus nicht (oder brach die Sequenz ab)');
  await p2.locator('.seq-skip').click({ timeout: 5000 });
  await p2.waitForFunction(() => !window.aeon.app.seq.running, null, { timeout: 5000 });
  await p2.waitForTimeout(700);
  assert(await uiRestored(p2), 'UI nach Sequenz nicht wiederhergestellt');
  // 6) a UI request (advisor action, panel) ends the mode cleanly
  await p2.evaluate(() => window.aeon.app.setCinematic(true));
  await p2.evaluate(() => window.aeon.app.open('build'));
  await p2.waitForTimeout(300);
  assert(await p2.evaluate(() => !document.body.classList.contains('cinematic') && !!document.querySelector('.drawer.open')), 'Panel-Aufruf beendet den Kinomodus nicht');
  await ctx2.close();
});

await test('Kinomodus: Desktop (Esc), Vollbild bleibt getrennt, 2D-Karte', async () => {
  const p2 = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await p2.goto(BASE);
  await p2.waitForSelector('#boot', { state: 'detached', timeout: 15000 });
  await intro(p2);
  await p2.waitForTimeout(1200);
  await p2.keyboard.press('c');
  await p2.waitForTimeout(400);
  let m = await cineCheck(p2, 'Desktop'); assert(!m, m);
  assert(await p2.evaluate(() => !document.fullscreenElement), 'Kinomodus hat Vollbild ausgelöst');
  await p2.keyboard.press('Escape');
  await p2.waitForTimeout(300);
  assert(await uiRestored(p2), 'Esc (Desktop) fehlgeschlagen');
  await p2.close();
  const b2 = await chromium.launch({ args: ['--disable-3d-apis', '--disable-webgl'] });
  const p3 = await (await b2.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
  await p3.goto(BASE);
  await p3.waitForFunction(() => window.aeon?.app?.world?.kind === '2d', null, { timeout: 20000 });
  await p3.locator('.d-cine').tap();
  await p3.waitForTimeout(400);
  m = await cineCheck(p3, '2D'); assert(!m, m);
  await p3.locator('.cine-exit').tap();
  await p3.waitForTimeout(300);
  assert(await uiRestored(p3), '2D: Ausstieg fehlgeschlagen');
  await b2.close();
});

await test('Kampagne (Telefon): Startkarte, Mission → Ziel hervorgehoben, Belohnung, ausblenden, überspringen, bleibt nach Neuladen', async () => {
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const p2 = await ctx2.newPage();
  p2.on('pageerror', (e) => errors.push(e.message));
  const T = async (sel, text) => { const l = text ? p2.locator(sel, { hasText: text }) : p2.locator(sel); try { await l.first().tap({ timeout: 8000 }); } catch { throw new Error(`Tippen fehlgeschlagen: ${sel} ${text ?? ''}`); } };
  await p2.goto(BASE);
  await p2.waitForSelector('#boot', { state: 'detached', timeout: 15000 });
  await p2.waitForSelector('.modal-back', { timeout: 5000 });
  const title = await p2.locator('.modal-back h2, .modal-back h3').first().textContent();
  assert(/Der erste Funke/.test(title), `Startkarte: ${title}`);
  await p2.screenshot({ path: SHOTS + 'campaign-start.png' });
  await T('.modal-back .btn.primary');
  await p2.waitForTimeout(300);
  assert(await p2.locator('.actions .pulse.mhl').count() === 1, 'Impuls-Knopf nicht hervorgehoben');
  for (let i = 0; i < 11; i++) { await T('.actions .pulse'); await p2.waitForTimeout(80); }
  await p2.waitForFunction(() => document.querySelector('.guide .gt')?.textContent === 'Baue eine Funkenzelle', null, { timeout: 5000 });
  const e0 = await p2.evaluate(() => window.aeon.game.state.res.energy.toNumber());
  await T('.guide .g-main');
  await p2.waitForSelector('.drawer.open [data-bid="spark_cell"] .mhl', { timeout: 4000 });
  await p2.screenshot({ path: SHOTS + 'campaign-highlight.png' });
  await T('[data-bid="spark_cell"] .bbtn');
  await p2.waitForFunction(() => document.querySelector('.guide .gt')?.textContent === 'Fünf Funkenzellen', null, { timeout: 5000 });
  const st = await p2.evaluate(() => window.aeon.game.state.campaign);
  assert(st.done.c1a >= 0 && st.done.c1b >= 0, `nicht erledigt: ${JSON.stringify(st)}`);
  assert(await p2.evaluate(() => window.aeon.game.state.res.energy.toNumber()) > e0 - 15, 'Belohnung fehlt'); // spent ~10, got +30
  // overview, hide, show again, skip (on phones the band is hidden while a panel is open)
  await T('.drawer-head .icon-btn');
  await T('.guide .g-more');
  await p2.waitForSelector('.drawer.open .mcard[data-m="c1a"].done');
  await T('.drawer .camp-act .btn', 'ausblenden');
  await p2.waitForTimeout(400);
  assert(!(await p2.locator('.guide.k-mission').count()), 'Missionsleiste trotz Ausblenden');
  await T('.drawer .camp-act .btn', 'anzeigen');
  await T('.drawer .camp-act .btn', 'überspringen');
  await T('.modal-back .btn', 'Überspringen');
  await p2.waitForTimeout(1300);
  const gt = await p2.locator('.guide .gt').textContent();
  assert(gt === 'Materie gewinnen', `nach Überspringen: ${gt}`);
  await p2.evaluate(() => window.aeon.game.save('e2e'));
  await p2.waitForTimeout(800);
  await p2.reload();
  await p2.waitForSelector('#boot', { state: 'detached', timeout: 15000 });
  await p2.waitForTimeout(1500);
  const mt = await p2.locator('.modal-back h2, .modal-back h3').allTextContents();
  assert(!mt.some((x) => /Der erste Funke/.test(x)), `Startkarte erscheint erneut: ${mt}`);
  const gt2 = await p2.locator('.guide .gt').textContent();
  assert(gt2 === 'Materie gewinnen', `nach Neuladen: ${gt2}`);
  await ctx2.close();
});

await test('Navigation (Telefon): Navigator, Suche, Favorit, Pfad, Maßstab, Basis, Verlauf, Neu, Kamera getrennt', async () => {
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const p2 = await ctx2.newPage();
  p2.on('pageerror', (e) => errors.push(e.message));
  await p2.goto(BASE);
  await p2.waitForSelector('#boot', { state: 'detached', timeout: 15000 });
  await intro(p2);
  await p2.evaluate(() => window.aeon.loadProfile('advanced'));
  await p2.waitForTimeout(1500);
  const place = () => p2.evaluate(() => window.aeon.app.place);
  const settle = async (id) => { await p2.waitForFunction((x) => window.aeon.app.place === x, id, { timeout: 8000 }); await p2.waitForTimeout(300); };
  // dock: labelled buttons
  const labels = await p2.$$eval('.wdock .dbtn .dl', (l) => l.map((x) => x.textContent));
  assert(labels.join(',') === 'Karte,Kamera,Kino', `Dock-Beschriftung: ${labels}`);
  // navigator: search → go
  await p2.locator('.d-world').tap();
  await p2.waitForSelector('.wsheet.open .nv-q');
  await p2.locator('.nv-q').fill('Erste');
  await p2.locator('.nv-hit', { hasText: 'Erste Basis' }).first().tap();
  await settle('s_base');
  // favourite
  await p2.locator('.nv-fav').tap();
  assert((await p2.evaluate(() => window.aeon.game.state.nav.fav)).includes('s_base'), 'Favorit nicht gespeichert');
  await p2.locator('.wsheet .icon-btn').tap();
  // breadcrumb link goes to the region
  await p2.locator('.placebar .pb-c').last().tap();
  await settle('r_valley');
  // scale ladder: galaxy
  await p2.locator('.d-world').tap();
  await p2.locator('.nv-step.open', { hasText: 'Galaxie' }).tap();
  await settle('g_home');
  await p2.screenshot({ path: SHOTS + 'nav-phone.png' });
  // recent shows where we were; home button returns
  const rec = await p2.$$eval('.wsheet .nv-row .nv-chip span', (l) => l.map((x) => x.textContent));
  assert(rec.includes('Talkessel Genesis') && rec.includes('Erste Basis'), `Verlauf: ${rec}`);
  await p2.locator('.wsheet .icon-btn').tap();
  await p2.locator('.placebar .pb-home').tap();
  await settle('s_base');
  assert(await p2.locator('.placebar .pb-home').isDisabled(), 'Basis-Knopf an der Basis aktiv');
  // new unlock badge: forget one seen unlock (simulates a new region), badge appears, tapping it clears
  await p2.evaluate(() => { delete window.aeon.game.state.nav.seen['n:sys_kepler']; });
  await p2.waitForTimeout(1300);
  assert(await p2.locator('.d-world .nbadge').isVisible(), 'Neu-Abzeichen fehlt');
  await p2.locator('.d-world').tap();
  await p2.locator('.nv-hit.new').first().tap();
  await settle('sys_kepler');
  await p2.waitForTimeout(1300);
  assert(!(await p2.locator('.d-world .nbadge').isVisible()), 'Neu-Abzeichen bleibt');
  // camera sheet is separate from navigation
  await p2.locator('.d-cam').tap();
  await p2.waitForSelector('.wsheet.open .nv-cam');
  assert(await p2.locator('.wsheet .nv-q').count() === 0, 'Kamera-Blatt enthält Navigation');
  assert(await p2.locator('.d-cam.on').count() === 1 && await p2.locator('.d-world.on').count() === 0, 'Dock-Zustand');
  assert(await place() === 'sys_kepler', 'Kamera-Blatt hat Ort verändert');
  await ctx2.close();
});

await test('Frontier (Telefon): Hangar bauen, Gefecht starten, 3D-Gefecht ansehen/schließen, Warnung, Ergebnis nach Neuladen', async () => {
  const ctx3 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const p3 = await ctx3.newPage();
  p3.on('pageerror', (e) => errors.push(e.message));
  const T = async (sel) => { const l = p3.locator(sel).first(); await l.waitFor({ timeout: 6000 }); await l.tap(); await p3.waitForTimeout(350); };
  await p3.goto(BASE);
  await p3.waitForSelector('#boot', { state: 'detached', timeout: 15000 });
  await intro(p3);
  // locked before era 5: not offered in "Mehr"
  await T('.tabbar button[data-tab=more]');
  assert(!(await p3.locator('.more-item', { hasText: 'Frontier' }).count()), 'Frontier vor Zeitalter 5 sichtbar');
  await p3.evaluate(() => window.aeon.loadProfile('advanced'));
  await p3.waitForTimeout(1500);
  for (let i = 0; i < 3; i++) { await p3.keyboard.press('Escape'); await p3.waitForTimeout(200); }
  await p3.evaluate(() => document.querySelectorAll('.modal-back').forEach((m) => m.remove()));
  await T('.tabbar button[data-tab=more]');
  await T('.more-item:has-text("Frontier")');
  // income for the test (an hour of net production)
  await p3.evaluate(() => { const g = window.aeon.game; for (const [k, v] of Object.entries(g.rates.net)) if (v.gt(0)) g.state.res[k] = v.mul(3600).max(g.state.res[k]); });
  await p3.waitForTimeout(400);
  await T('[data-design=d_lance] .btn[data-n="5"]');
  await T('[data-design=d_lance] .btn[data-n="5"]');
  await T('[data-design=d_warden] .btn[data-n="5"]');
  const units = await p3.evaluate(() => window.aeon.game.state.frontier.units);
  assert(units.d_lance === 10 && units.d_warden === 5, `Hangar: ${JSON.stringify(units)}`);
  // risky sector → warning, cancel keeps the hangar
  await p3.evaluate(() => { window.aeon.game.state.frontier.cleared = 9; });
  await p3.waitForTimeout(700);
  await T('.ft-sector[data-sector="10"] [data-go=battle]');
  await p3.waitForSelector('.modal-back .modal', { timeout: 4000 });
  assert(/Riskantes Gefecht/.test(await p3.locator('.modal-back').innerText()), 'keine Warnung vor riskantem Gefecht');
  await T('.modal-back .btn.ghost');
  assert(!(await p3.evaluate(() => window.aeon.game.state.frontier.op)), 'Einsatz trotz Abbruch gestartet');
  await p3.evaluate(() => { window.aeon.game.state.frontier.cleared = 0; });
  await p3.waitForTimeout(700);
  // launch sector 1 → overlay opens (3D), world paused
  await T('.ft-sector[data-sector="1"] [data-go=battle]');
  await p3.waitForSelector('.battle-ov[data-kind]', { timeout: 8000 });
  const kind = await p3.locator('.battle-ov').getAttribute('data-kind');
  assert(kind === '3d', `Gefechtsansicht ${kind}`);
  await T('.bt-speed button[data-v="16"]');
  await p3.waitForTimeout(1500);
  await p3.screenshot({ path: SHOTS + 'frontier-battle-phone.png' });
  await T('.bt-end');
  await p3.waitForSelector('.bt-banner.win', { timeout: 3000 });
  const box = await p3.locator('.bt-close').boundingBox();
  assert(box && box.width >= 44 && box.height >= 44 && box.y >= 0, `Schließen-Knopf ${JSON.stringify(box)}`);
  await T('.bt-close');
  assert(!(await p3.locator('.battle-ov').count()), 'Gefechtsansicht nicht geschlossen');
  // reopen from the panel, leave with Esc
  await T('.ft-watch');
  await p3.waitForSelector('.battle-ov');
  await p3.keyboard.press('Escape');
  await p3.waitForTimeout(300);
  assert(!(await p3.locator('.battle-ov').count()), 'Esc schließt die Gefechtsansicht nicht');
  await p3.waitForTimeout(1200);
  assert((await p3.evaluate(() => window.aeon.app.world?.fps ?? 0)) > 0, 'Welt läuft nach dem Schließen nicht weiter');
  // the running op survives a reload; time up → report, survivors home
  await p3.evaluate(() => window.aeon.game.save('test'));
  await p3.reload();
  await p3.waitForSelector('#boot', { state: 'detached', timeout: 15000 });
  const op = await p3.evaluate(() => { const o = window.aeon.game.state.frontier.op; return o && { won: o.result.won, frames: o.result.frames.length, ticks: o.result.ticks }; });
  assert(op && op.won && op.frames === op.ticks, `Einsatz nach Neuladen: ${JSON.stringify(op)}`);
  await p3.evaluate(() => { const s = window.aeon.game.state; s.time.played = s.frontier.op.end + 0.5; });
  await p3.waitForFunction(() => window.aeon.game.state.frontier.reports.length === 1, null, { timeout: 5000 });
  const st = await p3.evaluate(() => ({ c: window.aeon.game.state.frontier.cleared, n: Object.values(window.aeon.game.state.frontier.units).reduce((a, b) => a + b, 0) }));
  assert(st.c === 1 && st.n > 0, `nach Einsatz: ${JSON.stringify(st)}`);
  await ctx3.close();
});

await test('Frontier 2.0 (Desktop): Kommando-Doktrin, Drohnenpatrouille, Live-Befehle im Gefecht, Rückzug', async () => {
  const ctx4 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p4 = await ctx4.newPage();
  p4.on('pageerror', (e) => errors.push(e.message));
  const C = async (sel) => { const l = p4.locator(sel).first(); await l.waitFor({ timeout: 6000 }); await l.click(); await p4.waitForTimeout(300); };
  await p4.goto(BASE);
  await p4.waitForSelector('#boot', { state: 'detached', timeout: 15000 });
  await p4.evaluate(() => window.aeon.loadProfile('advanced'));
  await p4.waitForTimeout(1500);
  for (let i = 0; i < 3; i++) { await p4.keyboard.press('Escape'); await p4.waitForTimeout(200); }
  await p4.evaluate(() => { document.querySelectorAll('.modal-back,.seq').forEach((m) => m.remove()); document.body.classList.remove('in-seq'); window.aeon.game.state.relics.fresh = []; window.aeon.game.state.frontier.units = { d_wasp: 12, d_lance: 10, d_warden: 8, d_hammer: 4 }; window.aeon.app.open('frontier'); });
  await p4.waitForTimeout(800);
  // doctrine: defensive power, weakest target, retreat at 50 % – stored as standing orders
  await C('.ft-power button[data-v="def"]');
  await C('.ft-target button[data-v="weakest"]');
  await C('.ft-retreat button[data-v="50"]');
  const ord = await p4.evaluate(() => window.aeon.game.state.frontier.orders);
  assert(ord.power.s === 2 && ord.target === 'weakest' && ord.retreat === 50, `Doktrin: ${JSON.stringify(ord)}`);
  await C('.ft-retreat button[data-v="0"]');
  // drone patrol: only drones go out
  await C('[data-patrol="1"] [data-go=patrol]');
  await p4.waitForSelector('.battle-ov[data-kind]', { timeout: 8000 });
  const pop = await p4.evaluate(() => { const o = window.aeon.game.state.frontier.op; return { kind: o.kind, squads: o.squads.map((q) => q.design) }; });
  assert(pop.kind === 'patrol' && pop.squads.join() === 'd_wasp', `Patrouille: ${JSON.stringify(pop)}`);
  await p4.keyboard.press('Escape');
  await p4.evaluate(() => { const s = window.aeon.game.state; s.time.played = s.frontier.op.end + 0.5; });
  await p4.waitForFunction(() => !window.aeon.game.state.frontier.op, null, { timeout: 5000 });
  // sector battle with live commands
  await p4.evaluate(() => window.aeon.app.open('frontier'));
  await p4.waitForTimeout(600);
  await C('.ft-sector[data-sector="1"] [data-go=battle]');
  await p4.waitForSelector('.bt-cmd', { timeout: 8000 });
  await p4.evaluate(() => { const s = window.aeon.game.state; const op = s.frontier.op; s.time.played = op.start + (op.approach ?? 0) + 2; });
  await p4.waitForTimeout(500);
  await C('.bt-pw button[data-p="atk"]');
  const c1 = await p4.evaluate(() => window.aeon.game.state.frontier.op.cmds);
  assert(c1.length === 1 && c1[0].k === 'power' && c1[0].v.w === 2, `Befehl: ${JSON.stringify(c1)}`);
  await C('.bt-rt');
  const r = await p4.evaluate(() => { const o = window.aeon.game.state.frontier.op; return { retreat: o.result.retreat, won: o.result.won, cmds: o.cmds.length }; });
  assert(r.retreat === true && r.won === false && r.cmds === 2, `Rückzug: ${JSON.stringify(r)}`);
  await p4.screenshot({ path: SHOTS + 'frontier-command-desktop.png' });
  await p4.keyboard.press('Escape');
  // a retreat ends the operation within a second by itself
  await p4.evaluate(() => { const s = window.aeon.game.state; if (s.frontier.op) s.time.played = s.frontier.op.end + 0.5; });
  await p4.waitForFunction(() => !window.aeon.game.state.frontier.op, null, { timeout: 5000 });
  const rep = await p4.evaluate(() => window.aeon.game.state.frontier.reports[0]);
  assert(rep.retreat && !rep.won, `Bericht: ${JSON.stringify(rep)}`);
  await ctx4.close();
});

await test('Kontext-Hauptaktion (Telefon): frischer Spielstand, Impulse tippen, Hauptaktion baut am Standort', async () => {
  const ctx6 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p6 = await ctx6.newPage();
  p6.on('pageerror', (e) => errors.push(e.message));
  await p6.goto(BASE);
  await p6.waitForSelector('#boot', { state: 'detached', timeout: 15000 });
  await p6.evaluate(() => window.aeon.loadProfile('fresh'));
  await p6.waitForTimeout(1200);
  // chapter card: "Los geht's" like a player
  for (let i = 0; i < 10; i++) { const m = p6.locator('.modal-back .btn.primary'); if (await m.count()) await m.first().tap(); else if (i > 3) break; await p6.waitForTimeout(300); }
  // earn the first cell with real pulse taps
  for (let i = 0; i < 30 && !(await p6.locator('.pb-act.ok[data-verb=build]').count()); i++) { await p6.locator('.pulse').first().tap({ timeout: 3000 }); await p6.waitForTimeout(120); }
  const verb = await p6.locator('.pb-act').getAttribute('data-verb');
  assert(verb === 'build', `Hauptaktion am Start: ${verb}`);
  const b0 = await p6.evaluate(() => Object.values(window.aeon.game.state.buildings).reduce((a, n) => a + n, 0));
  await p6.locator('.pb-act.ok').tap();
  await p6.waitForTimeout(400);
  const b1 = await p6.evaluate(() => Object.values(window.aeon.game.state.buildings).reduce((a, n) => a + n, 0));
  assert(b1 === b0 + 1, `Bauen über die Hauptaktion: ${b0} → ${b1}`);
  await ctx6.close();
});

await test('Neuladen direkt nach einer Aktion (ohne Speichern) verliert nichts', async () => {
  const c7 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p7 = await c7.newPage();
  p7.on('pageerror', (e) => errors.push(e.message));
  await p7.goto(BASE);
  await p7.waitForSelector('#boot', { state: 'detached', timeout: 15000 });
  await intro(p7);
  await p7.waitForTimeout(31000); // the first autosave has run; the next one is 30 s away
  for (let i = 0; i < 30 && !(await p7.locator('.pb-act.ok[data-verb=build]').count()); i++) { await p7.locator('.pulse').first().tap(); await p7.waitForTimeout(120); }
  await p7.locator('.pb-act.ok').tap();
  await p7.waitForTimeout(300);
  const before = await p7.evaluate(() => ({ b: Object.values(window.aeon.game.state.buildings).reduce((a, n) => a + n, 0), test: window.aeon.game.state.meta.isTest }));
  await p7.reload();
  await p7.waitForSelector('#boot', { state: 'detached', timeout: 15000 });
  const after = await p7.evaluate(() => Object.values(window.aeon.game.state.buildings).reduce((a, n) => a + n, 0));
  assert(before.b >= 1 && after === before.b && !before.test, `vor ${JSON.stringify(before)}, nach dem Neuladen ${after}`);
  await c7.close();
});

await test('Kampagne (Telefon): Mission „Erste Automatisierung“ ohne Forschung führt zur Forschung, danach zum Autokäufer', async () => {
  const c8 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p8 = await c8.newPage();
  p8.on('pageerror', (e) => errors.push(e.message));
  await p8.goto(BASE);
  await p8.waitForSelector('#boot', { state: 'detached', timeout: 15000 });
  await p8.evaluate(() => window.aeon.loadProfile('bot10m'));
  await p8.waitForTimeout(1200);
  // the 0.5 playtest situation: chapters 1–3 done, research "Erste Automatisierung" missing, no autobuyer
  await p8.evaluate(() => {
    document.querySelectorAll('.modal-back,.seq').forEach((m) => m.remove()); document.body.classList.remove('in-seq');
    const s = window.aeon.game.state;
    s.relics.fresh = [];
    delete s.techs.t_autobuild; s.auto.autobuy = {}; s.era = 2; s.stats.maxEra = 2; s.auto.master = false; s.auto.queue = [];
    s.campaign.done = {}; for (const c of [1, 2, 3]) for (const l of ['a', 'b', 'c']) s.campaign.done[`c${c}${l}`] = -1;
    s.campaign.seenCh = 4; s.res.data = s.res.data.add(1e12); s.res.energy = s.res.energy.add(1e15);
    window.aeon.game.refreshRates?.(); window.aeon.app.close();
  });
  await p8.waitForTimeout(1500);
  const g = await p8.evaluate(() => document.querySelector('.guide')?.innerText.replace(/\s+/g, ' '));
  assert(/Erste Automatisierung/.test(g ?? ''), `aktuelle Mission: ${g}`);
  await p8.locator('.guide .g-main').first().tap();
  await p8.waitForTimeout(1200);
  const hl1 = await p8.evaluate(() => { const e = document.querySelector('.mhl'); return e ? (e.closest('[data-tech]')?.getAttribute('data-tech') ?? e.getAttribute('data-tech') ?? e.className) : null; });
  assert(hl1 === 't_autobuild', `hervorgehoben (ohne Forschung): ${hl1}`);
  await p8.locator('.mhl').first().tap();
  await p8.waitForTimeout(500);
  assert(await p8.evaluate(() => !!window.aeon.game.state.techs.t_autobuild), 'Forschung nicht abgeschlossen');
  await p8.evaluate(() => window.aeon.app.close());
  await p8.waitForTimeout(1200);
  await p8.locator('.guide .g-main').first().tap();
  await p8.waitForTimeout(1200);
  const hl2 = await p8.evaluate(() => document.querySelector('.mhl')?.getAttribute('data-autobuy-era'));
  assert(hl2 === '1', `hervorgehoben (mit Forschung): ${hl2}`);
  await p8.locator('.mhl').first().tap();
  await p8.waitForTimeout(1500);
  const done = await p8.evaluate(() => window.aeon.game.state.campaign.done.c4a !== undefined);
  assert(done, 'Mission nicht erfüllt');
  await c8.close();
});

await test('Ansicht (Telefon): Einsteiger blendet Expertenbereiche aus, Experte zeigt sie, Produktionsketten öffnen', async () => {
  const ctx5 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p5 = await ctx5.newPage();
  p5.on('pageerror', (e) => errors.push(e.message));
  await p5.goto(BASE);
  await p5.waitForSelector('#boot', { state: 'detached', timeout: 15000 });
  await p5.evaluate(() => window.aeon.loadProfile('bot10m'));
  await p5.waitForTimeout(1200);
  await p5.evaluate(() => { document.querySelectorAll('.modal-back,.seq').forEach((m) => m.remove()); document.body.classList.remove('in-seq'); window.aeon.app.open('stats'); });
  await p5.waitForTimeout(700);
  const vis = () => p5.evaluate(() => ({ simple: document.body.classList.contains('ui-simple'), shown: [...document.querySelectorAll('.x-only')].filter((e) => e.offsetParent !== null).length, tagged: document.querySelectorAll('.x-only').length }));
  const a = await vis();
  assert(a.simple && a.tagged > 0 && a.shown === 0, `Einsteiger: ${JSON.stringify(a)}`);
  await p5.evaluate(() => window.aeon.app.open('settings'));
  await p5.waitForTimeout(500);
  await p5.locator('text=Experte').first().click();
  await p5.evaluate(() => window.aeon.app.open('stats'));
  await p5.waitForTimeout(600);
  const b = await vis();
  assert(!b.simple && b.shown === b.tagged, `Experte: ${JSON.stringify(b)}`);
  await p5.evaluate(() => window.aeon.app.open('chains'));
  await p5.waitForTimeout(800);
  const ch = await p5.evaluate(() => document.querySelectorAll('.ch-row').length);
  assert(ch >= 2, `Produktionsketten: ${ch} Zeilen`);
  await ctx5.close();
});

await test('Keine Laufzeitfehler insgesamt', async () => {
  const real = errors.filter((e) => !/GPU stall|GL Driver/.test(e));
  assert(real.length === 0, real.slice(0, 5).join(' | '));
});

await browser.close();
if (server) { try { process.kill(-server.pid, 'SIGTERM'); } catch { server.kill(); } }
console.log(results.join('\n'));
console.log(`\n${results.length - failed}/${results.length} bestanden`);
process.exit(failed ? 1 : 0);
