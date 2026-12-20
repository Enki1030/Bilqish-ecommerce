import assert from 'node:assert/strict';
import test from 'node:test';
import { demoProjectOrigin, getDemoCheckout } from '../src/lib/server/demo-checkout.mjs';

const storefront = new URL('https://demo.example/checkout');
const env = {
  BALLQISH_DEMO_CHECKOUT: '1',
  BALLQISH_DEMO_HOSTED_ORIGIN: storefront.origin,
  BALLQISH_DEMO_BUYERS: ' Demo@example.com ',
  MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY: 'fixture-secret',
};

test('hosted demo is restricted to its configured origin and production catalog', () => {
  const access = getDemoCheckout(storefront, demoProjectOrigin, env);
  assert.equal(access.enabled, true);
  assert.deepEqual([...access.buyers], ['demo@example.com']);
  assert.equal(getDemoCheckout(new URL('https://other.example'), demoProjectOrigin, env).enabled, false);
  assert.equal(getDemoCheckout(storefront, 'https://staging.example', env).enabled, false);
});

test('hosted demo requires an opted-in buyer list and webhook secret; local demo still works', () => {
  for (const key of ['BALLQISH_DEMO_CHECKOUT', 'BALLQISH_DEMO_BUYERS', 'MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY']) {
    assert.equal(getDemoCheckout(storefront, demoProjectOrigin, { ...env, [key]: '' }).enabled, false);
  }
  assert.equal(getDemoCheckout(new URL('http://localhost:4217'), demoProjectOrigin,
    { BALLQISH_DEMO_CHECKOUT: '1' }).enabled, true);
});
