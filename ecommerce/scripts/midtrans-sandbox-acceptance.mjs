import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const edge='https://cwwcatlrwhbrkufeascd.supabase.co/functions/v1/midtrans-sandbox-webhook';
const statusHost='https://api.sandbox.midtrans.com';
const snapHost='https://app.sandbox.midtrans.com';
const simulator='https://simulator.sandbox.midtrans.com';

async function eventually(read, valid, label, limit=45) {
  let result;
  for (let attempt=0;attempt<limit;attempt++) {
    result=await read();
    if (valid(result)) return result;
    await delay(2000);
  }
  const actual=Array.isArray(result) ? result[0]?.status : result?.transaction_status;
  assert.fail(label+(typeof actual==='string' && /^[a-z_]{1,30}$/.test(actual) ? ' (last status '+actual+')' : ''));
}

export async function actualSandboxPayment({post,orderId,attemptId,product,customer,admin,query,channel,scenario,openShop}) {
  const key=process.env.MIDTRANS_SANDBOX_SERVER_KEY;
  assert.ok(key?.startsWith('SB-Mid-server-'),'Sandbox Server Key required');
  const auth={Accept:'application/json',Authorization:'Basic '+Buffer.from(key+':').toString('base64')};
  const {chromium}=await import(pathToFileURL(process.env.BALLQISH_PLAYWRIGHT_MODULE).href);
  const manual=process.env.BALLQISH_SANDBOX_TEST_MANUAL==='1';
  const browser=await chromium.launch({executablePath:process.env.BALLQISH_BROWSER_EXECUTABLE,headless:!manual});
  try {
  const shop=openShop ? await openShop(browser) : null;
  if (shop) ({orderId,attemptId}=shop);
  const externalId='ballqish-sb-'+attemptId;
  const api=async (action,method='GET') => {
    const response=await fetch(statusHost+'/v2/'+externalId+'/'+action,{
      method,headers:auth,redirect:'error',signal:AbortSignal.timeout(10000),
    });
    return response.json();
  };
  const amount=100000;
  const payload={orderId,attemptId};
  const payment=await post('sandbox-payment',payload);
  assert.ok(typeof payment.token==='string' && payment.token.length>0,'Snap issued a token');
  assert.ok((await post('sandbox-payment',payload)).token===payment.token,'Lost response recovery returns the original Snap session');
  const duplicate=await post('sandbox-payment',{orderId,attemptId:crypto.randomUUID()},409);
  assert.equal(duplicate.error,'payment_unavailable');
  console.log('PASS actual Snap issue, same-attempt recovery, and parallel-attempt rejection ('+channel+')');

  const before=await query(`select stock, (select allocation_state from public.orders where id='${orderId}') as allocation
    from public.product_size_stocks where product_id='${product}' and size='39'`);
  assert.deepEqual(before,[{stock:1,allocation:'held'}]);
  const invalid=await fetch(edge,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
  assert.equal(invalid.status,401);
    const page=shop?.page ?? await browser.newPage();
    const snap=shop ? page.frameLocator('iframe[src*="app.sandbox.midtrans.com"]').first() : page;
    const imageRequests=new Set();
    page.on('response',response=>{
      const url=new URL(response.url());
      if (response.ok() && url.hostname.endsWith('.sandbox.midtrans.com')
        && /qr/i.test(url.pathname) && response.headers()['content-type']?.startsWith('image/')) {
        imageRequests.add(url.href);
      }
    });
    const url=payment.checkoutUrl ?? snapHost+'/snap/v2/vtweb/'+encodeURIComponent(payment.token);
    assert.equal(new URL(url).origin,snapHost);
    if (!shop) await page.goto(url,{waitUntil:'commit',timeout:20000}).catch(()=>{
      throw new Error('Hosted Snap navigation timed out');
    });
    try {
      if (channel==='bca') {
        const group=snap.getByText(/^(bank transfer|transfer bank|virtual account)$/i).first();
        const direct=snap.getByText(/^(bca|bca virtual account|bca va)$/i).first();
        await group.or(direct).first().waitFor({timeout:15000});
        if (await group.isVisible()) await group.click({timeout:5000});
        await direct.click({timeout:12000});
      } else {
        const method=snap.getByText(channel==='qris' ? /GoPay.*QRIS|^QRIS$/i : /GoPay.*QRIS|^GoPay$/i).first();
        try {
          await method.click({timeout:15000});
        } catch (error) {
          const current=channel==='qris' ? await api('status') : null;
          if (current?.payment_type!=='qris' || current.transaction_status!=='pending') throw error;
        }
      }
      const continueButton=snap.getByRole('button',{name:/^(pay now|bayar sekarang|continue|lanjutkan)$/i}).first();
      if (await continueButton.isVisible()) await continueButton.click({timeout:5000});
    } catch (error) {
      const text=await snap.locator('body').innerText({timeout:3000}).catch(()=>'');
      const labels=[...new Set(text.match(/bank transfer|transfer bank|virtual account|bca|bni|gopay|qris|continue|lanjutkan|pay now|bayar sekarang|payment method|metode pembayaran|not available|tidak tersedia|something went wrong|transaksi|order|expired/ig) ?? [])];
      console.log('Visible known Snap labels:',labels.join(', '));
      if (!manual) throw error;
      console.log('Manual Sandbox payment method selection pending in the visible Snap window.');
    }
    const pending=await eventually(()=>api('status'),data=>data.transaction_status==='pending','Provider pending not observed',manual ? 60 : 8);
    if (channel==='qris') assert.equal(pending.payment_type,'qris','Expected provider to identify the transaction as QRIS');
    if (channel==='gopay') {
      assert.ok(pending.payment_type==='gopay', 'Snap did not return a separate GoPay transaction');
    }
    assert.equal(Number(pending.gross_amount),amount);
    const orderBefore=await customer.from('orders').select('payment_status').eq('id',orderId).single();
    assert.ok(['unpaid','pending'].includes(orderBefore.data?.payment_status));
    console.log('PASS actual '+channel+' pending with physical stock retained');
    if (scenario==='settlement') {
      const sim=await browser.newPage();
      if (channel==='bca') {
        const va=pending.va_numbers?.find(row=>row.bank==='bca')?.va_number;
        assert.match(va ?? '',/^\d{8,24}$/);
        await sim.goto(simulator+'/bca/va/index');
        await sim.locator('input:not([type=hidden]):not([type=submit]):not([type=button])').first().fill(va);
      } else {
        const qr=await snap.locator('img[src*="sandbox.midtrans.com"],img[src*="sbx.midtrans.com"]').evaluateAll(images=>{
          const candidates=images.map(image=>image.src);
          return candidates.find(src=>src.startsWith('https://merchants-app.sbx.midtrans.com/v4/qris/') && /\/qr-code(?:\?|$)/i.test(src))
            ?? candidates.find(src=>src.startsWith('https://api.sandbox.midtrans.com/') && /qr/i.test(src))
            ?? candidates.find(src=>/\/qr-code(?:\?|$)|\/qris\//i.test(src) && !/\.(svg|webp)(?:\?|$)/i.test(src));
        }) ?? [...imageRequests].find(src=>src.startsWith('https://api.sandbox.midtrans.com/'));
        if (!qr) {
          const paths=await page.locator('img').evaluateAll(images=>images.map(image=>{
            const url=new URL(image.src,location.href);
            return url.protocol==='https:' ? url.hostname+url.pathname.split('/').map(part=>
              /^(v[0-9]|qr-code|qrcode|qris|gopay|assets|logo|images|snap|api|actions|transaction)$/i.test(part)
                ? part : part ? '*' : '').join('/') : url.protocol;
          }));
          console.log('Snap image route hints:',[...new Set(paths)].join(' '));
        }
        assert.ok(qr,'QR URL must be visible in Snap');
        const isLegacy=new URL(qr).pathname.includes('/v2/gopay/');
        console.log('Sandbox QR provider method:',pending.payment_type,
          'image route type:',isLegacy ? 'legacy GoPay' : 'modern');
        await sim.goto(simulator+(isLegacy ? '/gopay/ui/index' : '/v2/qris/index'));
        await sim.locator('input[name="qrCodeUrl"],input[placeholder*="QR Code Image"]').first().fill(qr);
      }
      const submit=channel==='bca' ? sim.locator('form input[type=submit],form button[type=submit]').first()
        : sim.getByRole('button',{name:/scan qr/i}).first();
      await submit.click({timeout:10000});
      if (manual) {
        await sim.bringToFront();
        console.log('Konfirmasi pembayaran pada tab simulator Midtrans yang terbuka.');
      } else try {
        await sim.getByRole('button',{name:/\b(pay|simulate|bayar|confirm)\b/i})
          .or(sim.getByRole('link',{name:/\b(pay|simulate|bayar|confirm)\b/i})).last().click({timeout:20000});
      } catch (error) {
        const labels=await sim.locator('button,input[type=submit],input[type=button]').evaluateAll(elements=>
          elements.map(element=>element.value || element.textContent?.trim())
            .filter(text=>text && /^[a-zA-Z ()_-]{1,45}$/.test(text)));
        const text=await sim.locator('body').innerText().catch(()=>'');
        console.log('Simulator navigation:',new URL(sim.url()).pathname.replace(/[^/]+(?=$)/,value=>
          ['payment','index','confirm','success'].includes(value) ? value : '*'));
        console.log('Simulator button labels:',labels.join(', '), 'status hints:',
          [...new Set(text.match(/invalid|not found|success|error|transaction|approved|pending|cancel|payment|details|confirmation/ig) ?? [])].join(', '));
        throw error;
      }
    } else {
      const transition=await api(scenario,'POST');
      const returned=String(transition.status_code);
      assert.ok(returned==='200' || (scenario==='expire' && returned==='407'),
        'Sandbox '+scenario+' API returned '+(/^[0-9]{3}$/.test(returned) ? returned : 'unknown status'));
    }

    const expected=scenario==='settlement' ? 'settlement' : scenario;
    const observed=await eventually(()=>api('status'),data=>data.transaction_status===expected,'Provider outcome '+expected,manual ? 135 : 45);
    const attemptState=()=>query(`select a.status, a.applied_at is not null as applied,
        a.last_verified_notification_at is not null as callback,
        coalesce(a.last_verified_notification_at>=o.paid_at,false) as settlement_callback,
        a.check_attempts from public.payment_attempts a join public.orders o on o.id=a.order_id
      where a.external_order_id='${externalId}'`);
    const state=await eventually(attemptState,
    rows=>rows[0]?.status===({settlement:'settled',expire:'expired',cancel:'failed'}[scenario]),
    'No verified staging order update for '+scenario,24);
    const inventory=await query(`select stock,(select allocation_state from public.orders where id='${orderId}') as allocation
      from public.product_size_stocks where product_id='${product}' and size='39'`);
    assert.deepEqual(inventory,scenario==='settlement' ? [{stock:0,allocation:'committed'}] : [{stock:1,allocation:'released'}]);
    assert.equal(state[0].applied,scenario==='settlement');
    console.log('PASS actual '+channel+' '+scenario+' with stock and order state; verified callback:',
      state[0].callback,'scheduler checks:',state[0].check_attempts);
    if (openShop && (scenario==='settlement' || scenario==='cancel')) {
      const expectedMessage = scenario==='settlement' ? 'Pembayaran Sandbox berhasil.' : 'Pesanan Sandbox dibatalkan.';
      await page.waitForFunction(message=>document.querySelector('#local-jnt-feedback')?.textContent?.includes(message),
        expectedMessage,{timeout:35000});
      console.log('PASS storefront payment status message for '+scenario);
    }
    if (scenario==='settlement') {
      const {data:adminOrders,error:adminListError}=await admin.rpc('list_admin_orders',{page_offset:0,page_limit:100});
      assert.ok(!adminListError && adminOrders?.some(row=>row.id===orderId && row.payment_status==='paid'));
      console.log('PASS paid order in admin dashboard data source');
      const delivered=state[0].settlement_callback || await eventually(attemptState,rows=>Boolean(rows[0]?.settlement_callback),
        'Provider callback not observed before controlled replay',8).then(()=>true,()=>false);
      console.log(delivered?'PASS provider callback observed before controlled replay':'Provider callback still unobserved before controlled replay');
      const event={order_id:externalId,status_code:String(observed.status_code),gross_amount:String(observed.gross_amount)};
      const secret=process.env.MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY;
      assert.ok(secret?.trim(),'Sandbox Signature Secret Key required for the controlled notification replay');
      const signature_key=createHash('sha512').update(event.order_id+event.status_code+event.gross_amount+secret).digest('hex');
      const replay=await fetch(edge,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({...event,signature_key}),redirect:'error',signal:AbortSignal.timeout(10000)});
      assert.equal(replay.status,200);
      assert.deepEqual(await query(`select stock from public.product_size_stocks where product_id='${product}' and size='39'`),[{stock:0}]);
      console.log('PASS controlled duplicate delivery with authoritative Sandbox Status API and no double stock decrement');
      const {error:processError}=await admin.rpc('advance_admin_order',{target:orderId,operation:'process'});
      const {error:dispatchError}=await admin.rpc('advance_admin_order',{target:orderId,operation:'dispatch',tracking:'SANDBOX-JNT-'+attemptId.slice(0,8)});
      assert.ok(!processError && !dispatchError,'Fixture fulfillment should accept verified payment');
      const {data}=await customer.from('orders').select('fulfillment_status,tracking_number').eq('id',orderId).single();
      assert.deepEqual(data,{fulfillment_status:'shipped',tracking_number:'SANDBOX-JNT-'+attemptId.slice(0,8)});
      console.log('PASS admin fulfillment and customer-visible synthetic J&T receipt');
    }
  } finally {
    await browser.close();
  }
}
