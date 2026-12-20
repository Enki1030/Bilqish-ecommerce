import { createHmac, timingSafeEqual } from 'node:crypto';
import { ShippingError } from './rajaongkir.mjs';

export function createQuoteSigner(secret, { now = Date.now } = {}) {
  if (typeof secret !== 'string' || Buffer.byteLength(secret) < 32) {
    throw new ShippingError('shipping_unconfigured', 503);
  }
  const signature = payload => createHmac('sha256', secret).update(payload).digest();
  return {
    sign(snapshot) {
      const payload = Buffer.from(JSON.stringify(snapshot)).toString('base64url');
      return payload + '.' + signature(payload).toString('base64url');
    },
    verify(token, expected) {
      if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{1,8192}\.[A-Za-z0-9_-]{43}$/.test(token)) {
        throw new ShippingError('shipping_quote_invalid', 422);
      }
      const [payload, tag] = token.split('.');
      if (!timingSafeEqual(signature(payload), Buffer.from(tag, 'base64url'))) {
        throw new ShippingError('shipping_quote_invalid', 422);
      }
      let snapshot;
      try { snapshot = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); }
      catch { throw new ShippingError('shipping_quote_invalid', 422); }
      if (!Number.isSafeInteger(snapshot?.expiresAt) || snapshot.expiresAt <= now()) {
        throw new ShippingError('shipping_quote_expired', 422);
      }
      if (['owner', 'environment', 'addressId', 'addressRevision', 'fingerprint', 'origin',
        'destination', 'weight', 'service', 'cod'].some(field =>
        expected[field] === undefined || snapshot[field] !== expected[field])) {
        throw new ShippingError('shipping_quote_mismatch', 422);
      }
      if (snapshot.provider !== 'rajaongkir' || snapshot.courier !== 'jnt' ||
          !Number.isSafeInteger(snapshot.cost) || snapshot.cost <= 0) {
        throw new ShippingError('shipping_quote_invalid', 422);
      }
      return snapshot;
    },
  };
}
