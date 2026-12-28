import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { readdir, readFile, mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const moduleDir = process.env.BALLQISH_PG_TEST_DIR;
if (!moduleDir) throw Error('Set BALLQISH_PG_TEST_DIR to a temporary directory with embedded-postgres and pg installed');
const require=createRequire(join(moduleDir,'package.json'));
const Embedded=require('embedded-postgres').default;
const {Pool}=require('pg');
const dir=await mkdtemp(join(tmpdir(),'ballqish-native-test-'));
const port=55376;
const password=randomUUID();
const embedded=new Embedded({databaseDir:dir,port,user:'postgres',password,persistent:true,
  postgresFlags:['-h','127.0.0.1'], onLog:()=>{},onError:()=>{}});
const pool=new Pool({host:'127.0.0.1',port,user:'postgres',database:'postgres',password,max:32,
  connectionTimeoutMillis:5000,statement_timeout:10000});
let started=false;
const expires=new Date(Date.now()+15*60_000).toISOString();
const account=randomUUID(), stockOne=randomUUID(), stockMany=randomUUID(), stockSize=randomUUID();
const admin=randomUUID(), stockA=randomUUID(), stockB=randomUUID(), stockPayment=randomUUID();

async function checkout(product,size,key=randomUUID(),db=pool) {
  return reserve([{product_id:product,size,quantity:1}],key,db);
}

async function reserve(items,key=randomUUID(),db=pool) {
  const fingerprint=createHash('sha256').update(JSON.stringify(items)).digest('hex');
  return (await db.query("select public.create_reserved_order($1,$2,$3,$4,$5,$6,'digital',$7) as id",[
    account,key,fingerprint,JSON.stringify(items),
    JSON.stringify({name:'Fixture',phone:'0',address:'Test'}),
    JSON.stringify({cost:15000,subtotal:60000*items.length,weight:800*items.length,origin:'1',destination:'2',
      service:'EZ',reference:'test',expires_at:expires}),expires,
  ])).rows[0].id;
}
try {
  await embedded.initialise();
  await embedded.start();
  started=true;
  const {rows: [{server_version:version}]}=await pool.query('show server_version');
  await pool.query(`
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
  const folder=new URL('../migrations/',import.meta.url);
  for (const file of (await readdir(folder)).filter(name=>name.endsWith('.sql')).sort()) {
    await pool.query(await readFile(new URL(file,folder),'utf8'));
  }
  await pool.query("insert into auth.users values($1,'buyer@example.test',now())",[account]);
  await pool.query(`insert into public.products(id,name,price,weight_grams,status,stock_mode,stock,sizes)
    values($1,'Last unit',60000,700,'active','aggregate',1,array['39','40']),
      ($2,'Twenty',60000,700,'active','aggregate',20,array['39','40']),
      ($3,'Per size',60000,700,'active','per_size',null,null)`,[stockOne,stockMany,stockSize]);
  await pool.query("insert into public.product_size_stocks(product_id,size,stock) values ($1,'39',1),($1,'40',1)",[stockSize]);
  const first=await pool.connect();
  let waiting;
  try {
    await first.query('begin isolation level read committed');
    await checkout(stockOne,'39',randomUUID(),first);
    waiting=checkout(stockOne,'40').then(()=>null,e=>e);
    let blocked=false;
    for (let i=0;i<50 && !blocked;i++) {
      const { rows }=await pool.query("select 1 from pg_stat_activity where pid<>pg_backend_pid() and wait_event_type='Lock' and query like 'select public.create_reserved_order%'");
      blocked = rows.length>0;
      if (!blocked) await new Promise(resolve=>setTimeout(resolve,20));
    }
    assert(blocked,'second checkout must be blocked by first transaction');
    await first.query('commit');
  } finally { await first.query('rollback'); first.release(); }
  assert.match((await waiting)?.message ?? '', /Insufficient stock/);
  const orders=await Promise.allSettled(Array.from({length:30},(_,i)=>checkout(stockMany,i%2?'39':'40')));
  assert.equal(orders.filter(x=>x.status==='fulfilled').length,20);
  assert(orders.filter(x=>x.status==='rejected').every(x=>/Insufficient stock/.test(x.reason.message)));
  const key=randomUUID();
  const [repeatA,repeatB]=await Promise.all([checkout(stockSize,'39',key),checkout(stockSize,'39',key)]);
  assert.equal(repeatA,repeatB);
  assert.notEqual(await checkout(stockSize,'40'),repeatA);
  const totals=await pool.query('select sum(quantity)::int as qty from public.order_items where product_id=$1',[stockMany]);
  assert.equal(totals.rows[0].qty,20);
  console.log('PASS PostgreSQL '+version+': lock-wait visibility, 30 attempts / 20 units, same key parallel replay, per-size independence');

  await pool.query("insert into auth.users values($1,'admin@example.test',now())",[admin]);
  await pool.query("insert into public.admin_emails(email) values ('admin@example.test')");
  await pool.query(`insert into public.products(id,name,price,weight_grams,status,stock_mode,stock,sizes)
    select id,'Fixture',60000,700,'active','aggregate',2,array['39'] from unnest($1::uuid[]) id`,
    [[stockA,stockB,stockPayment]]);
  const two = [stockA,stockB].map(product_id=>({product_id,size:'39',quantity:1}));
  const reversed = await Promise.all([reserve(two),reserve([...two].reverse())]);
  assert.notEqual(reversed[0],reversed[1]);
  assert.deepEqual((await pool.query(`select product_id,sum(quantity)::int as qty from public.order_items
    where product_id=any($1) group by product_id order by product_id`,[[stockA,stockB]])).rows.map(row=>row.qty),[2,2]);
  console.log('PASS reversed multi-line checkout commits both orders without deadlock or oversell');

  const adjusting=await pool.connect();
  let competing;
  try {
    await adjusting.query('begin');
    await adjusting.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:admin})]);
    await adjusting.query('select public.adjust_product_stock($1,null,-2,0)',[stockPayment]);
    competing=checkout(stockPayment,'39').then(()=>null,error=>error);
    let blocked=false;
    for (let i=0;i<50 && !blocked;i++) {
      const {rows}=await pool.query("select 1 from pg_stat_activity where wait_event_type='Lock' and query like 'select public.create_reserved_order%'");
      blocked=rows.length>0;
      if (!blocked) await new Promise(resolve=>setTimeout(resolve,20));
    }
    assert(blocked,'checkout must wait for the admin adjustment');
    await adjusting.query('commit');
  } finally { await adjusting.query('rollback'); adjusting.release(); }
  assert.match((await competing)?.message ?? '',/Insufficient stock/);
  console.log('PASS checkout uses revised admin stock after waiting for the same product lock');

  const payment=await pool.query("update public.products set stock=1 where id=$1 returning stock",[stockPayment]);
  assert.equal(payment.rows[0].stock,1);
  const payOrder=await checkout(stockPayment,'39');
  const {rows:[{external_id}]}=await pool.query(
    "select (public.start_payment_attempt($1,$2,$3,'fixture')).external_order_id as external_id",
    [payOrder,randomUUID(),account]);
  const usingPayment=status=>pool.query('select public.apply_sandbox_payment($1,$2,$3,$4)',[external_id,'synthetic-race',status,75000]);
  await Promise.all([usingPayment('expire'),usingPayment('settlement')]);
  const {rows:[outcome]}=await pool.query(`select p.stock,o.allocation_state,o.payment_status,
    (select count(*)::int from public.payment_attempts a where a.order_id=o.id and a.applied_at is not null) as applied
    from public.orders o cross join public.products p where o.id=$1 and p.id=$2`,[payOrder,stockPayment]);
  assert.ok(
    (outcome.stock===0 && outcome.allocation_state==='committed' && outcome.payment_status==='paid' && outcome.applied===1) ||
    (outcome.stock===1 && outcome.allocation_state==='released' && outcome.payment_status==='review' && outcome.applied===0),
    JSON.stringify(outcome),
  );
  console.log('PASS concurrent expiry and settlement leave a single consistent stock and payment state');

  await pool.query('update public.products set stock=20 where id=any($1)',[[stockA,stockB]]);
  await pool.query("update public.orders set allocation_state='released',stock_released_at=now(),fulfillment_status='canceled' where allocation_state='held'");
  const basket=reversed=>{ const items=[stockA,stockB].map(product_id=>({product_id,size:'39',quantity:1})); return reversed ? items.reverse() : items; };
  const abandoned=await Promise.all(Array.from({length:20},(_,index)=>reserve(basket(index%2===1))));
  await pool.query("update public.orders set hold_expires_at=now()-interval '1 hour' where id=any($1)",[abandoned]);
  const release=()=>pool.query('select public.release_expired_orders() as released').then(result=>result.rows[0].released);
  // Semua stok masih tertahan, jadi pelepasan pertama harus selesai sebelum checkout baru dimulai.
  const released=(await Promise.all([release(),release(),release()])).reduce((sum,count)=>sum+count,0);
  assert.equal(released,20);
  await Promise.all([...Array.from({length:20},(_,index)=>reserve(basket(index%2===0))),release(),release()]);
  const {rows:holds}=await pool.query(`select i.product_id,sum(i.quantity)::int as units from public.order_items i
    join public.orders o on o.id=i.order_id where o.allocation_state='held' and i.product_id=any($1) group by 1`,[[stockA,stockB]]);
  assert.deepEqual(holds.map(row=>row.units),[20,20]);
  console.log('PASS concurrent releases and reversed checkouts free every abandoned hold once without deadlock');
} finally {
  await pool.end();
  if(started) await embedded.stop();
}
