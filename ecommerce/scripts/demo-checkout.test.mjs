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
const owner = { email: 'owner@example.com', email_confirmed_at: '2026-12-20T00:00:00Z' };

test('hosted demo is restricted to its configured origin and production catalog', () => {
  const access = getDemoCheckout(storefront, demoProjectOrigin, env);
  assert.equal(access.enabled, true);
  assert.equal(access.allowsBuyer({ ...owner, email: 'demo@example.com' }), true);
  assert.equal(access.allowsBuyer(owner), false);
  assert.equal(getDemoCheckout(new URL('https://other.example'), demoProjectOrigin, env).enabled, false);
  assert.equal(getDemoCheckout(storefront, 'https://staging.example', env).enabled, false);
});

test('a copied storefront homepage URL works with a trailing slash', () => {
  assert.equal(getDemoCheckout(storefront, demoProjectOrigin,
    { ...env, BALLQISH_DEMO_HOSTED_ORIGIN: ` ${storefront.origin}/ ` }).enabled, true);
  assert.equal(getDemoCheckout(storefront, demoProjectOrigin,
    { ...env, BALLQISH_DEMO_HOSTED_ORIGIN: `${storefront.origin}/checkout` }).enabled, false);
});

test('custom domain and workers.dev must each be explicitly allowed', () => {
  const worker = 'https://ballqish-ecommerce.example.workers.dev';
  const configured = { ...env, BALLQISH_DEMO_HOSTED_ORIGIN: `${worker}, https://ballqish.com/` };
  assert.ok(getDemoCheckout(new URL(worker), demoProjectOrigin, configured).enabled);
  assert.ok(getDemoCheckout(new URL('https://ballqish.com/checkout'), demoProjectOrigin, configured).enabled);
  assert.equal(getDemoCheckout(new URL('https://www.ballqish.com'), demoProjectOrigin, configured).enabled, false);
});

test('opt-in hosted signups admit newly verified customers without an allowlist', () => {
  const signupEnv = { ...env, BALLQISH_DEMO_BUYERS: '', BALLQISH_DEMO_ALLOW_SIGNUPS: '1' };
  const access = getDemoCheckout(storefront, demoProjectOrigin, signupEnv);
  assert.equal(access.enabled, true);
  assert.equal(access.allowsBuyer(owner), true);
  assert.equal(access.allowsBuyer({ ...owner, email_confirmed_at: null }), false);
  assert.equal(access.allowsBuyer({ ...owner, is_anonymous: true }), false);
  assert.equal(getDemoCheckout(storefront, demoProjectOrigin,
    { ...signupEnv, MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY: '' }).enabled, false);
  assert.equal(getDemoCheckout(new URL('https://other.example'), demoProjectOrigin, signupEnv).enabled, false);
});

test('hosted demo requires an opted-in buyer list and webhook secret; local demo still works', () => {
  for (const key of ['BALLQISH_DEMO_CHECKOUT', 'BALLQISH_DEMO_BUYERS', 'MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY']) {
    assert.equal(getDemoCheckout(storefront, demoProjectOrigin, { ...env, [key]: '' }).enabled, false);
  }
  assert.equal(getDemoCheckout(new URL('http://localhost:4217'), demoProjectOrigin,
    { BALLQISH_DEMO_CHECKOUT: '1' }).enabled, true);
});

test('hosted diagnostics report only whether checkout requirements are satisfied', () => {
  const { checks } = getDemoCheckout(storefront, demoProjectOrigin,
    { ...env, BALLQISH_DEMO_CHECKOUT: '', MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY: '' });
  assert.deepEqual(checks, {
    ballqishProject: true,
    demoEnabled: false,
    hostedOriginMatches: true,
    buyerAccessConfigured: true,
    signatureSecretConfigured: false,
  });
});
