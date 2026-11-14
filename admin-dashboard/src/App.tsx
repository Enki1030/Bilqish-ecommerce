import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { useState, useEffect, useCallback } from 'react';
import { supabase } from './lib/supabase';
import type { Session } from '@supabase/supabase-js';
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import Products from './pages/Products';
import Login from './pages/Login';
import Orders from './pages/Orders';
import Notifications from './pages/Notifications';
import { Loader2, ShieldAlert, LogOut, RefreshCw } from 'lucide-react';

import Craftsmen from './pages/Craftsmen';
import BlogList from './pages/BlogList';
import BlogEditor from './pages/BlogEditor';

function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [adminCheckError, setAdminCheckError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const checkAdminStatus = useCallback(async (currentSession: Session | null) => {
    if (!currentSession) {
      setIsAdmin(null);
      setAdminCheckError(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      const { data, error } = await supabase.rpc('is_admin');
      if (error) {
        console.error('is_admin RPC error:', error);
        setIsAdmin(false);
        setAdminCheckError(error.message || 'RPC is_admin gagal dijalankan.');
      } else {
        setIsAdmin(Boolean(data));
        setAdminCheckError(null);
      }
    } catch (err: any) {
      console.error('is_admin check error:', err);
      setIsAdmin(false);
      setAdminCheckError(err?.message || 'Gagal memverifikasi status admin.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      checkAdminStatus(session);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      checkAdminStatus(session);
    });

    return () => subscription.unsubscribe();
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
              <p className="font-semibold">Informasi Sistem:</p>
              <p>{adminCheckError}</p>
              <p className="text-amber-700 pt-1">
                Pastikan file <code className="bg-amber-100 px-1 py-0.5 rounded">sql/admin-products-setup.sql</code> sudah dijalankan di Supabase dan email admin sudah dimasukkan ke tabel <code className="bg-amber-100 px-1 py-0.5 rounded">admin_emails</code>.
              </p>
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
        <Route path="/login" element={!session ? <Login /> : <Navigate to="/dashboard" replace />} />
        
        <Route path="/" element={session && isAdmin ? <Layout /> : <Navigate to="/login" replace />}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="products" element={<Products />} />
          <Route path="orders" element={<Orders />} />
          <Route path="craftsmen" element={<Craftsmen />} />
          <Route path="blog" element={<BlogList />} />
          <Route path="blog/new" element={<BlogEditor />} />
          <Route path="blog/edit/:id" element={<BlogEditor />} />
          <Route path="notifications" element={<Notifications />} />
        </Route>
      </Routes>
    </Router>
  );
}

export default App;
