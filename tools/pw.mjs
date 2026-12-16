// Resolves Playwright from the project or from the global installation.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import path from 'node:path';
export async function loadPlaywright() {
  try { return await import('playwright'); } catch { /* fall back to global */ }
  const root = execSync('npm root -g').toString().trim();
  return createRequire(import.meta.url)(path.join(root, 'playwright'));
}
