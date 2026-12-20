import { createHash, timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';

const notifications = 'https://cwwcatlrwhbrkufeascd.supabase.co/functions/v1/midtrans-sandbox-webhook';
export const isBallqishSandboxOrder = id=>typeof id==='string' && /^ballqish-sb-[0-9a-f-]{36}$/.test(id);

export class PaymentError extends Error {
  constructor(code) { super(code); this.code=code; }
}

export function createMidtransSandbox({ serverKey, signatureSecret, notificationUrl = notifications, fetcher = fetch } = {}) {
  if (typeof serverKey !== 'string' || !serverKey.startsWith('SB-Mid-server-')) throw new PaymentError('sandbox_unconfigured');
  const auth='Basic '+Buffer.from(serverKey+':').toString('base64');
  const normalizeAmount=value=>{
    const text=String(value);
    if (!/^\d+(?:\.0{1,2})?$/.test(text) || !Number.isSafeInteger(Number(text)) || Number(text)<=0) {
      throw new PaymentError('payment_invalid_amount');
    }
    return Number(text);
  };

  async function request(url, init={}) {
    let response;
    try {
      response=await fetcher(url,{...init,redirect:'manual',signal:AbortSignal.timeout(8000),
        headers:{Accept:'application/json',Authorization:auth,...init.headers}});
    } catch { throw new PaymentError('payment_status_unknown'); }
    if (response.status>=300 && response.status<400) throw new PaymentError('payment_status_unknown');
    if (response.status===404) throw new PaymentError('payment_not_found');
    if (!response.ok) throw new PaymentError(response.status>=500 ? 'payment_status_unknown' : 'payment_provider_rejected');
    try { return await response.json(); } catch { throw new PaymentError('payment_status_unknown'); }
  }

  return {
    async create({externalId,amount,channels,expiresInMinutes}) {
      if (!isBallqishSandboxOrder(externalId) || !Array.isArray(channels) || !channels.length ||
          channels.some(c=>typeof c!=='string' || !/^[a-z0-9_]{1,40}$/.test(c)) ||
          (expiresInMinutes!=null && (!Number.isInteger(expiresInMinutes) || expiresInMinutes<1 || expiresInMinutes>30))) {
        throw new PaymentError('payment_invalid_request');
      }
      const data=await request('https://app.sandbox.midtrans.com/snap/v1/transactions',{
        method:'POST',headers:{'Content-Type':'application/json','X-Override-Notification':notificationUrl},
        body:JSON.stringify({transaction_details:{order_id:externalId,gross_amount:normalizeAmount(amount)},enabled_payments:channels,
          ...(expiresInMinutes!=null && {expiry:{unit:'minute',duration:expiresInMinutes}})}),
      });
      if (typeof data?.token!=='string' || !data.token.length) throw new PaymentError('payment_status_unknown');
      return {token:data.token,checkoutUrl:typeof data.redirect_url==='string' &&
        data.redirect_url.startsWith('https://app.sandbox.midtrans.com/snap/v2/vtweb/') ? data.redirect_url : null};
    },
    async status(externalId) {
      if (!isBallqishSandboxOrder(externalId)) throw new PaymentError('payment_invalid_request');
      const data=await request('https://api.sandbox.midtrans.com/v2/'+encodeURIComponent(externalId)+'/status');
      if (String(data?.status_code)==='404') throw new PaymentError('payment_not_found');
      if (data?.order_id!==externalId || typeof data.transaction_id!=='string' || data.currency!=='IDR' ||
          !['pending','settlement','expire','deny','cancel','refund','partial_refund','chargeback','partial_chargeback'].includes(data.transaction_status)) {
        throw new PaymentError('payment_status_unknown');
      }
      return { externalId, transactionId:data.transaction_id, status:data.transaction_status, amount:normalizeAmount(data.gross_amount) };
    },
    verifyNotification(event) {
      if (typeof signatureSecret!=='string' || !signatureSecret.trim()) throw new PaymentError('sandbox_signature_unconfigured');
      if (typeof event?.order_id!=='string' || event.order_id.length<1 || event.order_id.length>128 ||
          typeof event.status_code!=='string' || !/^\d{3}$/.test(event.status_code) ||
          typeof event.gross_amount!=='string' || !/^\d{1,14}(?:\.\d{1,2})?$/.test(event.gross_amount) ||
          typeof event?.signature_key!=='string' || !/^[0-9a-fA-F]{128}$/.test(event.signature_key)) return false;
      const expected=createHash('sha512').update(event.order_id+event.status_code+event.gross_amount+signatureSecret).digest();
      return timingSafeEqual(expected,Buffer.from(event.signature_key,'hex'));
    },
  };
}
