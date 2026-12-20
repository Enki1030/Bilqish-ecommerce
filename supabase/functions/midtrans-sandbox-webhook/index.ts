import { createClient } from 'npm:@supabase/supabase-js@2.110.7';
import { timingSafeEqual } from 'node:crypto';
import { createMidtransSandbox, PaymentError } from '../../../ecommerce/src/lib/server/midtrans-sandbox.mjs';
import { applyMidtransNotification, reconcileSandboxPayment } from '../../../ecommerce/src/lib/server/midtrans-webhook.mjs';

const stagingUrl = 'https://cwwcatlrwhbrkufeascd.supabase.co';
const json = (body: object, status: number) =>
  Response.json(body,{status,headers:{'Cache-Control':'no-store'}});

Deno.serve(async request => {
  const path=new URL(request.url).pathname.replace(/\/$/,'');
  const isWebhook=path.endsWith('/midtrans-sandbox-webhook');
  const isWorker=path.endsWith('/midtrans-sandbox-webhook/reconcile');
  if (!isWebhook && !isWorker) return json({error:'not_found'},404);
  if (isWebhook && request.method==='HEAD') return new Response(null,{status:200,headers:{'Cache-Control':'no-store'}});
  if (isWebhook && request.method==='GET') return json({reachable:true},200);
  if (request.method !== 'POST') return json({error:'method_not_allowed'},405);
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const serverKey = Deno.env.get('MIDTRANS_SANDBOX_SERVER_KEY');
  const signatureSecret = Deno.env.get('MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY');
  if (url !== stagingUrl || !serviceKey || !serverKey?.startsWith('SB-Mid-server-')) {
    return json({error:'sandbox_unconfigured'},503);
  }
  const provider=createMidtransSandbox({serverKey,signatureSecret});
  const trusted=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  if (isWorker) {
    const secret=Deno.env.get('MIDTRANS_RECONCILIATION_SECRET');
    const supplied=request.headers.get('authorization') ?? '';
    if (!secret || secret.length<32) return json({error:'sandbox_unconfigured'},503);
    const encode=new TextEncoder();
    const expected=encode.encode('Bearer '+secret);
    const actual=encode.encode(supplied);
    if (expected.length!==actual.length || !timingSafeEqual(expected,actual)) return json({error:'unauthorized'},401);
    const {data:due,error:claimError}=await trusted.rpc('claim_sandbox_reconciliation',{batch_size:5});
    const {data:unstarted,error:lookupError}=await trusted.rpc('list_expired_unstarted_orders',{batch_size:5});
    if (claimError || lookupError) return json({error:'sandbox_retry_required'},503);
    let checked=0, deferred=0, released=0;
    for (const row of due) {
      try { await reconcileSandboxPayment(row.external_id,provider,trusted); checked++; }
      catch { deferred++; }
    }
    for (const row of unstarted) {
      const {data,error}=await trusted.rpc('release_expired_unstarted_order',{target:row.order_id});
      if (error) deferred++;
      else if (data) released++;
    }
    return json({checked,deferred,released},200);
  }
  const stream = request.body?.getReader();
  if (!stream) return json({error:'invalid_notification'},400);
  const decoder=new TextDecoder();
  let raw='', length=0;
  try {
    for (;;) {
      const { done,value }=await stream.read();
      if (done) break;
      length+=value.byteLength;
      if (length>8192) {
        await stream.cancel();
        return json({error:'invalid_notification'},413);
      }
      raw+=decoder.decode(value,{stream:true});
    }
    raw+=decoder.decode();
    const notification=JSON.parse(raw);
    const outcome=await applyMidtransNotification(notification,provider,trusted);
    return json({accepted:true,...(outcome==='ignored' && {ignored:true})},200);
  } catch (error) {
    if (error instanceof SyntaxError) return json({error:'invalid_notification'},400);
    return error instanceof PaymentError && error.code==='invalid_notification'
      ? json({error:'invalid_notification'},401) : json({error:'sandbox_retry_required'},503);
  }
});
