const base = new URL('https://rajaongkir.komerce.id/api/v1/');
const courier = 'jnt';

export class ShippingError extends Error {
  constructor(code, status = 502) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

function positiveInteger(value) {
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : null;
}

function string(value, max = 255) {
  return typeof value === 'string' && value.trim().length <= max ? value.trim() : '';
}

export function matchShippingDestination(destinations, postalCode, address) {
  const matches = destinations.filter(row => row.postalCode === postalCode);
  if (matches.length <= 1) return { destination: matches[0], choices: [] };
  const words = value => String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const fullAddress = ' ' + words(address) + ' ';
  const contains = value => Boolean(words(value)) && fullAddress.includes(' ' + words(value) + ' ');
  const locality = row => words(row.subdistrict || row.label?.split(',')[0]);
  const explicitlyNamed = matches.filter(row => {
    const name = locality(row);
    return name && ['kelurahan', 'desa', 'kel'].some(prefix => contains(`${prefix} ${name}`));
  });
  if (explicitlyNamed.length === 1) return { destination: explicitlyNamed[0], choices: [] };
  if (explicitlyNamed.length > 1) return { choices: explicitlyNamed };

  const withoutDistrictNames = matches.reduce((text, row) => {
    const district = words(row.district);
    return district ? text.replaceAll(` kecamatan ${district} `, ' ').replaceAll(` kec ${district} `, ' ') : text;
  }, fullAddress);
  const named = matches.filter(row => locality(row) && withoutDistrictNames.includes(` ${locality(row)} `));
  return named.length === 1 ? { destination: named[0], choices: [] } : { choices: matches };
}

export function createShippingClient({ apiKey, fetcher = fetch, timeoutMs = 5000 } = {}) {
  if (!apiKey?.trim()) throw new ShippingError('shipping_unconfigured', 503);

  async function request(path, init, emptyIsValid = false) {
    for (let attempt = 0; attempt < 2; attempt++) {
      let response;
      try {
        response = await fetcher(new URL(path, base), {
          ...init, headers: { key: apiKey, ...init?.headers },
          redirect: 'manual', signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        if (error instanceof ShippingError) throw error;
        if (attempt === 0) continue;
        const message = typeof error?.message === 'string' ? error.message : '';
        console.warn('ballqish.shipping.transport', {
          operation: path.startsWith('destination/') ? 'destination' : 'rates',
          kind: error?.name,
          reason: message.replace(/https?:\/\/\S+/gi, '[url]').slice(0, 180),
        });
        throw new ShippingError(error?.name === 'TimeoutError' ? 'shipping_timeout' : 'shipping_network', 503);
      }
      if (response.status >= 300 && response.status < 400) throw new ShippingError('shipping_provider_error', 503);
      if ((response.status === 502 || response.status === 503 || response.status === 504) && attempt === 0) continue;
      if (response.status === 401 || response.status === 403) throw new ShippingError('shipping_access_denied', 503);
      if (response.status === 429) throw new ShippingError('shipping_quota', 503);
      if (response.status >= 500) throw new ShippingError('shipping_provider_error', 503);
      if (!response.headers.get('content-type')?.toLowerCase().includes('application/json')) {
        throw new ShippingError('shipping_invalid_response');
      }
      let payload;
      try { payload = await response.json(); } catch { throw new ShippingError('shipping_invalid_response'); }
      const metaCode = positiveInteger(payload?.meta?.code);
      const status = payload?.meta?.status;
      if (metaCode === 429) throw new ShippingError('shipping_quota', 503);
      if (metaCode === 401 || metaCode === 403) throw new ShippingError('shipping_access_denied', 503);
      if (emptyIsValid && (response.status === 404 || metaCode === 404)) return [];
      if (!response.ok || metaCode !== 200 || (status !== true && status !== 'success')) {
        throw new ShippingError('shipping_provider_rejected', 422);
      }
      if (!Array.isArray(payload.data)) throw new ShippingError('shipping_invalid_response');
      return payload.data;
    }
    throw new ShippingError('shipping_provider_error', 503);
  }

  return {
    async search(search, limit = 8, offset = 0) {
      const query = string(search, 80).replace(/\s+/g, ' ');
      if (query.length < 3 || !Number.isInteger(limit) || limit < 1 || limit > 20 ||
          !Number.isInteger(offset) || offset < 0 || offset > 100) {
        throw new ShippingError('shipping_invalid_search', 400);
      }
      const params = new URLSearchParams({ search: query, limit: String(limit), offset: String(offset) });
      return (await request('destination/domestic-destination?' + params, {}, true)).map(row => {
        const id = positiveInteger(row?.id);
        const label = string(row?.label);
        if (!id || !label) throw new ShippingError('shipping_invalid_response');
        return { id, label, province: string(row.province_name), city: string(row.city_name),
          district: string(row.district_name), subdistrict: string(row.subdistrict_name),
          postalCode: string(String(row.zip_code ?? ''), 12) };
      });
    },
    async rates({ origin, destination, weight }) {
      if (!positiveInteger(origin) || !positiveInteger(destination) || !positiveInteger(weight)) {
        throw new ShippingError('shipping_invalid_route', 400);
      }
      const body = new URLSearchParams({ origin: String(origin), destination: String(destination),
        weight: String(weight), courier });
      const data = await request('calculate/domestic-cost', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body,
      });
      return data.filter(row => string(row?.code).toLowerCase() === courier).map(row => {
        const service = string(row.service, 40);
        const cost = positiveInteger(row.cost);
        if (!service || !cost) throw new ShippingError('shipping_invalid_response');
        return { provider: 'rajaongkir', courier, service, description: string(row.description),
          cost, estimatedDelivery: string(row.etd, 64) || null };
      });
    },
  };
}
