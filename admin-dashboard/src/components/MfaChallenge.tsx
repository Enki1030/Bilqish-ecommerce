import { useState } from 'react';
import { supabase } from '../lib/supabase';

/** Langkah kedua saat masuk. App memeriksa ulang akses setelah Supabase mengeluarkan sesi aal2. */
export default function MfaChallenge({ onSignOut }: { onSignOut: () => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function verify(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const { data, error: listError } = await supabase.auth.mfa.listFactors();
    const factor = data?.totp[0];
    const failure = listError ?? (factor
      ? (await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code })).error
      : new Error('missing factor'));
    if (failure) {
      setError('Kode belum cocok. Periksa jam di ponsel, lalu masukkan kode terbaru.');
      setCode('');
    }
    setBusy(false);
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-[#F8F9FA] px-4">
      <form onSubmit={verify} className="w-full max-w-[420px] space-y-5 rounded-2xl border border-[#E2E8F0] bg-white p-7">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Verifikasi dua langkah</h1>
          <p className="mt-2 text-sm text-gray-600">Masukkan 6 angka dari aplikasi autentikator Anda.</p>
        </div>
        {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
        <label className="block text-sm font-semibold text-gray-800">Kode verifikasi
          <input autoFocus required value={code} onChange={event => setCode(event.target.value.replace(/\D/g, ''))}
            inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6}
            className="mt-2 w-full rounded-xl border border-[#E2E8F0] px-4 py-3 text-lg tracking-[0.3em] outline-none focus:border-[#5c1616]" />
        </label>
        <button type="submit" disabled={busy || code.length !== 6}
          className="w-full rounded-xl bg-[#5c1616] py-3 text-sm font-medium text-white hover:bg-[#400f0f] disabled:opacity-60">{busy ? 'Memeriksa...' : 'Verifikasi'}</button>
        <button type="button" onClick={onSignOut} className="w-full py-2 text-sm text-gray-600 underline">Keluar</button>
      </form>
    </main>
  );
}
