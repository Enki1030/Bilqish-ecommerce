import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';

const modulePath = process.env.BALLQISH_PGLITE_MODULE;
if (!modulePath) throw Error('Set BALLQISH_PGLITE_MODULE to @electric-sql/pglite/dist/index.js');
const { PGlite } = await import(pathToFileURL(modulePath).href);
const db = new PGlite();
const query = async (sql, params = []) => (await db.query(sql,params)).rows;
const buyer = randomUUID(), other = randomUUID(), admin = randomUUID();
const a = randomUUID(), b = randomUUID();
const expires = new Date(Date.now() + 600_000).toISOString();
const address = { name: 'Fixture Buyer', phone: '0123', address: 'Synthetic address' };
const shipping = { cost: 15000, subtotal: 60000, weight: 800, origin: '001', destination: '002',
  service: 'EZ', reference: 'test-quote', expires_at: expires };

const prices = {};

async function role(name, user) {
  await db.exec('reset role');
  await query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({sub:user})]);
  await db.exec('set role ' + name);
}

async function checkout(user, key, fingerprint, product, size, qty = 1, method = 'digital') {
  return (await query('select public.create_reserved_order($1,$2,$3,$4,$5,$6,$7,$8) as id',
    [user,key,fingerprint,JSON.stringify([{product_id:product,size,quantity:qty}]),
      JSON.stringify(address),JSON.stringify({...shipping,subtotal:(prices[product] ?? 60000)*qty,weight:800*qty}),method,expires]))[0].id;
}

