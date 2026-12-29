// public/_headers hanya berlaku untuk file statis. Halaman yang dirender Worker memakai header dari sini.
const policy = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "script-src 'self' 'unsafe-inline' https://unpkg.com https://static.cloudflareinsights.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: https:",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://nominatim.openstreetmap.org https://ipwhois.app https://cloudflareinsights.com",
];

export function securityHeaders(pathname, analyticsEnabled = false) {
  // Snap Midtrans memuat domain yang berubah-ubah, jadi kebijakan di halaman checkout baru dipantau.
  const csp = pathname.startsWith('/checkout') ? 'Content-Security-Policy-Report-Only' : 'Content-Security-Policy';
  return {
    [csp]: policy.map(directive => {
      if (!analyticsEnabled) return directive;
      if (directive.startsWith('script-src ')) return directive + ' https://www.googletagmanager.com';
      if (directive.startsWith('connect-src ')) {
        return directive + ' https://*.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com';
      }
      return directive;
    }).join('; '),
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self)',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  };
}

/** Alamat HTTPS bila permintaan ke domain toko datang lewat HTTP, selain itu null. */
export function httpsRedirect(url, forwardedProto, siteOrigin) {
  const site = new URL(siteOrigin);
  // Kedua sumber harus sepakat bahwa ini HTTP. Satu saja menyebut HTTPS berarti pengunjung sudah aman,
  // dan mengalihkannya lagi akan membuat pengalihan berulang tanpa henti.
  const forwarded = forwardedProto?.split(',')[0].trim() || 'http';
  if (site.protocol !== 'https:' || url.hostname !== site.hostname || url.protocol !== 'http:' || forwarded !== 'http') return null;
  return site.origin + url.pathname + url.search;
}
