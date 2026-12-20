import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { createShippingClient, ShippingError } from '../src/lib/server/rajaongkir.mjs';
import { actualSandboxPayment } from './midtrans-sandbox-acceptance.mjs';

const origin = 'https://cwwcatlrwhbrkufeascd.supabase.co';
const { BALLQISH_STAGING_PUBLISHABLE_KEY: publicKey, BALLQISH_STAGING_SERVICE_ROLE_KEY: serviceKey } = process.env;
assert.ok(publicKey && serviceKey, 'Staging keys must be loaded by the local runner');
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const trusted = createClient(origin,serviceKey,opts);
const anon = createClient(origin,publicKey,opts);
const run = randomUUID();
const accounts = [];
const uploads = [];
const products = [];
const soleOptions = [];
const orders = [];
let shippingCalls = 0;
const email = 'fixture-admin-' + run + '@ballqish.example';
const slug = 'fixture-' + run;
const storefront=process.argv.includes('--ssr')
  ? process.env.BALLQISH_STAGING_STOREFRONT_ORIGIN || 'http://127.0.0.1:4216'
  : 'http://127.0.0.1:4215';
const cli = process.env.BALLQISH_STAGING_CLI;
assert.ok(cli, 'Explicit Supabase CLI executable required');
function fixtureSql(sql) {
  execFileSync(cli,['db','query','--remote=cwwcatlrwhbrkufeascd','--yes',sql],{stdio:'pipe'});
}
function fixtureQuery(sql) {
  return JSON.parse(execFileSync(cli,['db','query','--remote=cwwcatlrwhbrkufeascd','--read-only',
    sql,'--output-format','json'],{encoding:'utf-8',stdio:['ignore','pipe','pipe']})).rows;
}

function result(response, label) {
  assert.ok(!response.error, label + (response.error?.code ? ' [' + response.error.code + ']' : ''));
  return response.data;
}

async function shippingFixture() {
  const enabled = process.argv.includes('--rate-read');
  if (!enabled) return {cost:15000,service:'EZ',eta:null,origin:'1',destination:'2'};
  const client=createShippingClient({apiKey:process.env.SANDBOX_RAJAONGKIR,fetcher:(url,init)=>{
    if (shippingCalls >= 5) throw new ShippingError('staging_shipping_budget', 503);
    shippingCalls++;
    return fetch(url,init);
  }});
  const from=(await client.search('Gambir',3))[0];
  const to=(await client.search('Coblong',3))[0];
  assert.ok(from && to,'synthetic destinations must resolve');
  const options=await client.rates({origin:from.id,destination:to.id,weight:900});
  const rate=options.find(option => option.service==='EZ') ?? options[0];
  assert.ok(rate?.cost>0,'J&T quote is required');
  console.log('PASS RajaOngkir staging synthetic quote',JSON.stringify(
    {calls:shippingCalls,courier:rate.courier,service:rate.service,cost:rate.cost,eta:rate.estimatedDelivery}));
  return {cost:rate.cost,service:rate.service,eta:rate.estimatedDelivery,origin:String(from.id),destination:String(to.id)};
}

async function identity(prefix, userEmail = 'fixture-' + prefix + '-' + run + '@ballqish.example') {
  const password = randomUUID() + randomUUID();
  const {user} = result(await trusted.auth.admin.createUser({email:userEmail,password,email_confirm:true}), 'create '+prefix);
  accounts.push(user.id);
  const client = createClient(origin,publicKey,opts);
  result(await client.auth.signInWithPassword({email:userEmail,password}), 'sign in '+prefix);
  const actual = result(await client.auth.getUser(), 'verify session').user;
  assert.equal(actual.id,user.id);
  return {client,id:user.id,email:userEmail,password};
}

