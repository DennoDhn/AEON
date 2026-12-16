/**
 * Entry point: boots storage + game state, audio, the 3D world and the UI.
 * The renderer is loaded as a separate chunk so the game becomes interactive
 * even before (or without) WebGL.
 */
import './ui/style.css';
import { Game } from './game';
import { App, type WorldApi } from './ui/app';
import { AudioEngine } from './audio/engine';
import { savePrefs } from './ui/prefs';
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

async function loadWorld(game: Game, app: App): Promise<void> {
  const canvas = document.getElementById('world') as HTMLCanvasElement;
  try {
    const mod = await import('./render/world');
    if (!mod.webglAvailable()) throw new Error('WebGL nicht verfügbar');
    const world = new mod.World(canvas, () => game.state);
    app.world = world as WorldApi;
    world.setLayer(Math.min(7, Math.max(0, eraLayer(game.state.era))));
    world.start();
  } catch (e) {
    game.error(e);
    canvas.style.background = 'radial-gradient(ellipse at 50% 40%, #0d1a33, #03050a 70%)';
    game.toast('3D-Darstellung nicht verfügbar – das Spiel läuft ohne Grafik weiter.', 'warn');
  }
}

function eraLayer(era: number): number {
  return [0, 0, 1, 1, 2, 3, 4, 5, 5, 5, 6, 7, 7][era] ?? 0;
}

function hideBoot(): void {
  const b = document.getElementById('boot');
  if (!b) return;
  b.classList.add('gone');
  setTimeout(() => b.remove(), 900);
}

function registerSW(): void {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  navigator.serviceWorker.register('./sw.js').catch(() => undefined);
}

main().catch((e) => {
  console.error(e);
  const b = document.getElementById('boot');
  if (b) b.innerHTML = `<div class="boot-logo"><h1>AEON</h1><p>Start fehlgeschlagen: ${String((e as Error)?.message ?? e)}</p></div>`;
});
