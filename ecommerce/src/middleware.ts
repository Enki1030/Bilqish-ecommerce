import { defineMiddleware } from 'astro:middleware';
import { httpsRedirect, securityHeaders } from './lib/server/security.mjs';
import { siteOrigin } from './lib/site';
import { storefrontGoogleTag } from './lib/analytics.mjs';

export const onRequest = defineMiddleware(async (context, next) => {
  if (context.isPrerendered) return next();
  const secureUrl = httpsRedirect(context.url, context.request.headers.get('x-forwarded-proto'), siteOrigin);
  if (secureUrl) return new Response(null, { status: 308, headers: { Location: secureUrl } });
  const response = await next();
  const headers = new Headers(response.headers);
  const analyticsEnabled = Boolean(storefrontGoogleTag(context.url));
  for (const [name, value] of Object.entries(securityHeaders(context.url.pathname, analyticsEnabled))) headers.set(name, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
});