try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
    create table auth.mfa_factors(id uuid primary key default gen_random_uuid(),user_id uuid,status text);
    create table storage.buckets(id text primary key,name text,public boolean);
    create table storage.objects(id uuid primary key,bucket_id text,name text);
    alter table storage.objects enable row level security;
    create function auth.jwt() returns jsonb language sql stable as
      $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb)$$;
    create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
    grant usage on schema auth,storage to anon,authenticated,service_role;
  `);
  const migrations = new URL('../migrations/', import.meta.url);
  const singleOrderEmail = '20261228000500_one_email_per_paid_order.sql';
  for (const name of (await readdir(migrations)).filter(x=>x.endsWith('.sql') && x!==singleOrderEmail).sort()) {
    try { await db.exec(await readFile(new URL(name,migrations),'utf8')); }
    catch(error) { throw Error(name + ': ' + error.message); }
  }
  assert.equal((await query("select count(*)::int as n from pg_tables where schemaname='public'"))[0].n,17);
  console.log('PASS fresh schema contains 17 application tables');

  await query("insert into auth.users values ($1,'buyer@example.test',now()),($2,'other@example.test',now()),($3,'admin@example.test',now())",[buyer,other,admin]);
  await db.exec("insert into public.admin_emails(email) values ('admin@example.test')");
  await query(`insert into public.products(id,name,price,cost_price,weight_grams,status,stock_mode,stock,sizes)
    values ($1,'Aggregate test',60000,10000,700,'active','aggregate',1,array['39','40']),
           ($2,'Size test',60000,10000,700,'active','per_size',null,null)`,[a,b]);
  await query("insert into public.product_size_stocks(product_id,size,stock) values($1,'39',0),($1,'40',2)",[b]);
  await db.exec("insert into public.articles(slug,title,content,status,published_at) values ('draft','Draft','Body','Draft',null),('public','Public','Body','Published',now())");
  await role('anon');
  assert.deepEqual(await query('select slug from public.articles'),[{slug:'public'}]);
  await assert.rejects(query('select cost_price from public.products'), /permission denied/);
  await role('authenticated',buyer);
  await assert.rejects(query("select public.adjust_product_stock($1,null,1,0)",[a]), /Admin required/);
  await assert.rejects(query('select public.list_admin_products()'), /Admin required/);
  await assert.rejects(query('select * from public.get_admin_stock($1)',[a]), /Admin required/);
  await role('service_role',buyer);
  const key=randomUUID();
  const order=await checkout(buyer,key,'a/39',a,'39');
  assert.equal(await checkout(buyer,key,'a/39',a,'39'),order);
  await assert.rejects(checkout(buyer,key,'a/40',a,'40'),/Checkout key already used/);
  await assert.rejects(checkout(other,randomUUID(),'a/40',a,'40'),/Insufficient stock/);
  await assert.rejects(checkout(other,randomUUID(),'b/39',b,'39'),/Insufficient stock/);
  await checkout(other,randomUUID(),'b/40',b,'40');
  await role('anon');
  assert.deepEqual(await query('select size,available::int from public.get_catalog_availability($1)',[b]),[{size:'39',available:0},{size:'40',available:1}]);
  await role('authenticated',buyer);
  assert.deepEqual(await query('select id from public.orders'),[{id:order}]);
  await assert.rejects(query('select unit_cost from public.order_items'),/permission denied/);
  await role('authenticated',admin);
  assert.deepEqual(await query('select size,physical::int,held::int,available::int from public.get_admin_stock($1)',[b]),[
    {size:'39',physical:0,held:0,available:0},
    {size:'40',physical:2,held:1,available:1},
  ]);
  assert.deepEqual(await query(
    "select p->'sizes' as sizes,p->>'stock' as stock from public.list_admin_products() p where p->>'id'=$1",
    [b]), [{sizes:['39','40'],stock:'2'}]);
  await assert.rejects(query("select public.adjust_product_stock($1,null,-1,0)",[a]),/Invalid stock balance/);
  await assert.rejects(query("select public.change_product_stock_mode($1,0,'per_size',$2)",[a,'{"39":1,"40":0}']),/Existing allocations/);
  await role('anon');
  assert.deepEqual(await query('select size,available::int from public.get_catalog_availability($1)',[a]),[{size:'39',available:0},{size:'40',available:0}]);
  console.log('PASS sequential holds, per-size availability, replay and mismatched key, role isolation and HPP');
  await role('service_role',buyer);
  const external=(await query("select (public.start_payment_attempt($1,$2,$3,'fixture')).external_order_id as id",[order,randomUUID(),buyer]))[0].id;
  const settle=() => query("select public.apply_sandbox_payment($1,'fixture-transaction','settlement',75000) as state",[external]);
  await assert.rejects(query("select public.apply_sandbox_payment($1,'fixture-transaction','settlement',70000)",[external]),/Payment does not match/);
  assert.deepEqual(await settle(),[{state:'settled'}]);
  assert.deepEqual(await settle(),[{state:'settled'}]);
  assert.deepEqual(await query("select public.apply_sandbox_payment($1,'fixture-transaction','expire',75000) as state",[external]),[{state:'settled'}]);
  await db.exec('reset role');
  assert.equal((await query('select stock from public.products where id=$1',[a]))[0].stock,0);
  assert.equal((await query('select count(*)::int as n from public.payment_attempts where applied_at is not null'))[0].n,1);
  const held=(await query('select id from public.orders where user_id=$1',[other]))[0].id;
  await role('service_role',other);
  const second=(await query("select (public.start_payment_attempt($1,$2,$3,'fixture')).external_order_id as id",[held,randomUUID(),other]))[0].id;
  assert.deepEqual(await query("select public.apply_sandbox_payment($1,'fixture-late','expire',75000) as state",[second]),[{state:'expired'}]);
  assert.deepEqual(await query("select public.apply_sandbox_payment($1,'fixture-late','expire',75000) as state",[second]),[{state:'expired'}]);
  assert.deepEqual(await query("select public.apply_sandbox_payment($1,'fixture-late','settlement',75000) as state",[second]),[{state:'review'}]);
  await db.exec('reset role');
  assert.equal((await query("select stock from public.product_size_stocks where product_id=$1 and size='40'",[b]))[0].stock,2);
  assert.equal((await query('select allocation_state from public.orders where id=$1',[held]))[0].allocation_state,'released');
  console.log('PASS payment amount validation, duplicate settlement, expiry replay, out-of-order and late payment');

  await role('service_role',buyer);
  const cod=await checkout(buyer,randomUUID(),'b/40/cod',b,'40',1,'cod');
  const transition=(action,tracking=null) => query('select public.change_cod_order($1,$2,$3) as state',[cod,action,tracking]);
  await role('authenticated',buyer);
  await assert.rejects(transition('approve'),/Admin required/);
  await role('authenticated',admin);
  const physical=async () => (await query("select physical::int from public.get_admin_stock($1) where size='40'",[b]))[0].physical;
  assert.equal(await physical(),2);
  assert.deepEqual(await transition('approve'),[{state:'ready'}]);
  assert.equal(await physical(),2);
  assert.deepEqual(await transition('dispatch','FIXTURE-TRACKING'),[{state:'shipped'}]);
  assert.equal(await physical(),1);
  assert.deepEqual(await transition('failed_delivery'),[{state:'return_pending'}]);
  assert.equal(await physical(),1);
  assert.deepEqual(await transition('return_sellable'),[{state:'returned'}]);
  await assert.rejects(transition('return_sellable'),/Invalid COD transition/);
  assert.equal(await physical(),2);
  console.log('PASS local COD fixture: dispatch decrements, failure does not replenish, inspected return replenishes once');

  const save = (id, fields, balances = null) => query('select public.save_admin_product($1,$2,$3) as id',
    [id, JSON.stringify(fields), balances && JSON.stringify(balances)]);
  const fields = {name:'Staging shoe',price:85000,cost_price:35000,material:'Fixture',weight_grams:650,
    sizes:['39','40'],stock_mode:'per_size',status:'active'};
  const fixture=(await save(null,fields,{'39':2,'40':3}))[0].id;
  assert.deepEqual(await query('select size,physical::int from public.get_admin_stock($1)', [fixture]),
    [{size:'39',physical:2},{size:'40',physical:3}]);
  const saveMarketplace = (id, changedFields, balances, url) => query(
    'select public.save_admin_product_with_marketplace($1,$2,$3,$4) as id',
    [id, JSON.stringify(changedFields), balances && JSON.stringify(balances), url]);
  const link = 'https://shopee.co.id/product/123/456';
  const linked = (await saveMarketplace(null, fields, {'39':2,'40':3}, link))[0].id;
  await save(linked, {name:'Renamed linked shoe'});
  await assert.rejects(saveMarketplace(linked, {name:'Invalid change'}, null, 'javascript:alert(1)'), /check constraint/);
  await role('anon');
  assert.deepEqual(await query('select name,marketplace_url from public.products where id=$1',[linked]),
    [{name:'Renamed linked shoe',marketplace_url:link}]);
  await assert.rejects(saveMarketplace(linked, {}, null, null), /permission denied/);
  await role('authenticated',buyer);
  await assert.rejects(saveMarketplace(linked, {}, null, null), /Admin required/);
  await role('authenticated',admin);
  await saveMarketplace(linked, {}, null, null);
  assert.deepEqual(await query('select marketplace_url from public.products where id=$1',[linked]),[{marketplace_url:null}]);
  console.log('PASS marketplace URL create, public read, edit, clear and rollback with existing stock RPC');
  await assert.rejects(save(fixture,{stock:200}),/Use the stock adjustment controls/);
  await save(fixture,{name:'Updated staging shoe',status:'archived'});
  await role('anon');
  assert.deepEqual(await query('select id from public.products where id=$1',[fixture]),[]);
  await role('authenticated',buyer);
  await assert.rejects(save(null,fields,{'39':2,'40':3}),/Admin required/);
  console.log('PASS catalog RPC create, size balances, edit/archive, customer denial');

  const advance=(operation,tracking=null,days=null) => query('select public.advance_admin_order($1,$2,$3,$4) as state',
    [order,operation,tracking,days]);
  await assert.rejects(advance('process'),/Admin required/);
  await role('authenticated',admin);
  await assert.rejects(advance('dispatch','FIXTURE-TOO-EARLY'),/Invalid fulfillment transition/);
  assert.deepEqual(await advance('process'),[{state:'processing'}]);
  await assert.rejects(advance('dispatch'),/Invalid fulfillment transition/);
  assert.deepEqual(await advance('dispatch','FIXTURE-DIGITAL'),[{state:'shipped'}]);
  assert.deepEqual(await advance('report_issue'),[{state:'delivery_issue'}]);
  await assert.rejects(advance('complete',null,7),/Invalid fulfillment transition/);
  assert.deepEqual(await advance('resume_delivery'),[{state:'shipped'}]);
  await assert.rejects(advance('complete',null,91),/Invalid fulfillment transition/);
  assert.deepEqual(await advance('complete',null,7),[{state:'completed'}]);
  assert.equal((await query("select p->>'tracking_number' as resi from public.list_admin_orders() p where p->>'id'=$1",[order]))[0].resi,'FIXTURE-DIGITAL');
  await db.exec('reset role');
  assert.equal((await query("select (return_window_ends_at - completed_at = interval '7 days') as valid from public.orders where id=$1",[order]))[0].valid,true);
  console.log('PASS paid fulfillment, required resi, and explicit test return window');

  await query("update public.orders set created_at='2022-09-30 12:00+07', completed_at='2022-10-01 00:00+07' where id=$1",[order]);
  await query("update public.products set model='EXACT', cost_price=20000 where id=$1",[a]);
  const batch = randomUUID(), marketOrder = randomUUID();
  await query(`insert into public.marketplace_import_batches(id,channel,file_name,file_size_bytes,row_count,imported_by,status,completed_at)
    values($1,'shopee','fixture.csv',1,2,$2,'completed','2026-12-19 12:00+07')`,[batch,admin]);
  await query(`insert into public.marketplace_orders(id,batch_id,channel,external_order_id,external_order_status,order_date,order_total,row_hash,imported_by)
    values($1,$2,'shopee','fixture-erp','Selesai','2022-10-10 12:00+07',125000,repeat('1',64),$3)`,[marketOrder,batch,admin]);
  await query(`insert into public.marketplace_order_items(marketplace_order_id,product_name,sku,quantity,unit_price,line_total,row_hash)
    values($1,'Matched','exact',1,75000,75000,repeat('2',64)),($1,'Unknown','absent',1,50000,50000,repeat('3',64))`,[marketOrder]);
  const report=async (from,to)=>(await query(
    "select public.analytics_sales_report(array['website','shopee'],$1,$2,'month') as result",[from,to]))[0].result;
  await role('authenticated',buyer);
  await assert.rejects(report('2022-10-01','2022-10-31'), /Akses admin/);
  await role('authenticated',admin);
  const combined=await report('2022-10-01','2022-10-31');
  assert.equal((await report('2022-09-01','2022-09-30')).totals.sales,0);
  assert.equal(combined.totals.sales,185000);
  assert.deepEqual(combined.costs,{total_lines:3,covered_lines:2,estimated_lines:1,gross_profit:105000});
  assert.equal((await query('select is_simulation from public.orders where id=$1',[order]))[0].is_simulation,true);
  console.log('PASS sales report recognizes completion in WIB and combines marketplace sales with partial cost coverage');
  const dashboardReport=async (from,to)=>(await query(
    "select public.dashboard_sales_report(array['website','shopee'],$1,$2,'month') as result",[from,to]))[0].result;
  assert.equal((await dashboardReport('2022-10-01','2022-10-31')).totals.sales,60000);
  assert.equal((await dashboardReport('2026-12-19','2026-12-19')).totals.sales,125000);
  const allSales=await dashboardReport('2022-10-01','2026-12-31');
  assert.equal(allSales.totals.sales,185000);
  assert.equal(allSales.trend.find(row=>row.bucket==='2026-12-01').sales,125000);
  assert.deepEqual(await query("select first_day::text,last_day::text from public.dashboard_sales_coverage() where channel='shopee'"),
    [{first_day:'2026-12-19',last_day:'2026-12-19'}]);
  await role('authenticated',buyer);
  await assert.rejects(dashboardReport('2022-10-01','2026-12-31'),/Akses admin/);
  console.log('PASS dashboard import-date basis, all-time bounds, and admin access; existing marketplace report retains transaction date');

  await role('service_role',buyer);
  const noReturnPolicyOrder=await checkout(buyer,randomUUID(),'b/40/no-return-policy',b,'40');
  const noReturnPolicyPayment=(await query(
    "select (public.start_payment_attempt($1,$2,$3,'fixture')).external_order_id as id",
    [noReturnPolicyOrder,randomUUID(),buyer]))[0].id;
  await query("select public.apply_sandbox_payment($1,'fixture-no-return-policy','settlement',75000)",[noReturnPolicyPayment]);
  await role('authenticated',admin);
  await query("select public.advance_admin_order($1,'process')",[noReturnPolicyOrder]);
  await query("select public.advance_admin_order($1,'dispatch','FIXTURE-JNT')",[noReturnPolicyOrder]);
  assert.deepEqual(await query("select public.advance_admin_order($1,'complete') as state",[noReturnPolicyOrder]),[{state:'completed'}]);
  console.log('PASS paid and shipped order can be completed without a configured return window');

  await role('service_role',buyer);
  const snapOrder=await checkout(buyer,randomUUID(),'b/40/snap',b,'40');
  const attempt=randomUUID();
  const claim=() => query('select public.claim_sandbox_snap($1,$2,$3) as result',[snapOrder,buyer,attempt]);
  const firstClaim=(await claim())[0].result;
  assert.equal(firstClaim.status,'claimed');
  assert.equal(firstClaim.amount,75000);
  assert.deepEqual(await claim(),[{result:{status:'processing'}}]);
  assert.deepEqual(await query('select public.finish_sandbox_snap($1,$2) as saved',[firstClaim.externalId,'fixture-token']),[{saved:true}]);
  assert.deepEqual(await claim(),[{result:{status:'ready',token:'fixture-token'}}]);
  assert.deepEqual(await query('select public.finish_sandbox_snap($1,$2) as saved',[firstClaim.externalId,'wrong-token']),[{saved:false}]);
  assert.deepEqual(await query('select * from public.claim_sandbox_reconciliation(5)'),[{external_id:firstClaim.externalId}]);
  assert.deepEqual(await query('select * from public.claim_sandbox_reconciliation(5)'),[]);
  await role('authenticated',buyer);
  await assert.rejects(claim(),/permission denied/);
  console.log('PASS Snap single claim, persisted replay and buyer RPC denial');

  const path='blog/'+randomUUID()+'.webp';
  const media='https://cwwcatlrwhbrkufeascd.supabase.co/functions/v1/article-media/'+path;
  const isPublished=async () => (await query('select public.is_published_article_media($1) as allowed',[path]))[0].allowed;
  await role('authenticated',admin);
  await query("insert into public.articles(slug,title,content,status) values ('media-test','Fixture',$1,'Draft')",
    ['<img src="'+media+'">']);
  await role('anon');
  assert.equal(await isPublished(),false);
  await role('authenticated',admin);
  await query("update public.articles set status='Published' where slug='media-test'");
  await role('anon');
  assert.equal(await isPublished(),true);
  await role('authenticated',admin);
  await query("update public.articles set status='Draft' where slug='media-test'");
  await role('anon');
  assert.equal(await isPublished(),false);
  console.log('PASS article media follows publication state');

  await db.exec('reset role');
  const c=randomUUID();
  await query(`insert into public.products(id,name,price,weight_grams,status,stock_mode,stock,sizes)
    values ($1,'Abandoned test',60000,700,'active','aggregate',2,array['39'])`,[c]);
  await role('service_role',buyer);
  const abandoned=await checkout(buyer,randomUUID(),'c/39',c,'39');
  await db.exec('reset role');
  await query("update public.orders set hold_expires_at=now()-interval '1 minute' where id=$1",[abandoned]);
  await role('authenticated',buyer);
  await assert.rejects(query('select public.release_expired_orders()'),/permission denied/);
  await role('service_role',buyer);
  assert.deepEqual(await query('select public.release_expired_orders() as released'),[{released:1}]);
  const simulated=await checkout(buyer,randomUUID(),'c/39/simulated',c,'39');
  const simulatedPayment=(await query("select (public.start_payment_attempt($1,$2,$3,'snap')).external_order_id as id",[simulated,randomUUID(),buyer]))[0].id;
  await query("select public.apply_sandbox_payment($1,'fixture-simulated','settlement',75000)",[simulatedPayment]);
  await db.exec('reset role');
  await query("update public.orders set stock_committed_at=now()-interval '25 hours' where id=$1",[simulated]);
  await role('service_role',buyer);
  assert.deepEqual(await query('select public.release_expired_orders() as released'),[{released:0}]);
  await db.exec('reset role');
  assert.equal((await query('select stock from public.products where id=$1',[c]))[0].stock,1);
  assert.deepEqual(await query('select allocation_state,is_simulation from public.orders where id=$1',[simulated]),[{allocation_state:'committed',is_simulation:true}]);
  console.log('PASS scheduled maintenance releases expired reservations and preserves paid Sandbox stock');

  await role('authenticated',admin);
  await query("select public.save_admin_product($1,$2)",[c,JSON.stringify({price:70000,description:'Teks panjang'})]);
  prices[c]=70000;
  const entry=(await query("select actor_email,action,label,changes from public.admin_audit_log where entity='products' and entity_id=$1 order by id desc limit 1",[c]))[0];
  assert.deepEqual(entry,{actor_email:'admin@example.test',action:'update',label:'Abandoned test',
    changes:{price:{dari:60000,menjadi:70000},description:'diubah'}});
  await assert.rejects(query('delete from public.admin_audit_log'),/permission denied/);
  await role('authenticated',other);
  assert.deepEqual(await query('select * from public.admin_audit_log'),[]);
  await db.exec('reset role');
  assert.equal((await query("select count(*)::int as n from public.admin_audit_log where changes::text like '%Synthetic address%'"))[0].n,0);
  console.log('PASS audit log records admin changes, hides customer data, and is read-only for admins');

  await query("insert into auth.mfa_factors(user_id,status) values($1,'verified')",[admin]);
  await role('authenticated',admin);
  assert.deepEqual(await query('select public.is_admin() as ok'),[{ok:false}]);
  await query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:admin,aal:'aal2'})]);
  assert.deepEqual(await query('select public.is_admin() as ok'),[{ok:true}]);
  console.log('PASS an admin with a verified factor needs a second-step session');

  await role('authenticated',other);
  const insertAddressFixture=text=>query("insert into public.user_addresses(user_id,recipient_name,recipient_phone,full_address) values($1,'A','08123456789',$2)",[other,text]);
  await assert.rejects(insertAddressFixture('A'.repeat(1001)),/user_addresses_text_limits/);
  for (let i=0;i<20;i++) await insertAddressFixture('Alamat '+i);
  await assert.rejects(insertAddressFixture('Alamat 21'),/Batas jumlah data/);
  const fill=n=>query(`insert into public.cart_items(user_id,product_id,variant_key,mode,size,quantity)
    select $1,$2,g::text,'retail','39',1 from generate_series(1,$3::int) g
    on conflict (user_id,variant_key) do update set quantity=2`,[other,c,n]);
  await assert.rejects(fill(101),/Batas jumlah data/);
  await fill(100);
  await fill(100);
  assert.equal((await query('select count(*)::int as n from public.cart_items where quantity=2'))[0].n,100);
  console.log('PASS customer text and row limits, with cart upserts still allowed at the limit');

  await role('authenticated',admin);
  await assert.rejects(query('select public.delete_my_account()'),/Akun admin/);
  await db.exec('reset role');
  const closing=randomUUID();
  await query("insert into auth.users values($1,'closing@example.test',now())",[closing]);
  await role('service_role',closing);
  const last=await checkout(closing,randomUUID(),'c/39/closing',c,'39',1);
  await role('authenticated',closing);
  await assert.rejects(query('select public.delete_my_account()'),/Pesanan masih berjalan/);
  await role('authenticated',admin);
  await query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:admin,aal:'aal2'})]);
  await query("select public.advance_admin_order($1,'cancel')",[last]);
  await role('authenticated',closing);
  await query('select public.delete_my_account()');
  await db.exec('reset role');
  assert.deepEqual(await query('select id from auth.users where id=$1',[closing]),[]);
  assert.deepEqual(await query('select user_id,customer_name,customer_phone,customer_address,customer_email,total_amount::int from public.orders where id=$1',[last]),
    [{user_id:null,customer_name:'Akun dihapus',customer_phone:'-',customer_address:'-',customer_email:null,total_amount:85000}]);
  console.log('PASS account deletion waits for active orders and keeps anonymous bookkeeping');

  const removeProduct = () => query('select public.delete_admin_product($1) as removed',[c]);
  await role('authenticated',buyer);
  await assert.rejects(removeProduct(),/Admin required/);
  await role('authenticated',admin);
  await assert.rejects(removeProduct(),/Admin required/);
  await db.exec('reset role');
  await query("update public.orders set fulfillment_status='completed',completed_at=now(),return_window_ends_at=now()+interval '1 day' where id=$1",[simulated]);
  await query("update public.orders set fulfillment_status='canceled' where id=$1",[abandoned]);
  await role('authenticated',admin);
  await query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:admin,aal:'aal2'})]);
  await assert.rejects(removeProduct(),/open order/);
  await db.exec('reset role');
  await query("update public.orders set return_window_ends_at=now()-interval '1 day' where id=$1",[simulated]);
  await query("update public.orders set payment_status='unpaid' where id=$1",[abandoned]);
  await role('authenticated',admin);
  await query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:admin,aal:'aal2'})]);
  assert.deepEqual(await removeProduct(),[{removed:true}]);
  assert.deepEqual(await removeProduct(),[{removed:false}]);
  assert.deepEqual(await query('select action from public.admin_audit_log where entity_id=$1 and action=$2',[c,'delete']),[{action:'delete'}]);
  await db.exec('reset role');
  assert.deepEqual(await query('select product_id,product_name,price::int from public.order_items where order_id=$1',[simulated]),
    [{product_id:null,product_name:'Abandoned test',price:60000}]);
  assert.deepEqual(await query('select count(*)::int as count from public.cart_items where product_id=$1',[c]),[{count:0}]);
  console.log('PASS permanent product deletion requires admin MFA, protects open orders, and preserves completed order snapshots');
  await db.exec('reset role');
  const asAdmin=async()=>{ await role('authenticated',admin); await query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:admin,aal:'aal2'})]); };
  const h=randomUUID();
  await query(`insert into public.products(id,name,price,weight_grams,status,stock_mode,stock,sizes)
    values ($1,'Hold test',60000,700,'active','aggregate',20,array['39'])`,[h]);
  const available=async()=>{ await role('anon'); return (await query('select available::int from public.get_catalog_availability($1)',[h]))[0].available; };
  const release=async()=>{ await role('service_role',buyer); return (await query('select public.release_expired_orders() as released'))[0].released; };
  const age=async(id,minutes)=>{ await db.exec('reset role'); await query("update public.orders set hold_expires_at=now()-make_interval(mins=>$2) where id=$1",[id,minutes]); };
  const openSnap=async(quantity,key)=>{
    await role('service_role',buyer);
    const id=await checkout(buyer,randomUUID(),key,h,'39',quantity);
    const result=(await query('select public.claim_sandbox_snap($1,$2,$3) as r',[id,buyer,randomUUID()]))[0].r;
    await query('select public.finish_sandbox_snap($1,$2)',[result.externalId,'fixture-token']);
    return {id,external:result.externalId};
  };

  const walkedAway=await openSnap(20,'h/away');
  assert.equal(await available(),0);
  await age(walkedAway.id,5);
  assert.equal(await available(),0);
  assert.equal(await release(),0);
  await asAdmin();
  await assert.rejects(query("select public.advance_admin_order($1,'cancel')",[walkedAway.id]),/Invalid fulfillment transition/);
  await age(walkedAway.id,16);
  assert.equal(await available(),20);
  assert.equal(await release(),1);
  assert.equal(await available(),20);
  await db.exec('reset role');
  assert.deepEqual(await query('select fulfillment_status,allocation_state,cancel_reason from public.orders where id=$1',[walkedAway.id]),
    [{fulfillment_status:'canceled',allocation_state:'released',cancel_reason:'payment_not_completed'}]);
  await role('service_role',buyer);
  const lateTotal=60000*20+15000;
  assert.deepEqual(await query("select public.apply_sandbox_payment($1,'late-h','settlement',$2) as state",[walkedAway.external,lateTotal]),[{state:'review'}]);
  await db.exec('reset role');
  assert.equal((await query('select stock from public.products where id=$1',[h]))[0].stock,20);

  const lostWebhook=await openSnap(3,'h/lost');
  await query("select public.apply_sandbox_payment($1,'pending-h','pending',195000)",[lostWebhook.external]);
  await age(lostWebhook.id,30);
  assert.equal(await available(),17);
  assert.equal(await release(),0);
  await age(lostWebhook.id,61);
  assert.equal(await available(),20);
  await asAdmin();
  assert.deepEqual(await query("select public.advance_admin_order($1,'cancel') as state",[lostWebhook.id]),[{state:'canceled'}]);
  assert.equal(await release(),0);

  const paid=await openSnap(2,'h/paid');
  await query("select public.apply_sandbox_payment($1,'paid-h','settlement',135000)",[paid.external]);
  await age(paid.id,500);
  assert.equal(await release(),0);
  assert.equal(await available(),18);
  console.log('PASS abandoned payments free stock at 15 or 60 minutes, late payments go to review, paid orders keep stock');

  await role('authenticated',buyer);
  for (const call of ['refresh_admin_notifications()','mark_admin_notifications_read()',"save_admin_notification_settings(array['a@b.co'],true,'{}')",'request_test_notification()'])
    await assert.rejects(query('select public.'+call),/Admin required/);
  await assert.rejects(query('select public.claim_admin_notification_email()'),/permission denied/);
  assert.deepEqual(await query('select * from public.admin_notifications'),[]);
  assert.deepEqual(await query('select * from public.admin_notification_settings'),[]);
  await db.exec('reset role');
  await query("update public.orders set fulfillment_status='completed',completed_at=now() where fulfillment_status in ('ready','processing') and id<>$1",[paid.id]);
  await query("update public.orders set fulfillment_status='canceled',payment_status='unpaid' where payment_status='review' and id<>$1",[walkedAway.id]);
  await query("delete from public.admin_notifications where kind='new_order' and order_id<>$1",[paid.id]);
  await query("update public.products set stock=100 where stock_mode='aggregate'");
  await query('update public.product_size_stocks set stock=100');
  const active=()=>query('select kind,title,body,link,email_status from public.admin_notifications where resolved_at is null order by id');
  const refresh=async()=>{ await asAdmin(); await query('select public.refresh_admin_notifications()'); return active(); };
  const paidCode='#'+paid.id.slice(0,8).toUpperCase(), lateCode='#'+walkedAway.id.slice(0,8).toUpperCase();
  const first=await refresh();
  assert.deepEqual(first.map(row=>row.title).sort(),['[Simulasi] Pesanan baru '+paidCode,'[Simulasi] Pesanan '+lateCode+' perlu diperiksa'].sort());
  assert.equal(first.find(row=>row.kind==='new_order').body,'2 pasang, total Rp 135.000. Sudah dibayar dan siap diproses.');
  assert.ok(!JSON.stringify(first).includes('Fixture Buyer') && !JSON.stringify(first).includes('Synthetic address'));
  assert.equal((await refresh()).length,2);
  await db.exec('reset role');
  await query("update public.orders set paid_at=now()-interval '25 hours' where id=$1",[paid.id]);
  await query('update public.products set stock=4 where id=$1',[h]);
  assert.deepEqual((await refresh()).map(row=>row.kind).sort(),['late_order','low_stock','new_order','order_issue']);
  await db.exec('reset role');
  await query('update public.products set stock=0 where id=$1',[h]);
  assert.deepEqual((await refresh()).filter(row=>row.kind==='low_stock').map(row=>row.title),['Stok habis: Hold test']);
  await query('select public.mark_admin_notifications_read()');
  assert.equal((await query('select count(*)::int as n from public.admin_notifications where read_at is null and resolved_at is null'))[0].n,0);
  console.log('PASS notifications follow orders and stock without duplicates or customer data');

  const settings=(recipients,enabled=true,kinds=['new_order','late_order','order_issue','low_stock'])=>
    query('select public.save_admin_notification_settings($1,$2,$3)',[recipients,enabled,kinds]);
  for (const bad of ['bukan-email','a@b','a b@c.co','a@b.co,c@d.co','a@b.co\nBcc: x@y.co']) await assert.rejects(settings([bad]),/tidak valid/);
  await assert.rejects(settings([]),/Isi alamat email/);
  await assert.rejects(settings(['a','b','c','d','e','f'].map(x=>x+'@b.co')),/Maksimal 5/);
  const worker=async(sql,params)=>{ await role('service_role',null); return query(sql,params); };
  const claimEmail=async()=>(await worker('select public.claim_admin_notification_email() as r'))[0].r;
  assert.equal(await claimEmail(),null);
  await asAdmin();
  await settings([' Admin@Example.test ','admin@example.test']);
  assert.deepEqual((await query('select recipients,enabled from public.admin_notification_settings'))[0],{recipients:['admin@example.test'],enabled:true});
  assert.equal((await worker('select public.admin_notification_email_due() as due'))[0].due,true);
  const one=await claimEmail();
  assert.deepEqual(one.recipients,['admin@example.test']);
  assert.equal(one.items.length,4);
  assert.equal(await claimEmail(),null);
  await db.exec('reset role');
  await query("update public.admin_notifications set email_due_at=now()-interval '1 minute' where email_status='sending'");
  assert.equal((await claimEmail()).batch,one.batch);
  await worker("select public.finish_admin_notification_email($1,'Kuota tercapai',true)",[one.batch]);
  assert.equal(await claimEmail(),null);
  await db.exec('reset role');
  assert.equal((await query('select last_error from public.admin_notification_settings'))[0].last_error,'Kuota tercapai');
  await query("update public.admin_notifications set email_due_at=now() where email_status='pending'");
  const retried=await claimEmail();
  assert.notEqual(retried.batch,one.batch);
  await worker('select public.finish_admin_notification_email($1)',[retried.batch]);
  await db.exec('reset role');
  assert.deepEqual(await query("select email_status,count(*)::int as n from public.admin_notifications where resolved_at is null group by 1"),[{email_status:'sent',n:4}]);
  await query('update public.products set stock=50 where id=$1',[h]);
  assert.equal((await refresh()).filter(row=>row.kind==='low_stock').length,0);
  await db.exec('reset role');
  await query('update public.products set stock=0 where id=$1',[h]);
  await refresh();
  const again=await claimEmail();
  assert.deepEqual(again.items.map(item=>item.title),['Stok habis: Hold test']);
  await worker('select public.finish_admin_notification_email($1)',[again.batch]);
  await asAdmin();
  await settings(['admin@example.test'],false);
  await query('select public.request_test_notification()');
  await query('select public.request_test_notification()');
  const test=await claimEmail();
  assert.deepEqual(test.items.map(item=>item.kind),['test']);
  await worker('select public.finish_admin_notification_email($1)',[test.batch]);
  await db.exec('reset role');
  await query('update public.products set stock=50 where id=$1',[h]);
  const fastOrder=await openSnap(1,'h/quick');
  await query("select public.apply_sandbox_payment($1,'paid-quick','settlement',75000)",[fastOrder.external]);
  await asAdmin();
  await query("select public.advance_admin_order($1,'process')",[fastOrder.id]);
  await refresh();
  assert.deepEqual(await query("select email_status, resolved_at is not null as resolved from public.admin_notifications where order_id=$1 and kind='new_order'",[fastOrder.id]),
    [{email_status:'pending',resolved:true}]);
  assert.equal((await worker('select public.admin_notification_email_due() as due'))[0].due,false);
  console.log('PASS email settings, digest claims, crash-safe batches, retries, repeat alerts and test email');

  await role('anon');
  for (let i=0;i<3;i++) await query("select public.record_article_view('public')");
  await query("select public.record_article_view('draft')");
  await query("select public.record_article_view('tidak-ada')");
  await assert.rejects(query('select * from public.article_daily_views'),/permission denied/);
  await role('authenticated',buyer);
  assert.deepEqual(await query('select * from public.article_view_totals'),[]);
  await asAdmin();
  assert.deepEqual(await query('select a.slug,v.total::int,v.last_30_days::int from public.article_view_totals v join public.articles a on a.id=v.article_id'),
    [{slug:'public',total:3,last_30_days:3}]);
  console.log('PASS article views count published articles only and stay private to admins');

  await db.exec('reset role');
  await db.exec(await readFile(new URL(singleOrderEmail,migrations),'utf8'));
  const secondProduct = randomUUID();
  await query(`insert into public.products(id,name,model,price,weight_grams,status,stock_mode,stock,sizes)
    values ($1,'G60 fixture','G60',70000,700,'active','aggregate',20,array['40'])`,[secondProduct]);
  await query(`insert into public.user_addresses(user_id,recipient_name,recipient_phone,full_address,district,city,provider_destination_key)
    values ($1,'Fixture Buyer','0123','Synthetic address','Wonokromo','Surabaya','002')`,[buyer]);
  await asAdmin();
  await settings(['admin@example.test'],true,['new_order']);
  assert.equal(await claimEmail(),null);
  await role('service_role',buyer);
  const firstId=(await query('select public.create_reserved_order($1,$2,$3,$4,$5,$6,$7,$8) as id',[
    buyer,randomUUID(),'two-products',JSON.stringify([
      {product_id:h,size:'39',quantity:2},
      {product_id:secondProduct,size:'40',quantity:1},
    ]),JSON.stringify(address),JSON.stringify({...shipping,subtotal:190000,weight:2300}),'digital',expires,
  ]))[0].id;
  const snap=(await query('select public.claim_sandbox_snap($1,$2,$3) as value',[firstId,buyer,randomUUID()]))[0].value;
  await query('select public.finish_sandbox_snap($1,$2)',[snap.externalId,'fixture-token']);
  await query("select public.apply_sandbox_payment($1,'paid-first','settlement',205000)",[snap.externalId]);
  await query("select public.apply_sandbox_payment($1,'paid-first','settlement',205000)",[snap.externalId]);
  const nextOrder=await openSnap(1,'h/next-email');
  await query("select public.apply_sandbox_payment($1,'paid-second','settlement',75000)",[nextOrder.external]);

  const firstEmail=await claimEmail();
  assert.equal(firstEmail.items.length,1);
  assert.equal(firstEmail.batch,firstId);
  const orderEmail=firstEmail.items[0].order;
  assert.equal(orderEmail.destination,'Wonokromo, Surabaya');
  assert.equal(orderEmail.total,205000);
  assert.deepEqual(orderEmail.items.map(item=>item.quantity).sort(),[1,2]);
  assert.ok(!JSON.stringify(orderEmail).includes('Synthetic address'));
  await worker("select public.finish_admin_notification_email($1,'Retry',true)",[firstEmail.batch]);
  const nextEmail=await claimEmail();
  assert.equal(nextEmail.items.length,1);
  assert.equal(nextEmail.batch,nextOrder.id);
  await worker('select public.finish_admin_notification_email($1)',[nextEmail.batch]);
  await db.exec('reset role');
  await query('update public.admin_notifications set email_due_at=now() where order_id=$1',[firstId]);
  assert.deepEqual(await claimEmail(),firstEmail);
  await worker('select public.finish_admin_notification_email($1)',[firstEmail.batch]);
  assert.equal(await claimEmail(),null);
  console.log('PASS two products in one email, two orders in two emails, stable retries and duplicate payment suppression');
} finally {
  await db.close();
}
