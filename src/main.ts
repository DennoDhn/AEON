/**
 * Entry point: boots storage + game state, audio, the 3D world and the UI.
 * The renderer is loaded as a separate chunk so the game becomes interactive
 * even before (or without) WebGL.
 */
import '@fontsource-variable/exo-2';
import '@fontsource-variable/jetbrains-mono';
import './ui/style.css';
import { Game } from './game';
import { App } from './ui/app';
import { AudioEngine } from './audio/engine';
import { prefs, savePrefs } from './ui/prefs';
import { requestPersistence } from './save/storage';

async function main(): Promise<void> {
  const game = new Game();
  const audio = new AudioEngine();
  savePrefs(); // apply reduced-motion class etc.
  const app = new App(game, null, audio);
  // console / E2E access for QA (dev tools are part of the game anyway)
  (window as unknown as { aeon: unknown }).aeon = {
    game, app,
    loadProfile: async (id: string) => {
      const [{ buildProfile }, { deserialize }] = await Promise.all([import('./dev/tools'), import('./save/serialize')]);
      game.replaceState(deserialize(buildProfile(id as never, 4242)), `Testprofil ${id}`);
    },
    devTools: () => import('./dev/tools'),
    /** dev: model viewer module (turntable of one model on its own canvas; never touches the save) */
    modelPreview: () => import('./render/preview'),
    exportSave: async () => (await import('./save/serialize')).exportSave(game.state),
    importSave: async (text: string) => game.replaceState((await import('./save/serialize')).importSave(text), 'Importiert'),
  };
  await game.boot();
  app.update();
  hideBoot();
  void requestPersistence();
  void loadWorld(game, app);
  registerSW();
}

/** import a lazy chunk; after a deploy an old page may miss it: retry once, then offer a reload */
async function importChunk<T>(f: () => Promise<T>): Promise<T> {
  try { return await f(); } catch (e) {
    await new Promise((r) => setTimeout(r, 1200));
    try { return await f(); } catch {
      if (!sessionStorage.getItem('aeon.chunkReload')) { sessionStorage.setItem('aeon.chunkReload', '1'); location.reload(); }
      throw e;
    }
  }
}

async function loadWorld(game: Game, app: App): Promise<void> {
  const canvas = document.getElementById('world') as HTMLCanvasElement;
  let reason = '';
  if (prefs.renderer !== '2d') {
    try {
      const mod = await importChunk(() => import('./render/world'));
      sessionStorage.removeItem('aeon.chunkReload');
      const probe = mod.probeWebGL();
      if (!probe.ok) throw new Error(probe.reason);
      const world = new mod.World(canvas, () => game.state, () => game.rates.valueRate.log10(), () => game.rates);
      world.onFail = (why) => {
        // expected, handled fallback: keep it in the diagnostics log, but not as a console error
        game.diag.errors.push(`${new Date().toLocaleTimeString()} 3D-Welt abgeschaltet: ${why}`);
        console.warn('3D-Welt abgeschaltet:', why);
        game.toast('Die 3D-Darstellung funktioniert auf diesem Gerät nicht zuverlässig – die 2D-Karte übernimmt.', 'warn');
        void loadFlat(game, app, canvas, why);
      };
      app.world = world;
      world.start();
      return;
    } catch (e) {
      reason = (e as Error)?.message ?? String(e);
      console.warn('3D-Welt nicht verfügbar:', reason);
    }
  } else reason = 'In den Einstellungen gewählt';
  await loadFlat(game, app, canvas, reason);
  if (prefs.renderer !== '2d') game.toast('3D-Darstellung nicht verfügbar – die Welt wird als 2D-Karte gezeigt.', 'warn');
}

/** the 2D map on its own canvas (a canvas that held a WebGL context cannot switch to 2D) */
async function loadFlat(game: Game, app: App, glCanvas: HTMLCanvasElement, reason: string): Promise<void> {
  try {
    const { FlatWorld } = await importChunk(() => import('./render/flat'));
    glCanvas.style.display = 'none';
    const c = document.createElement('canvas');
    c.id = 'world2d';
    c.className = 'world2d';
    glCanvas.parentElement?.insertBefore(c, glCanvas.nextSibling);
    const fw = new FlatWorld(c, () => game.state, () => game.rates);
    fw.reason = reason;
    app.world?.stop();
    app.world = fw;
    fw.start();
  } catch (e) {
    game.error(e);
    glCanvas.style.background = 'radial-gradient(ellipse at 50% 40%, #0d1a33, #03050a 70%)';
    game.toast('Weltdarstellung nicht verfügbar – das Spiel läuft ohne Grafik weiter.', 'warn');
  }
}

function hideBoot(): void {
  const b = document.getElementById('boot');
  if (!b) return;
  b.classList.add('gone');
  setTimeout(() => b.remove(), 900);
}

function registerSW(): void {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
    // look for a new version whenever the game comes back to the foreground
    document.addEventListener('visibilitychange', () => { if (!document.hidden) void reg.update().catch(() => undefined); });
  }).catch(() => undefined);
  // a new version took over while this page runs old code: offer a reload (the save is kept)
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!had) return;
    const w = window as unknown as { aeon?: { game?: Game } };
    w.aeon?.game?.toast('Neue Version installiert – zum Aktualisieren die Seite neu laden.', 'info');
  });
}

main().catch((e) => {
  console.error(e);
  const b = document.getElementById('boot');
  if (b) b.innerHTML = `<div class="boot-logo"><h1>AEON</h1><p>Start fehlgeschlagen: ${String((e as Error)?.message ?? e)}</p></div>`;
});
