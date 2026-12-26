export const demoProjectOrigin = 'https://iajpmjeqgxouqltqrwgp.supabase.co';

export function getDemoCheckout(url, backendOrigin, env) {
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  const buyers = new Set((env.BALLQISH_DEMO_BUYERS ?? '').split(',')
    .map(value => value.trim().toLowerCase()).filter(Boolean));
  const allowSignups = env.BALLQISH_DEMO_ALLOW_SIGNUPS === '1';
  const hostedOrigins = new Set((env.BALLQISH_DEMO_HOSTED_ORIGIN ?? '').split(',')
    .map(value => value.trim().replace(/\/$/, '')).filter(Boolean));
  const checks = {
    ballqishProject: backendOrigin === demoProjectOrigin,
    demoEnabled: env.BALLQISH_DEMO_CHECKOUT === '1',
    hostedOriginMatches: url.protocol === 'https:' && hostedOrigins.has(url.origin),
    buyerAccessConfigured: allowSignups || buyers.size > 0,
    signatureSecretConfigured: Boolean(env.MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY?.trim()),
  };
  const hosted = checks.hostedOriginMatches && checks.buyerAccessConfigured && checks.signatureSecretConfigured;
  const enabled = checks.ballqishProject && checks.demoEnabled && (loopback || hosted);

  return {
    loopback,
    hosted,
    checks,
    allowsBuyer: (user) => Boolean(enabled && user.email_confirmed_at && user.email && !user.is_anonymous && (
      (hosted && allowSignups) || (loopback && buyers.size === 0) || buyers.has(user.email.toLowerCase())
    )),
    enabled,
  };
}
