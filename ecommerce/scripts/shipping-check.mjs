import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { performance } from 'node:perf_hooks';
import { createShippingClient } from '../src/lib/server/rajaongkir.mjs';

const env = parseEnv(readFileSync(new URL('../.env', import.meta.url), 'utf8'));
if (!process.argv.includes('--live-read') && env.RAJAONGKIR_ALLOW_LIVE_READ_TEST !== 'true') {
  console.error('Requires explicit opt-in to read live Shipping Cost rates.');
  process.exit(2);
}
const searchOnly = process.argv.includes('--lookup-only');
const budget = searchOnly ? 1 : 5;
let count = 0;
const fetcher = (url, init) => {
  if (count >= budget) throw Error('Request budget exhausted');
  count++;
  return fetch(url, init);
};
try {
  const api = createShippingClient({ apiKey: env.RAJAONGKIR_API_KEY || env.SANDBOX_RAJAONGKIR, fetcher });
  const timed = async (name, read) => {
    const start = performance.now();
    const result = await read();
    console.log(JSON.stringify({ name, ms: Math.round(performance.now() - start), count: result.length,
      first: name.startsWith('rates') ? result[0] : undefined }));
    return result;
  };
  const origins = await timed('origin lookup', () => api.search('Gambir', 3));
  if (!origins.length) throw Error('No synthetic origin');
  if (!searchOnly) {
    const destinations = await timed('destination lookup', () => api.search('Coblong', 3));
    if (!destinations.length) throw Error('No synthetic destination');
    for (const weight of [1000, 1500]) {
      await timed('rates ' + weight, () => api.rates({ origin: origins[0].id, destination: destinations[0].id, weight }));
    }
    await timed('empty lookup', () => api.search('LokasiFiktifBallqishTidakAda', 3));
  }
} catch (error) {
  console.error(JSON.stringify({ result: 'FAIL', code: error.code ?? 'shipping_check_failed' }));
  process.exitCode = 1;
} finally {
  console.log(JSON.stringify({ mode: 'local read of live provider rates', requests: count }));
}
