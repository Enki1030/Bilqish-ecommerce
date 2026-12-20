import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const astro = fileURLToPath(new URL('../node_modules/astro/bin/astro.mjs', import.meta.url));
const result = spawnSync(process.execPath, [astro, 'build', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, BALLQISH_STOREFRONT_RUNTIME: 'node' },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