async function browserSmoke(admin, customer, product) {
  if (!process.argv.includes('--browser-smoke')) return;
  const {chromium}=await import(pathToFileURL(process.env.BALLQISH_PLAYWRIGHT_MODULE).href);
  const browser=await chromium.launch({executablePath:process.env.BALLQISH_BROWSER_EXECUTABLE,headless:true});
  try {
    const operator=await browser.newPage();
    await operator.goto('http://127.0.0.1:4214/products');
    await operator.locator('input[type=email]').fill(admin.email);
    await operator.locator('input[type=password]').fill(admin.password);
    await operator.getByRole('button',{name:'Masuk ke Dashboard'}).click();
    await operator.waitForURL('**/dashboard',{timeout:15000});
    await operator.getByRole('link',{name:'Produk & Stok',exact:true}).click();
    await operator.getByText('Sepatu fixture '+run,{exact:true}).waitFor({timeout:15000});
    const parsed = await operator.evaluate(async () => {
      const {buildCsvReport,buildExcelReport}=await import('/src/lib/spreadsheet.ts');
      const {readMarketplaceFile}=await import('/src/lib/marketplaceFile.ts');
      const {detectMapping,prepareMarketplaceRows}=await import('/src/lib/marketplaceCsv.ts');
      const rows=[['No. Pesanan','Waktu Pesanan Dibuat','Nama Produk','Jumlah','Harga Satuan','Status Pesanan'],
        ['fixture-order','2026-01-01 09:00:00','Sepatu fixture',2,85000,'Selesai']];
      const files=[new File([buildCsvReport(rows)],'fixture.csv'),
        new File([await buildExcelReport([{name:'Orders',rows}])],'fixture.xlsx')];
      return Promise.all(files.map(async file=>{
        const parsedFile=await readMarketplaceFile(file);
        return prepareMarketplaceRows(parsedFile,detectMapping(parsedFile.headers));
      }));
    });
    assert.deepEqual(parsed[0],parsed[1]);
    assert.match(JSON.stringify(parsed[0]),/fixture-order/);
    assert.match(JSON.stringify(parsed[0]),/170000/);
    console.log('PASS Marketplace CSV and XLSX export-to-import round trip through browser parser');
    const shopper=await browser.newPage();
    await shopper.goto(storefront+'/login');
    await shopper.locator('#email').fill(customer.email);
    await shopper.locator('#password').fill(customer.password);
    await shopper.locator('#btn-login').click();
    await shopper.waitForURL(url=>url.pathname!=='/login',{timeout:15000});
    const detail=await shopper.goto(storefront+'/product/'+product);
    assert.equal(detail?.status(),200);
    await shopper.locator('[data-size="39"]').click();
    await shopper.locator('#add-to-cart-btn').click();
    await shopper.waitForFunction(id=>{
      const cart=JSON.parse(localStorage.getItem('ballqish_cart') ?? '[]');
      return cart.some(item=>item.id===id && item.size==='39');
    },product);
    await shopper.goto(storefront+'/checkout');
    await shopper.getByRole('heading',{name:'Checkout Pesanan'}).waitFor({timeout:15000});
    console.log('PASS browser smoke: admin login and catalog, customer login, size selection, cart and checkout page');
  } finally {
    await browser.close();
  }
}

