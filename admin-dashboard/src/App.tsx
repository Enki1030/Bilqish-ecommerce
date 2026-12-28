import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { linkedOrder } from './lib/orderLink';
import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from './lib/supabase';
import type { Session } from '@supabase/supabase-js';
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import Analytics from './pages/Analytics';
import Products from './pages/Products';
import Login from './pages/Login';
import Orders from './pages/Orders';
import Marketplace from './pages/Marketplace';
import Notifications from './pages/Notifications';
import Security from './pages/Security';
import MfaChallenge from './components/MfaChallenge';
import { Loader2, ShieldAlert, LogOut, RefreshCw } from 'lucide-react';

import BlogList from './pages/BlogList';
import BlogEditor from './pages/BlogEditor';

function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [adminCheckError, setAdminCheckError] = useState<string | null>(null);
  const [needsSecondStep, setNeedsSecondStep] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const adminCheckVersion = useRef(0);

  const checkAdminStatus = useCallback(async (currentSession: Session | null) => {
    const version = ++adminCheckVersion.current;
    if (!currentSession) {
      setNeedsSecondStep(false);
      setIsAdmin(null);
      setAdminCheckError(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      const { data: level, error: levelError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (version !== adminCheckVersion.current) return;
      if (levelError) throw levelError;
      const secondStep = level.nextLevel === 'aal2' && level.currentLevel !== 'aal2';
      setNeedsSecondStep(secondStep);
      if (secondStep) {
        setIsAdmin(null);
        setAdminCheckError(null);
        return;
      }
      const { data, error } = await supabase.rpc('is_admin');
      if (version !== adminCheckVersion.current) return;
      if (error) throw error;
      setIsAdmin(data === true);
      setAdminCheckError(null);
    } catch {
      if (version !== adminCheckVersion.current) return;
      setIsAdmin(false);
      setAdminCheckError('Hak akses admin gagal diverifikasi. Periksa koneksi dan coba lagi.');
    } finally {
      if (version === adminCheckVersion.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let queued: ReturnType<typeof setTimeout>;
    let previousToken: string | null | undefined;
    const invalidateAdminCheck = () => { ++adminCheckVersion.current; };
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const token = session?.access_token ?? null;
      if (previousToken === token) return;
      previousToken = token;
      invalidateAdminCheck();
      clearTimeout(queued);
      setIsLoading(true);
      setSession(session);
      // Run the Supabase RPC after the auth state callback returns.
      queued = setTimeout(() => void checkAdminStatus(session), 0);
    });

    return () => {
      invalidateAdminCheck();
      clearTimeout(queued);
      subscription.unsubscribe();
    };
  }, [checkAdminStatus]);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setSession(null);
    setIsAdmin(null);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50 text-gray-600 gap-3">
        <Loader2 className="w-10 h-10 animate-spin text-red-600" />
        <p className="text-sm font-medium">Memverifikasi hak akses administrator...</p>
      </div>
    );
  }

  if (session && needsSecondStep) return <MfaChallenge onSignOut={() => void handleLogout()} />;

  // Jika ada sesi login tetapi bukan admin atau RPC gagal
  if (session && isAdmin === false) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8F9FA] px-4 font-sans">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-sm border border-red-100 p-8 text-center space-y-6">
          <div className="w-16 h-16 bg-red-50 text-red-600 rounded-full flex items-center justify-center mx-auto border border-red-100">
            <ShieldAlert className="w-8 h-8" />
          </div>

          <div className="space-y-2">
            <h1 className="text-xl font-bold text-gray-900">Akses Ditolak</h1>
            <p className="text-sm text-gray-600">
              Akun <span className="font-semibold text-gray-800">{session.user.email}</span> tidak memiliki izin untuk mengakses Dashboard Admin Ballqish.
            </p>
          </div>

          {adminCheckError && (
            <div className="text-left bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs text-amber-800 space-y-1">
              <p>{adminCheckError}</p>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <button
              onClick={() => checkAdminStatus(session)}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-gray-200 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              Coba Lagi
            </button>
            <button
              onClick={handleLogout}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-sm font-medium text-white shadow-sm transition-colors"
            >
              <LogOut className="w-4 h-4" />
              Keluar
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <Router>
      <Routes>
        <Route path="/login" element={!session ? <Login /> : <OrderLoginRedirect signedIn />} />
        
        <Route path="/" element={session && isAdmin ? <Layout /> : <OrderLoginRedirect />}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="analytics" element={<Analytics />} />
          <Route path="products" element={<Products />} />
          <Route path="orders" element={<Orders />} />
          <Route path="marketplace" element={<Marketplace />} />
          <Route path="blog" element={<BlogList />} />
          <Route path="blog/new" element={<BlogEditor />} />
          <Route path="blog/edit/:id" element={<BlogEditor />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="security" element={<Security />} />
        </Route>
      </Routes>
    </Router>
  );
}

function OrderLoginRedirect({ signedIn = false }: { signedIn?: boolean }) {
  const { pathname, search } = useLocation();
  const order = pathname === '/orders' || pathname === '/login' ? linkedOrder(search) : '';
  const to = signedIn ? (order ? '/orders' : '/dashboard') : '/login';
  return <Navigate to={order ? `${to}?order=${order}` : to} replace />;
}

export default App;
