import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const astro = fileURLToPath(new URL('../node_modules/astro/bin/astro.mjs', import.meta.url));
const args = process.argv.slice(2);
const runtime = args[0] === '--cloudflare' ? 'cloudflare' : 'node';
if (runtime === 'cloudflare') args.shift();
const result = spawnSync(process.execPath, [astro, 'build', ...args], {
  stdio: 'inherit',
  env: { ...process.env, BALLQISH_STOREFRONT_RUNTIME: runtime },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