async function shippingHttpFixture(customer, product, admin) {
  if (!process.argv.includes('--shipping-http')) return;
  const address=result(await customer.client.from('user_addresses').insert({
    user_id:customer.id,recipient_name:'Fixture A',recipient_phone:'00000000',
    full_address:'Alamat sintetis A',postal_code:'40123',
  }).select('id').single(),'create fixture delivery address');
  const {session}=result(await customer.client.auth.getSession(),'get fixture checkout session');
  async function post(action, body, expected=200) {
    const response=await fetch(storefront+'/api/local-shipping/'+action,{
      method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},
      body:JSON.stringify(body),
    });
    const data=await response.json();
    const code=typeof data.error==='string' && /^[a-z0-9_]+$/.test(data.error) ? data.error : 'unexpected_response';
    assert.equal(response.status,expected,action+' failed '+code);
    return data;
  }
  if (process.argv.includes('--storefront-payment')) {
    await actualSandboxPayment({post,product,customer:customer.client,admin:admin.client,query:fixtureQuery,
      channel:process.env.BALLQISH_SANDBOX_TEST_CHANNEL ?? 'qris',
      scenario:process.env.BALLQISH_SANDBOX_TEST_SCENARIO ?? 'settlement',
      openShop:async browser=>{
        const page=await browser.newPage();
        page.setDefaultTimeout(12000);
        await page.goto(storefront+'/login',{waitUntil:'domcontentloaded'});
        await page.locator('#email').fill(customer.email);
        await page.locator('#password').fill(customer.password);
        await page.locator('#btn-login').click();
        await page.waitForURL(url=>url.pathname!=='/login',{timeout:15000});
        await page.goto(storefront+'/product/'+product,{waitUntil:'domcontentloaded'});
        await page.locator('[data-size="39"]').click();
        await page.locator('#add-to-cart-btn').click();
        await page.waitForFunction(id=>JSON.parse(localStorage.getItem('ballqish_cart') ?? '[]')
          .some(item=>item.id===id && item.size==='39'),product);
        await page.goto(storefront+'/checkout',{waitUntil:'domcontentloaded'});
        await page.locator('#card-full-address').filter({hasText:'Alamat sintetis A'}).waitFor({timeout:8000});
        const automaticRate=page.locator('#local-jnt-services button[aria-pressed="true"]');
        await automaticRate.filter({hasText:'EZ'}).waitFor();
        assert.match(await page.locator('#summary-shipping').innerText(),/^Rp\s/);
        console.log('PASS saved address resolved and J&T quote automatically applied');
        console.log('PASS storefront J&T EZ selected');
        await page.waitForFunction(()=>typeof window.snap?.pay==='function',undefined,{timeout:12000});
        const hold=page.waitForResponse(response=>response.url().endsWith('/local-shipping/hold'),{timeout:15000});
        const payment=page.waitForResponse(response=>response.url().endsWith('/local-shipping/sandbox-payment'),{timeout:15000});
        await page.locator('#btn-pay-now').click();
        const reserved=await hold;
        assert.equal(reserved.status(),200);
        const {orderId}=await reserved.json();
        orders.push(orderId);
        const issued=await payment;
        assert.equal(issued.status(),200);
        const {attemptId}=issued.request().postDataJSON();
        await page.locator('iframe[src*="app.sandbox.midtrans.com"]').first().waitFor({state:'visible'});
        console.log('PASS storefront login, product, size, cart, shipping failure and recovery, quote, and embedded Snap');
        return {page,orderId,attemptId};
      }});
    return null;
  }
  const {destinations}=await post('search',{search:'fixture'});
  await post('destination',{addressId:address.id,destination:destinations[0].id});
  const items=[{product_id:product,size:'39',quantity:1}];
  const {rates,subtotal,weight}=await post('rates',{addressId:address.id,items});
  assert.equal(subtotal,85000);
  assert.equal(weight,900);
  assert.equal(rates[0].cost,15000);
  const hold={addressId:address.id,items,requestId:randomUUID(),service:rates[0].service,quote:rates[0].quote};
  const {orderId}=await post('hold',hold);
  orders.push(orderId);
  assert.equal((await post('hold',hold)).orderId,orderId);
  await post('hold',{...hold,items:[{...items[0],quantity:2}]},422);
  const snapshot=result(await customer.client.from('orders').select('shipping_cost,total_amount')
    .eq('id',orderId).single(),'verify shipping snapshot');
  assert.deepEqual(snapshot,{shipping_cost:15000,total_amount:100000});
  console.log('PASS staging HTTP fixture: auth, address, quote, edited cart rejected, reserve and replay');
  if (process.argv.includes('--midtrans')) {
    await actualSandboxPayment({post,orderId,attemptId:randomUUID(),product,customer:customer.client,admin:admin.client,
      query:fixtureQuery,channel:process.env.BALLQISH_SANDBOX_TEST_CHANNEL ?? 'bca',
      scenario:process.env.BALLQISH_SANDBOX_TEST_SCENARIO ?? 'settlement'});
    return null;
  }
  return orderId;
}

