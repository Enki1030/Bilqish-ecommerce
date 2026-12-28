import { createClient } from 'npm:@supabase/supabase-js@2.110.7';
import { timingSafeEqual } from 'node:crypto';
import { buildEmail, sendEmail } from './email.mjs';
import { buildOrderEmail } from './order-email.mjs';

// Dipanggil oleh jadwal di supabase/production/enable_admin_notification_cron.sql, bukan oleh browser.
const json = (body: object, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

Deno.serve(async request => {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const secret = Deno.env.get('ADMIN_NOTIFICATION_SECRET');
  const apiKey = Deno.env.get('RESEND_API_KEY');
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!secret || secret.length < 32 || !apiKey || !url || !serviceKey) return json({ error: 'unconfigured' }, 503);
  const encoder = new TextEncoder();
  const expected = encoder.encode('Bearer ' + secret);
  const supplied = encoder.encode(request.headers.get('authorization') ?? '');
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return json({ error: 'unauthorized' }, 401);

  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: claim, error } = await db.rpc('claim_admin_notification_email');
  if (error) return json({ error: 'database_unavailable' }, 503);
  if (!claim) return json({ sent: 0 });

  const adminUrl = Deno.env.get('ADMIN_URL') || 'https://ballqish-admin.pages.dev';
  const order = claim.items.length === 1 ? claim.items[0].order : null;
  const result = await sendEmail({
    apiKey,
    from: Deno.env.get('ADMIN_NOTIFICATION_FROM') || 'Ballqish <onboarding@resend.dev>',
    batch: claim.batch,
    recipients: claim.recipients,
    email: order ? buildOrderEmail(order, adminUrl) : buildEmail(claim.items, adminUrl),
  });
  // Bila hasilnya tidak jelas, kelompok dibiarkan dan dicoba lagi dengan nomor yang sama.
  if (result.unknown) return json({ sent: 0, pending: true });
  const { error: finishError } = await db.rpc('finish_admin_notification_email', {
    batch: claim.batch, failure: result.failure ?? null, can_retry: result.retry ?? true,
  });
  if (finishError) return json({ error: 'database_unavailable' }, 503);
  return result.failure ? json({ error: 'email_rejected' }, 502) : json({ sent: claim.items.length });
});
