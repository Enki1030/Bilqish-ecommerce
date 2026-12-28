import type { APIRoute } from 'astro';
import { createClient } from '@supabase/supabase-js';
import { createHash, randomUUID } from 'node:crypto';
import { createShippingClient, matchShippingDestination, ShippingError } from './rajaongkir.mjs';
import { createQuoteSigner } from './shipping-quote.mjs';
import { createMidtransSandbox, PaymentError } from './midtrans-sandbox.mjs';
import { applyMidtransNotification, reconcileSandboxPayment } from './midtrans-webhook.mjs';
import { readBoundedBody } from './request-body.mjs';
import { demoProjectOrigin, getDemoCheckout } from './demo-checkout.mjs';
import { readCheckoutRuntimeEnv } from './checkout-runtime-env.mjs';
import { isWhatsAppNumber } from '../whatsapp.mjs';

export const prerender = false;

const localShipping = process.env.RAJAONGKIR_ALLOW_LIVE_READ_TEST === 'true';
const staging = import.meta.env.MODE === 'staging' && process.env.BALLQISH_STAGING_SHIPPING === '1';
const stagingFixture = staging && process.env.BALLQISH_STAGING_SHIPPING_FIXTURE === '1';
const fixturePayment = stagingFixture && process.env.BALLQISH_STAGING_FIXTURE_PAYMENT === '1';
const stagingOrigin = 'https://cwwcatlrwhbrkufeascd.supabase.co';
const currency = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const uuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const counters = new Map<string, { minute: number; count: number }>();
const inFlight = new Map<string, Promise<unknown>>();
const lookups = new Map<string, { postalCode: string; expiresAt: number }>();
const clock = () => Date.now();
function addressPostalCode(address: { postal_code?: string | null; full_address?: string | null }) {
  const saved = address.postal_code?.trim();
  if (saved && /^\d{5}$/.test(saved)) return saved;
  const embedded = [...new Set(address.full_address?.match(/\b\d{5}\b/g) ?? [])];
  return embedded.length === 1 ? embedded[0] : null;
}
let outboundRequests = 0;
let demoRequests = 0;
let demoDate = '';
const jakartaDate = new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Jakarta' });

function quotaFetch(url: URL, options: RequestInit) {
  if (outboundRequests >= (staging ? 10 : 12)) throw new ShippingError('shipping_quota', 503);
  outboundRequests++;
  return fetch(url, options);
}

function provider(demo: boolean, apiKey: string | undefined) {
  if (stagingFixture) return {
    search: async (term: string) => term.toLowerCase().includes('fixture') || term === '40123'
      ? [{id:2,label:'Tujuan sintetis Ballqish',postalCode:'40123'}] : [],
    rates: async () => [{provider:'rajaongkir',courier:'jnt',service:'EZ',
      description:'Tarif fixture staging',cost:15000,estimatedDelivery:null}],
  };
  if (!localShipping && !demo) throw new ShippingError('shipping_unconfigured', 503);
  return createShippingClient({ apiKey, fetcher: demo ? (url: URL, options: RequestInit) => {
    const today = jakartaDate.format(clock());
    if (today !== demoDate) {
      demoDate = today;
      demoRequests = 0;
    }
    if (demoRequests >= 90) throw new ShippingError('shipping_quota', 503);
    demoRequests++;
    return fetch(url, options);
  } : quotaFetch });
}

async function share<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const current = inFlight.get(key);
  if (current) return current as Promise<T>;
  const pending = operation();
  inFlight.set(key, pending);
  try { return await pending; } finally { inFlight.delete(key); }
}

type Item = { product_id: string; size: string; quantity: number; insole_id: string | null; outsole_id: string | null };

function parseItems(items: unknown): Item[] {
  if (!Array.isArray(items) || !items.length || items.length > 100) throw new ShippingError('shipping_invalid_cart', 400);
  return items.map(item => {
    if (!uuid(item?.product_id) || typeof item.size !== 'string' || !item.size.trim() || item.size.length > 40 ||
      !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 1000 ||
      (item.insole_id != null && !uuid(item.insole_id)) || (item.outsole_id != null && !uuid(item.outsole_id))) {
      throw new ShippingError('shipping_invalid_cart', 400);
    }
    return { product_id: item.product_id, size: item.size.trim(), quantity: item.quantity,
      insole_id: item.insole_id ?? null, outsole_id: item.outsole_id ?? null };
  });
}

