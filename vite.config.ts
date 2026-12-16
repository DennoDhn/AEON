import { defineConfig, type Plugin } from 'vite';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
const BUILD_ID = `${pkg.version}-${Date.now().toString(36)}`;

/**
 * Emits a service worker that precaches every file of the build (hashed
 * assets, index, manifest, icons) so the game runs fully offline after the
 * first visit. Cache name changes with every build → clean updates.
 */
function serviceWorker(): Plugin {
  return {
    name: 'aeon-sw',
    apply: 'build',
    generateBundle(_opts, bundle) {
      const files = Object.keys(bundle).filter((f) => !f.endsWith('.map'));
      const extra = ['./', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon.svg', 'icons/maskable-512.png', 'icons/apple-touch-icon.png'];
      const list = [...new Set([...extra, ...files])];
      const src = readFileSync(new URL('./src/sw-template.js', import.meta.url), 'utf8')
        .replace('__CACHE__', `aeon-${BUILD_ID}`)
        .replace('__FILES__', JSON.stringify(list));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: src });
    },
  };
}

export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __BUILD_ID__: JSON.stringify(BUILD_ID) },
  build: { target: 'es2020', sourcemap: false, chunkSizeWarningLimit: 900, assetsInlineLimit: 0 },
  worker: { format: 'es' },
  plugins: [serviceWorker()],
  test: { environment: 'node', include: ['tests/**/*.test.ts'], testTimeout: 60000 },
} as Parameters<typeof defineConfig>[0]);
