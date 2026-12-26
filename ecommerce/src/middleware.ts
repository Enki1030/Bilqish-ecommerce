import { defineMiddleware } from 'astro:middleware';
import { httpsRedirect, securityHeaders } from './lib/server/security.mjs';
import { siteOrigin } from './lib/site';

export const onRequest = defineMiddleware(async (context, next) => {
  if (context.isPrerendered) return next();
  const secureUrl = httpsRedirect(context.url, context.request.headers.get('x-forwarded-proto'), siteOrigin);
  if (secureUrl) return new Response(null, { status: 308, headers: { Location: secureUrl } });
  const response = await next();
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(securityHeaders(context.url.pathname))) headers.set(name, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
});