function json(body: object, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export const POST: APIRoute = async ({ request, params }) => {
  try {
    const backend = new URL(import.meta.env.PUBLIC_SUPABASE_URL);
    const local = import.meta.env.MODE !== 'staging' && ['127.0.0.1', 'localhost', '[::1]'].includes(backend.hostname);
    const requestUrl = new URL(request.url);
    const runtimeEnv = readCheckoutRuntimeEnv();
    const access = getDemoCheckout(requestUrl, backend.origin, runtimeEnv);
    const demo = access.enabled && !staging;
    const hostedDemo = demo && access.hosted;
    if (backend.origin === demoProjectOrigin && !demo) {
      throw new ShippingError('shipping_access_denied',403);
    }
    const serviceKey = demo ? runtimeEnv.BALLQISH_DEMO_SERVICE_ROLE_KEY
      : staging ? process.env.BALLQISH_STAGING_SERVICE_ROLE_KEY : process.env.BALLQISH_LOCAL_SERVICE_ROLE_KEY;
    if (!(demo || (staging ? backend.href === stagingOrigin + '/' : local)) || !serviceKey
        || (demo && !runtimeEnv.MIDTRANS_SANDBOX_SERVER_KEY?.startsWith('SB-Mid-server-'))) {
      throw new ShippingError('shipping_unconfigured', 503);
    }
    const db = createClient(backend.href, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const sandboxServerKey=runtimeEnv.MIDTRANS_SANDBOX_SERVER_KEY;
    if (params.action === 'midtrans-webhook') {
      if (!(staging || hostedDemo) || !sandboxServerKey) return json({error:'sandbox_unconfigured'},503);
      const notification=await readBoundedBody(request,8192);
      if (notification===null) return json({error:'invalid_notification'},413);
      let event: unknown;
      try { event=JSON.parse(notification); } catch { return json({error:'invalid_notification'},400); }
      try {
        const midtrans=createMidtransSandbox({serverKey:sandboxServerKey,
          signatureSecret:runtimeEnv.MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY});
        await applyMidtransNotification(event,midtrans,db);
        return json({accepted:true});
      } catch (error) {
        return error instanceof PaymentError && error.code==='invalid_notification'
          ? json({error:'invalid_notification'},401) : json({error:'sandbox_retry_required'},503);
      }
    }
    const origin = request.headers.get('origin');
    const browserOrigin=staging ? process.env.BALLQISH_STAGING_STOREFRONT_ORIGIN : undefined;
    if (origin && origin !== (browserOrigin || requestUrl.origin)) {
      throw new ShippingError('shipping_origin_denied',403);
    }
    const token = /^Bearer (\S+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
    if (!token) throw new ShippingError('shipping_access_denied', 401);
    const { data: { user }, error: authError } = await db.auth.getUser(token);
    if (authError || !user) throw new ShippingError('shipping_access_denied', 401);
    if (demo && !access.allowsBuyer(user)) {
      throw new ShippingError('checkout_demo_access_denied', 403);
    }
    if (stagingFixture && !/^fixture-customer-[ab]-[0-9a-f-]{36}@ballqish\.example$/.test(user.email ?? '')) {
      throw new ShippingError('shipping_access_denied',403);
    }
    const minute = Math.floor(clock() / 60_000);
    for (const [id, entry] of counters) if (entry.minute !== minute) counters.delete(id);
    const counter = counters.get(user.id) ?? {minute, count: 0};
    if (++counter.count > 12) throw new ShippingError('shipping_rate_limited', 429);
    counters.set(user.id, counter);
    const raw = await readBoundedBody(request,32_768);
    if (raw===null) throw new ShippingError('shipping_payload_too_large', 413);
    let input;
    try { input=JSON.parse(raw); } catch { throw new ShippingError('shipping_bad_request', 400); }
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ShippingError('shipping_bad_request', 400);
    if (demo && params.action === 'sandbox-status') {
      if (!uuid(input.orderId) || !uuid(input.attemptId)) throw new ShippingError('shipping_bad_request', 400);
      const { data: attempt, error } = await db.from('payment_attempts')
        .select('external_order_id,orders!inner(user_id)')
        .eq('orders.user_id', user.id).eq('order_id', input.orderId)
        .eq('attempt_key', input.attemptId).eq('environment', 'sandbox').maybeSingle();
      if (error) return json({error:'payment_pending_verification'},503);
      if (!attempt) {
        throw new ShippingError('shipping_access_denied', 403);
      }
      try {
        await reconcileSandboxPayment(attempt.external_order_id,createMidtransSandbox({serverKey:sandboxServerKey}),db);
      } catch (error) {
        if (!(error instanceof PaymentError && error.code === 'payment_not_found')) {
          return json({error:'payment_pending_verification'},503);
        }
      }
      return json({checked:true});
    }
    if (params.action === 'sandbox-payment') {
      if (!(staging || demo) || (stagingFixture && !fixturePayment) || !sandboxServerKey) return json({error:'sandbox_unconfigured'},503);
      if (!uuid(input.orderId) || !uuid(input.attemptId)) return json({error:'invalid_payment_request'},400);
      const provider=createMidtransSandbox({serverKey:sandboxServerKey,
        notificationUrl: hostedDemo ? new URL('/api/local-shipping/midtrans-webhook', requestUrl).href : undefined});
      const {data:claim,error}=await db.rpc('claim_sandbox_snap',{target:input.orderId,buyer:user.id,attempt_key:input.attemptId});
      if (error || !claim) return json({error:'payment_unavailable'},409);
      if (claim.status==='ready') {
        return json({token:claim.token});
      }
      if (claim.status!=='claimed') return json({error:'payment_pending_verification'},409);
      const expiresInMinutes=Math.floor((Date.parse(claim.expiresAt)-clock())/60000);
      try {
        const {token,checkoutUrl}=await provider.create({externalId:claim.externalId,amount:claim.amount,
          channels:['other_qris'],expiresInMinutes});
        const {data:saved,error:saveError}=await db.rpc('finish_sandbox_snap',{external_id:claim.externalId,token});
        return saveError || !saved ? json({error:'payment_pending_verification'},409) : json({token,checkoutUrl});
      } catch {
        await db.rpc('finish_sandbox_snap',{external_id:claim.externalId,token:null});
        return json({error:'payment_pending_verification'},409);
      }
    }
    if (params.action === 'search') {
      const search = typeof input.search === 'string' ? input.search.trim().replace(/\s+/g,' ') : '';
      if (search.length < 3 || search.length > 80) throw new ShippingError('shipping_invalid_search',400);
      const searchDestinations = () => provider(demo, runtimeEnv.RAJAONGKIR_API_KEY).search(search);
      const destinations = await (hostedDemo ? searchDestinations() : share('search:' + search.toLowerCase(), searchDestinations));
      const expiresAt=clock()+5*60_000;
      for (const [key, value] of lookups) if (value.expiresAt<=clock()) lookups.delete(key);
      for (const d of destinations) lookups.set(user.id+'/'+d.id,{postalCode:d.postalCode,expiresAt});
      return json({ destinations });
    }
    if (params.action === 'destination') {
      if (!Number.isSafeInteger(input.destination) || input.destination <= 0) {
        throw new ShippingError('shipping_destination_required',422);
      }
      const choice=lookups.get(user.id+'/'+input.destination);
      if (!uuid(input.addressId) || (!hostedDemo && (!choice || choice.expiresAt<=clock()))) {
        throw new ShippingError('shipping_destination_required',422);
      }
      const {data: saved,error: readError}=await db.from('user_addresses').select('postal_code,full_address,updated_at')
        .eq('id',input.addressId).eq('user_id',user.id).maybeSingle();
      const postalCode = saved && addressPostalCode(saved);
      const matches = postalCode && (hostedDemo
        ? (await provider(demo, runtimeEnv.RAJAONGKIR_API_KEY).search(postalCode,20)).some(entry => entry.id === input.destination && entry.postalCode === postalCode)
        : choice?.postalCode === postalCode);
      if (readError || !saved || !matches) {
        throw new ShippingError('shipping_destination_mismatch',422);
      }
      const {data,error}=await db.from('user_addresses')
        .update({provider_destination_key:String(input.destination)})
        .eq('id',input.addressId).eq('user_id',user.id).eq('updated_at',saved.updated_at).select('id').maybeSingle();
      if(error || !data) throw new ShippingError('shipping_destination_changed',409);
      return json({saved:true});
    }
    if (params.action !== 'rates' && params.action !== 'hold') return json({error:'not_found'},404);
    const originId = Number(runtimeEnv.SHIPPING_ORIGIN_ID);
    const configuredPackaging=runtimeEnv.SHIPPING_PACKAGING_WEIGHT_GRAMS;
    const packaging = typeof configuredPackaging === 'string' &&
      /^\d+$/.test(configuredPackaging) ? Number(configuredPackaging) : NaN;
    if (!Number.isSafeInteger(originId) || originId<=0 || !Number.isSafeInteger(packaging) || !uuid(input.addressId)) {
      throw new ShippingError('shipping_missing_address_or_config',422);
    }
    const items = parseItems(input.items);
    const [{ data: address, error: addressError }, { data: products, error: productsError }] = await Promise.all([
      db.from('user_addresses').select('recipient_name,recipient_phone,full_address,postal_code,provider_destination_key,updated_at')
        .eq('user_id',user.id).eq('id',input.addressId).maybeSingle(),
      db.from('products').select('id,price,weight_grams').eq('status','active').in('id',[...new Set(items.map(x=>x.product_id))]),
    ]);
    if (addressError || productsError) throw new ShippingError('shipping_database_unavailable',503);
    if (!address) throw new ShippingError('shipping_missing_address_or_config',422);
    let destination = Number(address.provider_destination_key);
    if (!Number.isSafeInteger(destination) || destination<=0) {
      if (params.action !== 'rates') throw new ShippingError('shipping_destination_required',422);
      const postalCode = addressPostalCode(address);
      if (!postalCode) throw new ShippingError('shipping_postal_required',422);
      const searchPostalCode = () => provider(demo, runtimeEnv.RAJAONGKIR_API_KEY).search(postalCode,20);
      const destinations = await (hostedDemo ? searchPostalCode() : share('postal:'+postalCode,searchPostalCode));
      const match = matchShippingDestination(destinations,postalCode,address.full_address);
      if (!match.destination) {
        if (!match.choices.length) throw new ShippingError('shipping_postal_not_found',422);
        const expiresAt = clock()+5*60_000;
        for (const [key, value] of lookups) if (value.expiresAt <= clock()) lookups.delete(key);
        for (const choice of match.choices) lookups.set(user.id+'/'+choice.id,{postalCode,expiresAt});
        return json({ destinationChoices:match.choices.map(({id,label})=>({id,label})) });
      }
      destination = match.destination.id;
      const {data: verified,error: revisionError}=await db.from('user_addresses')
        .update({provider_destination_key:String(destination)})
        .eq('id',input.addressId).eq('user_id',user.id).eq('updated_at',address.updated_at)
        .select('updated_at').maybeSingle();
      if (revisionError || !verified) throw new ShippingError('shipping_destination_changed',409);
      address.updated_at = verified.updated_at;
    }
    const catalog = new Map(products?.map(p=>[p.id,p]));
    let weight = packaging;
    let subtotal = 0;
    const facts = items.map(item => {
      const product=catalog.get(item.product_id);
      if (!product || !currency(product.price) || !Number.isSafeInteger(product.weight_grams) || product.weight_grams<=0) {
        throw new ShippingError('shipping_invalid_cart',422);
      }
      subtotal+=product.price*item.quantity;
      weight+=product.weight_grams*item.quantity;
      return JSON.stringify({...item,price:product.price,grams:product.weight_grams});
    }).sort();
    if (!currency(subtotal) || !Number.isSafeInteger(weight) || weight>2_147_483_647) throw new ShippingError('shipping_invalid_cart',422);
    const fingerprint=createHash('sha256').update(JSON.stringify(facts)).digest('hex');
    const signer=createQuoteSigner(runtimeEnv.SHIPPING_QUOTE_SECRET);
    const binding={owner:user.id,environment:demo ? 'demo' : staging ? 'staging' : 'local',origin:originId,destination,weight,fingerprint,
      addressId:input.addressId,addressRevision:address.updated_at,cod:false};
    if (params.action==='rates') {
      const loadRates = () => provider(demo, runtimeEnv.RAJAONGKIR_API_KEY).rates({origin:originId,destination,weight});
      const rates = await (hostedDemo ? loadRates() : share('rate:'+JSON.stringify([originId,destination,weight]),loadRates));
      const expiresAt=clock()+5*60_000;
      return json({ subtotal,weight,rates:rates.map(rate=>{
        const reference=randomUUID();
        return {...rate,reference,expiresAt,quote:signer.sign({...rate,...binding,reference,expiresAt})};
      }) });
    }

    if (!uuid(input.requestId) || typeof input.service!=='string') throw new ShippingError('shipping_bad_request',400);
    if (!isWhatsAppNumber(address.recipient_phone)) throw new ShippingError('checkout_invalid_phone',422);
    const quote=signer.verify(input.quote,{...binding,service:input.service});
    // Lepaskan dulu reservasi yang ditinggalkan, karena katalog sudah menampilkannya sebagai stok tersedia.
    const {error: releaseError}=await db.rpc('release_expired_orders');
    if (releaseError) console.warn('ballqish.checkout.release', { code: releaseError.code });
    const {data:orderId,error}=await db.rpc('create_reserved_order',{
      buyer:user.id,request_id:input.requestId,fingerprint:createHash('sha256')
        .update(JSON.stringify([binding,quote.service,quote.cost])).digest('hex'),
      items,address:{name:address.recipient_name,phone:address.recipient_phone,address:address.full_address,email:user.email},
      shipping:{...quote,subtotal,eta:quote.estimatedDelivery,expires_at:new Date(quote.expiresAt).toISOString()},
      method:'digital',expires_at:new Date(clock()+10*60_000).toISOString(),
    });
    if(error) throw new ShippingError('checkout_unavailable',409);
    return json({orderId});
  } catch (error) {
    return error instanceof ShippingError ? json({error:error.code},error.status) : json({error:'shipping_unavailable'},503);
  }
};
