/**
 * Render performance matrix: every era × several quality presets, measured in
 * a headless Chromium. Records draw calls, triangles, instances, CPU frame time
 * and FPS and writes reports/PERFORMANCE.md.
 *   node tools/perf.mjs [profile=endgame] [presets=eco,medium,high,cinematic]
 * NOTE: headless Chromium renders with SwiftShader (software GL) here – FPS are
 * therefore NOT representative of real GPUs; draw calls / triangles / instances
 * are hardware-independent and are the comparable figures.
 */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { loadPlaywright } from './pw.mjs';

const profile = process.argv[2] ?? 'endgame';
const presets = (process.argv[3] ?? 'eco,medium,high,cinematic').split(',');
const PORT = 4184;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore', detached: true });
await new Promise((r) => setTimeout(r, 4000));
const { chromium } = await loadPlaywright();
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const rows = [];
let renderer = '';
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForFunction(() => window.aeon?.app?.world, null, { timeout: 30000 });
  renderer = await page.evaluate(() => { const gl = window.aeon.app.world.renderer.getContext(); const d = gl.getExtension('WEBGL_debug_renderer_info'); return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); });
  await page.evaluate(async (p) => { await window.aeon.loadProfile(p); document.querySelectorAll('.modal-back').forEach((m) => m.remove()); }, profile);
  for (const q of presets) {
    await page.evaluate((qq) => window.aeon.app.world.setQuality(qq), q);
    for (let era = 1; era <= 12; era++) {
      await page.evaluate((e) => window.aeon.app.world.showEra(e, true, 'instant'), era);
      await page.waitForTimeout(2600);
      const i = await page.evaluate(() => window.aeon.app.world.info());
      rows.push({ q, era, scene: i['Szene'], calls: i['Draw Calls'], tris: i['Dreiecke'], inst: i['Instanzen'], obj: i['Objekte'], cpu: i['Frame (CPU)'], fps: i['FPS'], res: i['Auflösung'], build: i['Szenenaufbau'] });
      process.stdout.write('.');
    }
  }
  await page.evaluate(() => window.aeon.app.world.setQuality('auto'));
} finally {
  await browser.close();
  try { process.kill(-server.pid, 'SIGTERM'); } catch { server.kill(); }
}
const md = [
  '# Render-Performance',
  '',
  `Erzeugt mit \`node tools/perf.mjs ${profile}\` (Profil „${profile}“, 1280×720, alle 12 Ären × Presets ${presets.join(', ')}).`,
  '',
  `**Wichtig:** Gemessen in headless Chromium mit **${renderer}** (Software-Rasterizer, keine GPU). Die FPS-Werte sind daher **nicht** repräsentativ für echte Geräte – vergleichbar und hardwareunabhängig sind Draw Calls, Dreiecke, Instanzen und Szenenaufbauzeit. Echte Geräte (iPhone, Android, Desktop-GPU) standen in dieser Umgebung **nicht** zur Verfügung.`,
  '',
  '| Preset | Ära | Szene | Draw Calls | Dreiecke | Instanzen | Objekte | CPU/Frame | FPS (SwiftShader) | Auflösung | Aufbau |',
  '|---|---|---|---|---|---|---|---|---|---|---|',
  ...rows.map((r) => `| ${r.q} | ${r.era} | ${r.scene} | ${r.calls} | ${Number(r.tris).toLocaleString('de-DE')} | ${r.inst} | ${r.obj} | ${r.cpu} | ${r.fps} | ${r.res} | ${r.build} |`),
  '',
];
for (const q of presets) {
  const rs = rows.filter((r) => r.q === q);
  const max = (k) => Math.max(...rs.map((r) => Number(r[k]) || 0));
  md.push(`- **${q}**: max. ${max('calls')} Draw Calls, max. ${max('tris').toLocaleString('de-DE')} Dreiecke, max. ${max('inst')} Instanzen.`);
}
writeFileSync('reports/PERFORMANCE.md', md.join('\n') + '\n');
console.log('\nreports/PERFORMANCE.md written', rows.length, 'rows');
