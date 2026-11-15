import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { Lock, Mail, Loader2, AlertCircle, Shield } from 'lucide-react';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMsg('');

    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      setErrorMsg('Email atau kata sandi tidak cocok. Silakan periksa kembali akun Anda.');
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] flex flex-col justify-center items-center py-12 px-4 sm:px-6 font-sans">
      <div className="max-w-[420px] w-full space-y-6">
        
        {/* Brand Header */}
        <div className="text-center space-y-2">
          <h1 className="text-2xl font-bold tracking-[0.25em] text-[#5c1616] uppercase">
            Ball<span className="text-gray-400 font-normal">qish</span>
          </h1>
          <p className="text-sm font-semibold text-[#1A1A1A]">
            Portal Administrator
          </p>
          <p className="text-xs text-[#71717A]">
            Masuk untuk mengelola katalog, operasional pesanan, dan analitik toko.
          </p>
        </div>

        {/* Card Box */}
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-7 sm:p-9 shadow-xs">
          {errorMsg && (
            <div className="mb-5 bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-xl flex items-start gap-2.5 text-xs font-medium leading-relaxed">
              <AlertCircle size={16} className="flex-shrink-0 mt-0.5 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form className="space-y-5" onSubmit={handleLogin}>
            <div>
              <label className="block text-xs font-semibold text-[#333333] mb-1.5">
                Alamat Email
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Mail size={16} />
                </div>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full border border-[#E2E8F0] rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-[#1A1A1A] placeholder:text-slate-400 focus:border-[#5c1616] focus:ring-1 focus:ring-[#5c1616] outline-none transition-colors"
                  placeholder="admin@ballqish.com"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#333333] mb-1.5">
                Kata Sandi
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Lock size={16} />
                </div>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full border border-[#E2E8F0] rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-[#1A1A1A] placeholder:text-slate-400 focus:border-[#5c1616] focus:ring-1 focus:ring-[#5c1616] outline-none transition-colors"
                  placeholder="••••••••"
                />
              </div>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={isLoading}
                className="w-full flex justify-center items-center gap-2 bg-[#5c1616] hover:bg-[#400f0f] text-white font-medium rounded-xl py-3 px-4 text-sm transition-all shadow-xs disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer active:scale-95"
              >
                {isLoading ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>Memverifikasi Akses...</span>
                  </>
                ) : (
                  <span>Masuk ke Dashboard</span>
                )}
              </button>
            </div>
          </form>
        </div>

        {/* Security Footnote */}
        <div className="flex items-center justify-center gap-1.5 text-center text-[11px] text-[#71717A]">
          <Shield size={13} className="text-[#5c1616]" />
          <span>Akses terproteksi — Hanya untuk administrator resmi Ballqish.</span>
        </div>
      </div>
    </div>
  );
}
