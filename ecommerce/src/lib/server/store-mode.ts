import { demoProjectOrigin, getDemoCheckout } from './demo-checkout.mjs';
import { readCheckoutRuntimeEnv } from './checkout-runtime-env.mjs';

/**
 * Selama checkout belum dibuka, toko berjalan sebagai katalog dan pembelian diarahkan ke Shopee.
 * Keranjang serta tombol beli kembali tampil otomatis ketika checkout dikonfigurasi.
 */
export function isCheckoutOpen(url: URL): boolean {
  const backendOrigin = import.meta.env.PUBLIC_SUPABASE_URL?.replace(/\/$/, '');
  if (backendOrigin !== demoProjectOrigin) return true;
  return getDemoCheckout(url, backendOrigin, readCheckoutRuntimeEnv()).enabled && usesSandboxKey();
}

const usesSandboxKey = () => import.meta.env.PUBLIC_MIDTRANS_SANDBOX_CLIENT_KEY?.startsWith('SB-Mid-client-') === true;

/** Checkout terbuka tetapi memakai Midtrans Sandbox: pengunjung harus tahu bahwa pembayarannya simulasi. */
export function isPaymentSimulated(url: URL): boolean {
  return usesSandboxKey() && isCheckoutOpen(url);
}
