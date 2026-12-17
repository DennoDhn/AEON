/**
 * Visual QA: renders every era on several devices and writes screenshots.
 *   node tools/shots.mjs <outDir> [devices=phone,tablet,desktop] [eras=1-12] [quality] [ui|world] [profile]
 * Requires a production build (npm run build); serves dist/ via vite preview.
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { loadPlaywright } from './pw.mjs';

const out = process.argv[2] ?? 'reports/shots';
const devices = (process.argv[3] ?? 'phone,tablet,desktop').split(',');
const [e0, e1] = (process.argv[4] ?? '1-12').split('-').map(Number);
const quality = process.argv[5] ?? 'high';
const hideUi = process.argv[6] === 'world';
const profile = process.argv[7] ?? 'allEras';
const wait = Number(process.env.SHOT_WAIT ?? 4500);
const VIEW = { phone: { width: 390, height: 844, dpr: 2, touch: true }, tablet: { width: 1024, height: 768, dpr: 2, touch: true }, desktop: { width: 1600, height: 900, dpr: 1, touch: false }, land: { width: 844, height: 390, dpr: 2, touch: true } };
mkdirSync(out, { recursive: true });
// SHOT_PORT: use an already running server (e.g. a second dist copy) instead of starting vite preview.
const PORT = Number(process.env.SHOT_PORT ?? 4181);
const server = process.env.SHOT_PORT ? null : spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore', detached: true });
if (server) await new Promise((r) => setTimeout(r, 2500));
const { chromium } = await loadPlaywright();
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const problems = [];
try {
  for (const dev of devices) {
    const v = VIEW[dev];
    const ctx = await browser.newContext({ viewport: { width: v.width, height: v.height }, deviceScaleFactor: v.dpr, hasTouch: v.touch, isMobile: dev === 'phone' || dev === 'land' });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => problems.push(`${dev}: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') problems.push(`${dev} console: ${m.text()}`); });
    await page.goto(`http://localhost:${PORT}/`);
    await page.waitForFunction(() => window.aeon?.app?.world, null, { timeout: 30000 });
    await page.evaluate(async ([q, prof, hide]) => { await window.aeon.loadProfile(prof); window.aeon.app.world.setQuality?.(q); if (hide) document.getElementById('ui').style.display = 'none'; document.querySelectorAll('.modal-back').forEach((m) => m.remove()); }, [quality, profile, hideUi]);
    if (!e0) { // eras=0: the profile's own era, auto-follow (UI screenshots)
      await page.waitForTimeout(wait);
      if (process.env.SHOT_OPEN) await page.evaluate((id) => window.aeon.app.open(id), process.env.SHOT_OPEN);
      if (process.env.SHOT_EVAL) await page.evaluate(process.env.SHOT_EVAL);
      await page.waitForTimeout(1200);
      await page.screenshot({ path: `${out}/${dev}-${profile}${process.env.SHOT_TAG ?? ''}.png` });
    }
    for (let era = e0 || 99; era <= e1; era++) {
      await page.evaluate((e) => window.aeon.app.world.showEra ? window.aeon.app.world.showEra(e, true, 'instant') : (window.aeon.game.state.era = e, window.aeon.app.world.setLayer([0, 0, 1, 1, 2, 3, 4, 5, 5, 5, 6, 7, 7][e], true)), era);
      await page.waitForTimeout(wait);
      if (process.env.SHOT_FOCUS) { await page.evaluate((n) => { for (let i = 0; i < n; i++) window.aeon.app.world.focusNext(); }, Number(process.env.SHOT_FOCUS)); await page.waitForTimeout(2500); }
      await page.screenshot({ path: `${out}/${dev}-era${String(era).padStart(2, '0')}.png` });
    }
    await ctx.close();
  }
} finally {
  await browser.close();
  if (server) { try { process.kill(-server.pid, 'SIGTERM'); } catch { server.kill(); } }
}
console.log(problems.length ? problems.join('\n') : 'ok');
