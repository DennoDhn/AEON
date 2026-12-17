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
  await page.waitForTimeout(800);
  await ev(() => { document.querySelectorAll('.modal-back').forEach((m) => m.remove()); window.aeon.game.state.res.energy = window.aeon.game.state.res.energy.add(50); });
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

await test('Ohne WebGL: 2D-Karte übernimmt, Orte und Anlagen bedienbar', async () => {
  const b2 = await chromium.launch({ args: ['--disable-3d-apis', '--disable-webgl'] });
  const p2 = await (await b2.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  const errs2 = [];
  p2.on('pageerror', (e) => errs2.push(e.message));
  await p2.goto(BASE);
  await p2.waitForSelector('#boot', { state: 'detached', timeout: 15000 });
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

await test('Keine Laufzeitfehler insgesamt', async () => {
  const real = errors.filter((e) => !/GPU stall|GL Driver/.test(e));
  assert(real.length === 0, real.slice(0, 5).join(' | '));
});

await browser.close();
try { process.kill(-server.pid, 'SIGTERM'); } catch { server.kill(); }
console.log(results.join('\n'));
console.log(`\n${results.length - failed}/${results.length} bestanden`);
process.exit(failed ? 1 : 0);