try {
  const admin=await identity('admin',email);
  const a=await identity('customer-a');
  const b=await identity('customer-b');
  fixtureSql(`insert into public.admin_emails(email) values ('${email}')`);
  assert.equal(result(await admin.client.rpc('is_admin'),'admin role'),true);
  assert.equal(result(await a.client.rpc('is_admin'),'customer role'),false);
  assert.ok((await anon.from('products').select('cost_price')).error);
  assert.ok((await a.client.from('order_items').select('unit_cost')).error);
  assert.ok((await a.client.rpc('get_admin_stock',{product:run})).error);
  assert.ok((await anon.rpc('create_reserved_order',{buyer:a.id,request_id:run})).error);
  console.log('PASS staging password Auth: admin and two distinct customers; HPP and stock administration restricted');

  const product=result(await admin.client.rpc('save_admin_product',{
    target:null,fields:{name:'Sepatu fixture '+run,price:85000,cost_price:35000,material:'Contoh',weight_grams:700,
      status:'draft',stock_mode:'per_size',sizes:['39','40']},size_balances:{39:1,40:2},
  }), 'admin create product with size balances');
  products.push(product);
  assert.deepEqual(result(await anon.from('products').select('id').eq('id',product),'public draft product'),[]);
  const publishStart=performance.now();
  result(await admin.client.rpc('save_admin_product',{target:product,fields:{status:'active'}}),'publish product');
  if (process.argv.includes('--ssr')) {
    const detail=await fetch(storefront+'/product/'+product);
    assert.equal(detail.status,200);
    assert.ok((await detail.text()).includes('Sepatu fixture '+run));
    console.log('PASS published product served without rebuild ('+Math.round(performance.now()-publishStart)+' ms)');
    const editedName='Pantofel fixture '+run;
    result(await admin.client.rpc('save_admin_product',{target:product,fields:{name:editedName}}),'edit published product');
    const updated=await fetch(storefront+'/product/'+product);
    assert.equal(updated.status,200);
    assert.ok((await updated.text()).includes(editedName));
    result(await admin.client.rpc('save_admin_product',{target:product,fields:{status:'archived'}}),'archive product');
    const archived=await fetch(storefront+'/product/'+product,{redirect:'manual'});
    assert.equal(archived.headers.get('location'),'/404');
    result(await admin.client.rpc('save_admin_product',{target:product,fields:{status:'active',name:'Sepatu fixture '+run}}),'restore fixture product');
    console.log('PASS catalog detail reflects edits and archive without rebuild');
  }
  assert.deepEqual(result(await anon.rpc('get_catalog_availability',{product}),'public availability'),
    [{size:'39',available:1},{size:'40',available:2}]);
  console.log('PASS product draft, publish and availability at Data API ('+Math.round(performance.now()-publishStart)+' ms)');
  await browserSmoke(admin,a,product);
  const httpOrder=await shippingHttpFixture(a,product,admin);
  if (httpOrder) {
    assert.equal(result(await admin.client.rpc('advance_admin_order',{target:httpOrder,operation:'cancel'}),'cancel HTTP fixture hold'),'canceled');
  }

  const expires=new Date(Date.now()+60*60*1000).toISOString();
  const rate=await shippingFixture();
  const holdArgs={buyer:a.id,request_id:run,fingerprint:'staging-fixture',items:[{product_id:product,size:'40',quantity:1}],
    address:{name:'Fixture',phone:'00000000',address:'Alamat sintetis'},
    shipping:{...rate,subtotal:85000,weight:900,reference:run,expires_at:expires},
    method:'digital',expires_at:expires};
  assert.ok((await a.client.rpc('create_reserved_order',holdArgs)).error,'browser role must not call trusted checkout');
  const order=result(await trusted.rpc('create_reserved_order',holdArgs),'service RPC fixture hold');
  orders.push(order);
  assert.equal(result(await trusted.rpc('create_reserved_order',holdArgs),'replay trusted checkout'),order);
  assert.deepEqual(result(await a.client.from('orders').select('id').eq('id',order),'owner order read'),[{id:order}]);
  assert.deepEqual(result(await b.client.from('orders').select('id').eq('id',order),'cross-user order read'),[]);
  assert.deepEqual(result(await b.client.from('order_items').select('id').eq('order_id',order),'cross-user item read'),[]);
  console.log('PASS trusted checkout, idempotent replay and cross-user order isolation on staging with '+(shippingCalls?'live-read':'synthetic')+' quote');
  const orderRows=result(await admin.client.rpc('list_admin_orders'),'list admin orders');
  assert.ok(orderRows.some(row=>row.id===order && row.order_items.length===1));
  assert.ok((await b.client.rpc('list_admin_orders')).error);
  assert.equal(result(await admin.client.rpc('advance_admin_order',{target:order,operation:'cancel'}),'cancel held fixture'),'canceled');
  console.log('PASS staging admin order detail and cancellation before payment');

  const importArgs={p_request_id:run,p_channel:'shopee',p_file_name:'fixture.csv',p_file_size:256,p_rows:1,p_skipped:0,
    p_orders:[{external_order_id:run,external_order_status:'Selesai',row_hash:'0'.repeat(64),order_date:'2026-01-01T00:00:00Z',
      order_total:85000,payment_total:85000,items:[{external_item_id:'fixture-item',row_hash:'1'.repeat(64),
        product_name:'Sepatu fixture',quantity:1,unit_price:85000,line_total:85000}]}]};
  const before=result(await admin.client.rpc('get_admin_stock',{product}),'inventory before import');
  const batch=result(await admin.client.rpc('import_marketplace_atomic',importArgs),'atomic import fixture');
  assert.equal(batch.orders_inserted,1);
  assert.deepEqual(result(await admin.client.rpc('import_marketplace_atomic',importArgs),'replay import'),batch);
  assert.deepEqual(result(await admin.client.rpc('get_admin_stock',{product}),'inventory after import'),before);
  assert.ok((await a.client.rpc('import_marketplace_atomic',importArgs)).error);
  console.log('PASS Marketplace atomic RPC, replay, customer denial, and website stock unchanged');

  const address=result(await a.client.from('user_addresses').insert({
    user_id:a.id,recipient_name:'Fixture A',recipient_phone:'00000000',full_address:'Alamat sintetis A',
  }).select('id').single(),'create own address');
  assert.deepEqual(result(await b.client.from('user_addresses').select('id').eq('id',address.id),'cross-user read'),[]);
  assert.ok((await b.client.from('user_addresses').insert({
    user_id:a.id,recipient_name:'Fixture',recipient_phone:'00000000',full_address:'Alamat sintetis',
  })).error);
  console.log('PASS cross-user staging address policy');

  const image = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAK4B9ZYAAAAASUVORK5CYII=','base64');
  for (const bucket of ['article-drafts','product-image']) {
    const path='staging-fixtures/'+run+'.png';
    const storage=admin.client.storage.from(bucket);
    result(await storage.upload(path,image,{contentType:'image/png',cacheControl:'0'}),'admin storage upload '+bucket);
    uploads.push({bucket,path});
    const publicUrl=storage.getPublicUrl(path).data.publicUrl;
    const direct=await fetch(publicUrl);
    const expectedPublic=bucket==='product-image';
    assert.equal(direct.ok,expectedPublic, 'direct storage access '+bucket);
    if (!expectedPublic) {
      assert.ok(result(await storage.download(path,{}, {cache:'no-store'}),'admin private download').size > 0);
      assert.ok((await a.client.storage.from(bucket).download(path,{}, {cache:'no-store'})).error);
    }
  }
  console.log('PASS Storage staging: public product media, private draft media, admin access');

  const optionName = 'Outsole fixture '+run;
  const option = result(await admin.client.from('sole_options').insert({
    type:'outsole',name:optionName,is_active:true,
    image_url:admin.client.storage.from('product-image').getPublicUrl('staging-fixtures/'+run+'.png').data.publicUrl,
  }).select('id').single(),'create global sole option');
  soleOptions.push(option.id);
  result(await admin.client.rpc('save_admin_product',{target:product,fields:{outsole_option_ids:[option.id]}}),'assign sole to fixture product');
  assert.deepEqual(result(await anon.from('sole_options').select('id').eq('id',option.id),'public active sole'),[option]);
  result(await admin.client.from('sole_options').update({is_active:false}).eq('id',option.id).select('id').single(),'remove sole globally');
  assert.deepEqual(result(await anon.from('sole_options').select('id').eq('id',option.id),'removed sole is no longer public'),[]);
  const savedOptionIds = result(await admin.client.from('products').select('outsole_option_ids').eq('id',product).single(),'retain existing product association');
  assert.deepEqual(savedOptionIds.outsole_option_ids,[option.id]);
  console.log('PASS real staging global sole creation, attachment and removal without erasing existing links');

  const draftSlug=slug;
  result(await admin.client.from('articles').insert({slug:draftSlug,title:'Catatan uji',content:'Konten sintetis'}),'insert draft');
  assert.deepEqual(result(await anon.from('articles').select('slug').eq('slug',draftSlug),'anon draft read'),[]);
  const publishedStart=performance.now();
  result(await admin.client.from('articles').update({status:'Published',published_at:'2020-01-01T00:00:00Z'})
    .eq('slug',draftSlug).select('slug').single(),'publish fixture');
  assert.deepEqual(result(await anon.from('articles').select('slug').eq('slug',draftSlug),'read published fixture'),[{slug:draftSlug}]);
  result(await admin.client.from('articles').delete().eq('slug',draftSlug),'remove synthetic article');
  console.log('PASS Blog fixture CRUD and visibility through staging Data API ('+
    Math.round(performance.now()-publishedStart)+' ms including fixture deletion)');
  if (process.argv.includes('--blog-media')) {
    const webp=Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA','base64');
    const cover='blog/'+randomUUID()+'.webp';
    const inline='blog/'+randomUUID()+'.webp';
    const storage=admin.client.storage.from('article-drafts');
    for (const path of [cover,inline]) {
      result(await storage.upload(path,webp,{contentType:'image/webp',cacheControl:'0'}),'upload Blog fixture');
      uploads.push({bucket:'article-drafts',path});
    }
    const root=origin+'/functions/v1/article-media/';
    const urls=[root+cover,root+inline];
    const responses=async () => Promise.all(urls.map(url=>fetch(url,{cache:'no-store'})));
    const expectMedia=async expected => {
      for (const response of await responses()) {
        assert.equal(response.status,expected);
        if (response.ok) assert.deepEqual(Buffer.from(await response.arrayBuffer()),webp);
        else await response.body?.cancel();
      }
    };
    result(await admin.client.from('articles').insert({slug:draftSlug,title:'Media sintetis',status:'Draft',
      meta_title:'Judul SEO fixture',meta_description:'Deskripsi SEO fixture',
      cover_image:urls[0],content:'<p><img src="'+urls[1]+'"></p>'}),'save private draft');
    await expectMedia(404);
    assert.ok((await a.client.storage.from('article-drafts').download(cover,{}, {cache:'no-store'})).error);
    const mediaPublish=performance.now();
    result(await admin.client.from('articles').update({status:'Published'}).eq('slug',draftSlug).select('slug').single(),'publish media fixture');
    if (process.argv.includes('--ssr')) {
      const publicArticle=await fetch(storefront+'/blog/'+draftSlug);
      assert.equal(publicArticle.status,200);
      const html=await publicArticle.text();
      assert.ok(html.includes('Media sintetis') && html.includes('Judul SEO fixture') && html.includes('Deskripsi SEO fixture'));
      console.log('PASS published Blog served without rebuild ('+Math.round(performance.now()-mediaPublish)+' ms)');
    }
    await expectMedia(200);
    result(await admin.client.from('articles').update({status:'Draft'}).eq('slug',draftSlug).select('slug').single(),'unpublish media fixture');
    await expectMedia(404);
    if (process.argv.includes('--ssr')) {
      const unpublished=await fetch(storefront+'/blog/'+draftSlug,{redirect:'manual'});
      assert.ok(unpublished.status===404 || unpublished.status===302);
    }
    console.log('PASS staging Blog cover and inline assets: private draft, public on publish, private again on unpublish');
  }

  fixtureSql(`delete from public.admin_emails where email='${email}'`);
  assert.equal(result(await admin.client.rpc('is_admin'),'revoked role'),false);
  const {session}=result(await admin.client.auth.getSession(),'revoked session');
  const revocationResponse=await fetch(origin+'/storage/v1/object/authenticated/article-drafts/'+uploads[0].path+'?verification='+run,{
    cache:'no-store',headers:{apikey:publicKey,Authorization:'Bearer '+session.access_token,'Cache-Control':'no-cache'},
  });
  assert.ok(!revocationResponse.ok, 'revoked media request returned HTTP '+revocationResponse.status);
  console.log('PASS revocation on an already signed-in session');
} finally {
  if (process.argv.includes('--rate-read')) console.log('RajaOngkir requests including retries:',shippingCalls);
  try {
    fixtureSql(`delete from public.marketplace_import_batches where id='${run}' and file_name='fixture.csv'`);
    for (const order of orders) {
      fixtureSql(`with removed_attempts as (delete from public.payment_attempts where order_id='${order}'),
        removed_items as (delete from public.order_items where order_id='${order}') delete from public.orders where id='${order}'`);
    }
    for (const product of products) {
      if (accounts.length) fixtureSql(`delete from public.cart_items where product_id='${product}' and user_id in (${accounts.map(id=>`'${id}'`).join(',')})`);
      fixtureSql(`delete from public.products where id='${product}'`);
    }
    for (const option of soleOptions) fixtureSql(`delete from public.sole_options where id='${option}' and name='Outsole fixture ${run}'`);
    fixtureSql(`with removed_article as (delete from public.articles where slug='${slug}') delete from public.admin_emails where email='${email}'`);
  } finally {
    for (const {bucket,path} of uploads) result(await trusted.storage.from(bucket).remove([path]),'remove synthetic image');
    for (const id of accounts) result(await trusted.auth.admin.deleteUser(id),'remove synthetic account');
  }
}
