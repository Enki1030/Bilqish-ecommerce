export const demoProjectOrigin = 'https://iajpmjeqgxouqltqrwgp.supabase.co';

export function getDemoCheckout(url, backendOrigin, env) {
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  const buyers = new Set((env.BALLQISH_DEMO_BUYERS ?? '').split(',')
    .map(value => value.trim().toLowerCase()).filter(Boolean));
  const hosted = url.protocol === 'https:' && url.origin === env.BALLQISH_DEMO_HOSTED_ORIGIN &&
    buyers.size > 0 && Boolean(env.MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY?.trim());

  return {
    loopback,
    hosted,
    buyers,
    enabled: backendOrigin === demoProjectOrigin && env.BALLQISH_DEMO_CHECKOUT === '1' && (loopback || hosted),
  };
}
