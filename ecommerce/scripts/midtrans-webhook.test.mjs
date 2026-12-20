import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createMidtransSandbox } from '../src/lib/server/midtrans-sandbox.mjs';
import { applyMidtransNotification } from '../src/lib/server/midtrans-webhook.mjs';

const serverKey = 'SB-Mid-server-test';
const signatureSecret='synthetic-notification-secret';
const orderId = 'ballqish-sb-11111111-1111-4111-8111-111111111111';

test('Sandbox requests reject upstream redirects without forwarding credentials', async () => {
  let requests = 0;
  const provider = createMidtransSandbox({ serverKey, fetcher: async (_url, init) => {
    requests++;
    assert.equal(init.redirect, 'manual');
    return Response.redirect('https://unexpected.example/');
  }});
  await assert.rejects(provider.status(orderId), { code: 'payment_status_unknown' });
  assert.equal(requests, 1);
});

test('webhook sends only authoritative Sandbox status and amount to settlement RPC', async () => {
  let lookups = 0;
  const provider = createMidtransSandbox({serverKey,signatureSecret,fetcher:async (url,init) => {
    lookups++;
    assert.equal(new URL(url).hostname,'api.sandbox.midtrans.com');
    assert.equal(init.headers.Authorization,'Basic '+Buffer.from(serverKey+':').toString('base64'));
    return Response.json({order_id:orderId,transaction_id:'fixture-transaction',
      transaction_status:'settlement',gross_amount:'85000.00',currency:'IDR'});
  }});
  const db = {rpc: async (name,args) => {
    assert.equal(name,'apply_sandbox_payment_notification');
    assert.deepEqual(args,{external_id:orderId,transaction_id:'fixture-transaction',
      observed_status:'settlement',verified_amount:85000});
    return {data:'settled',error:null};
  }};
  const event = {order_id:orderId,status_code:'201',gross_amount:'999.00',transaction_status:'pending'};
  await assert.rejects(applyMidtransNotification(event,provider,db), {code:'invalid_notification'});
  assert.equal(lookups,0);
  event.signature_key=createHash('sha512').update(orderId+event.status_code+event.gross_amount+serverKey).digest('hex');
  await assert.rejects(applyMidtransNotification(event,provider,db), {code:'invalid_notification'});
  assert.equal(lookups,0);
  event.signature_key=createHash('sha512').update(orderId+event.status_code+event.gross_amount+signatureSecret).digest('hex');
  assert.equal(await applyMidtransNotification(event,provider,db),'settled');
  assert.equal(lookups,1);
});

test('signed unrelated probe is acknowledged without calling the provider or database', async () => {
  const provider=createMidtransSandbox({serverKey,signatureSecret,fetcher:async ()=>assert.fail('unexpected API call')});
  const db={rpc:async ()=>assert.fail('unexpected database call')};
  const event={order_id:'notification-probe',status_code:'200',gross_amount:'10000.00'};
  event.signature_key=createHash('sha512')
    .update(event.order_id+event.status_code+event.gross_amount+signatureSecret).digest('hex');
  assert.equal(await applyMidtransNotification(event,provider,db),'ignored');
  await assert.rejects(applyMidtransNotification({...event,signature_key:undefined},provider,db),{code:'invalid_notification'});
  await assert.rejects(applyMidtransNotification(event,createMidtransSandbox({serverKey}),db),
    {code:'sandbox_signature_unconfigured'});
});
