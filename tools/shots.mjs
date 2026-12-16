/**
 * Visual QA: renders every era on several devices and writes screenshots.
 *   node tools/shots.mjs <outDir> [devices=phone,tablet,desktop] [eras=1-12] [quality]
 * Requires a production build (npm run build); serves dist/ via vite preview.
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { loadPlaywright } from './pw.mjs';

const out = process.argv[2] ?? 'reports/shots';
const devices = (process.argv[3] ?? 'phone,tablet,desktop').split(',');
const [e0, e1] = (process.argv[4] ?? '1-12').split('-').map(Number);
const quality = process.argv[5] ?? 'high';
const VIEW = { phone: { width: 390, height: 844, dpr: 2, touch: true }, tablet: { width: 1024, height: 768, dpr: 2, touch: true }, desktop: { width: 1600, height: 900, dpr: 1, touch: false } };
mkdirSync(out, { recursive: true });
const PORT = 4181;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const { chromium } = await loadPlaywright();
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const problems = [];
try {
  for (const dev of devices) {
    const v = VIEW[dev];
    const ctx = await browser.newContext({ viewport: { width: v.width, height: v.height }, deviceScaleFactor: v.dpr, hasTouch: v.touch, isMobile: dev === 'phone' });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => problems.push(`${dev}: ${e.message}`));
    await page.goto(`http://localhost:${PORT}/`);
    await page.waitForFunction(() => window.aeon?.app?.world, null, { timeout: 30000 });
    await page.evaluate(async (q) => { await window.aeon.loadProfile('allEras'); window.aeon.app.world.setQuality?.(q); }, quality);
    for (let era = e0; era <= e1; era++) {
      await page.evaluate((e) => window.aeon.app.world.showEra ? window.aeon.app.world.showEra(e, true) : (window.aeon.game.state.era = e, window.aeon.app.world.setLayer([0, 0, 1, 1, 2, 3, 4, 5, 5, 5, 6, 7, 7][e], true)), era);
      await page.waitForTimeout(3500);
      await page.screenshot({ path: `${out}/${dev}-era${String(era).padStart(2, '0')}.png` });
    }
    await ctx.close();
  }
} finally {
  await browser.close();
  server.kill();
}
console.log(problems.length ? problems.join('\n') : 'ok');
