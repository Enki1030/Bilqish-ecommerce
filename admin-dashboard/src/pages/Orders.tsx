import { useOwnerFeedback } from '../components/OwnerFeedback';
import { OwnerSelect } from '../components/OwnerSelect';
import { useState, useEffect, useMemo } from 'react';
import { usesBallqishSchema, supabase } from '../lib/supabase';
import { useSearchParams } from 'react-router-dom';
import { OwnerDialog } from '../components/OwnerDialog';
import { orderStage, orderWorkflow } from '../lib/orderStatus';
import { linkedOrder } from '../lib/orderLink';
import { Search, Package, Phone, User, RefreshCw, CheckCircle2, Truck, RotateCcw, SlidersHorizontal } from 'lucide-react';

// Status Types & Definitions
type MainTab = 'all' | (typeof orderWorkflow)[number]['id'];

const orderDates = { all: "Semua tanggal", today: "Hari ini", "7days": "7 hari terakhir", "30days": "30 hari terakhir" };
const orderSorts = { newest: "Terbaru", oldest: "Terlama", highest: "Total tertinggi", lowest: "Total terendah" };
const searchFields = { id: "Kode pesanan", product: "Nama produk", customer: "Pelanggan atau nomor HP" };

interface SubTabOption {
  id: string;
  label: string;
  statuses?: string[];
}

const allStatusOptions: SubTabOption[] = [
  { id: 'all', label: 'Semua status' },
  ...orderWorkflow.map(stage => ({ id: stage.id, label: stage.label })),
  { id: 'dibatalkan', label: 'Dibatalkan', statuses: ['Dibatalkan'] },
  { id: 'dikembalikan', label: 'Dikembalikan', statuses: ['Dikembalikan'] },
];

export default function Orders() {
  const feedback = useOwnerFeedback();
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [transition, setTransition] = useState<string | null>(null);
  const [trackingOrder, setTrackingOrder] = useState<string | null>(null);
  const [tracking, setTracking] = useState('');
  
  // Tab State
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const activeMainTab: MainTab = orderWorkflow.find(stage => stage.id === requestedTab)?.id ?? 'all';
  const [activeSubTab, setActiveSubTab] = useState<string>('all');
  
  // Filter States
  const [searchCategory, setSearchCategory] = useState<'id' | 'product' | 'customer'>('id');
  const orderLink = linkedOrder(searchParams.toString());
  const [searchQuery, setSearchQuery] = useState(orderLink);
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | '7days' | '30days'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'highest' | 'lowest'>('newest');

  const [filterDraft, setFilterDraft] = useState<{ search: typeof searchCategory; date: typeof dateFilter; sort: typeof sortBy; status: string } | null>(null);
  const openFilters = () => setFilterDraft({ search: searchCategory, date: dateFilter, sort: sortBy, status: activeSubTab });

  useEffect(() => {
    if (!orderLink) return;
    setSearchCategory('id');
    setSearchQuery(orderLink);
    setDateFilter('all');
  }, [orderLink]);

  useEffect(() => {
    fetchOrders();
    const refresh = () => { if (document.visibilityState === 'visible') void fetchOrders(); };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, []);

  // Reset sub-tab when main tab changes
  useEffect(() => {
    setActiveSubTab('all');
  }, [activeMainTab]);

  async function fetchOrders() {
    setLoading(true);
    if (usesBallqishSchema) {
      const results: unknown[] = [];
      const pageLimit = 100;
      for (let offset=0; ; offset+=pageLimit) {
        const {data,error} = await supabase.rpc('list_admin_orders',{page_offset:offset,page_limit:pageLimit});
        if (error || !Array.isArray(data)) {
          void feedback.alert('Daftar pesanan tidak bisa dimuat.');
          setLoading(false);
          return;
        }
        results.push(...data);
        if (data.length < pageLimit) break;
      }
      setOrders(results);
      setLoading(false);
      return;
    }
    const { data, error } = await supabase
      .from('orders')
      .select('*, order_items(*)')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Error fetching orders:', error);
    } else {
      setOrders(data || []);
    }
    setLoading(false);
  }

  async function advance(orderId:string, operation:string, trackingNumber:string | null = null) {
    if (transition) return;
    setTransition(orderId);
    try {
      const config = import.meta.env.VITE_STAGING_RETURN_WINDOW_DAYS;
      const days = typeof config === 'string' && /^\d{1,2}$/.test(config) ? Number(config) : null;
      const {error} = await supabase.rpc('advance_admin_order',{
        target:orderId,operation,tracking:trackingNumber,return_days:operation==='complete' && days !== null && days <= 90 ? days : null,
      });
      if (error) void feedback.alert('Status atau pembayaran saat ini tidak mengizinkan tindakan ini.', 'Pesanan gagal diperbarui');
      else {
        setTrackingOrder(null);
        await fetchOrders();
      }
    } finally { setTransition(null); }
  }

  function orderActions(order:any) {
    const cod = order.payment_method === 'cod';
    const stage = order.fulfillment_status;
    const actions: [string,string][] = [];
    if (stage === 'pending_cod_review') actions.push(['approve','Setujui COD uji'],['cancel','Batalkan']);
    if (stage === 'pending_payment') actions.push(['cancel','Batalkan sebelum bayar']);
    if (stage === 'ready') actions.push(cod ? ['cancel','Batalkan'] : ['process','Proses pesanan']);
    if (stage === 'processing' || (stage === 'ready' && cod)) actions.push(['dispatch','Masukkan resi J&T']);
    if (stage === 'shipped' && order.payment_status === 'paid') actions.push(['complete','Selesaikan pesanan'],['report_issue','Tandai terkendala']);
    if (stage === 'delivery_issue') actions.push(['resume_delivery','Lanjutkan pengiriman']);
    if (stage === 'shipped' && cod && order.payment_status !== 'paid') {
      actions.push(['receipt','Konfirmasi penerimaan COD uji'],['failed_delivery','Pengiriman gagal']);
    }
    if (stage === 'return_pending' && cod) actions.push(['return_sellable','Retur layak jual'],['return_damaged','Retur rusak']);
    return <><span className="text-xs text-gray-600">Pembayaran · {order.payment_status === 'paid' ? 'Dibayar' : order.payment_status === 'unpaid' ? 'Belum dibayar' : 'Perlu pemeriksaan'}</span>
      {order.tracking_number && <span className="text-xs">Resi J&amp;T {order.tracking_number}</span>}
      {actions.map(([operation,label]) => <button type="button" className="owner-control owner-control-primary w-full" key={operation} disabled={Boolean(transition)}
        onClick={async () => {
          if (operation==='dispatch') { setTracking(''); setTrackingOrder(order.id); return; }
          if (operation.startsWith('return_') || operation==='cancel' || operation==='receipt') {
            if (!await feedback.confirm('Terapkan perubahan ini pada pesanan?',label,label)) return;
          }
          await advance(order.id,operation);
        }}>{label}</button>)}</>;
  }

  async function updateOrderStatus(orderId: string, newStatus: string) {
    const { error } = await supabase
      .from('orders')
      .update({ status: newStatus })
      .eq('id', orderId);

    if (error) {
      void feedback.alert('Muat ulang pesanan dan coba lagi.', 'Status gagal diperbarui');
    } else {
      fetchOrders();
    }
  }

  const statusOptions = activeMainTab === 'all' ? allStatusOptions : allStatusOptions.slice(0, 1);

  const counts = useMemo(() => {
    const totals: Record<MainTab, number> = { all: orders.length, new: 0, processing: 0, shipping: 0, completed: 0, issues: 0 };
    for (const order of orders) {
      const stage = orderStage(order);
      if (stage) totals[stage.id]++;
    }
    return totals;
  }, [orders]);

  // Main Filter Logic
  const filteredOrders = useMemo(() => {
    return orders.filter(o => {
      const stage = orderStage(o);
      if (activeMainTab !== 'all' && stage?.id !== activeMainTab) return false;
      if (activeMainTab === 'all' && activeSubTab !== 'all') {
        const selected = allStatusOptions.find(option => option.id === activeSubTab);
        if (selected?.statuses ? !selected.statuses.includes(o.status) : activeSubTab !== stage?.id) return false;
      }

      // 3. Search Query Filter
      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase();
        if (searchCategory === 'id') {
          if (!o.id.toLowerCase().includes(q)) return false;
        } else if (searchCategory === 'customer') {
          if (!o.customer_name?.toLowerCase().includes(q) && !o.customer_phone?.toLowerCase().includes(q)) return false;
        } else if (searchCategory === 'product') {
          const matchItem = o.order_items?.some((item: any) => item.product_name?.toLowerCase().includes(q));
          if (!matchItem) return false;
        }
      }

      // 4. Date Filter
      if (dateFilter !== 'all') {
        const orderDate = new Date(o.created_at).getTime();
        const now = Date.now();
        if (dateFilter === 'today') {
          const todayStart = new Date().setHours(0, 0, 0, 0);
          if (orderDate < todayStart) return false;
        } else if (dateFilter === '7days') {
          if (now - orderDate > 7 * 24 * 60 * 60 * 1000) return false;
        } else if (dateFilter === '30days') {
          if (now - orderDate > 30 * 24 * 60 * 60 * 1000) return false;
        }
      }

      return true;
    }).sort((a, b) => {
      // 5. Sorting
      if (sortBy === 'newest') return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      if (sortBy === 'oldest') return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      if (sortBy === 'highest') return (b.total_amount || 0) - (a.total_amount || 0);
      if (sortBy === 'lowest') return (a.total_amount || 0) - (b.total_amount || 0);
      return 0;
    });
  }, [orders, activeMainTab, activeSubTab, searchCategory, searchQuery, dateFilter, sortBy]);

  const resetFilters = () => {
    setSearchQuery('');
    setSearchCategory('id');
    setDateFilter('all');
    setSortBy('newest');
    setActiveSubTab('all');
  };

  // Contextual dropdown choices according to user specification with rollback capability
  const getContextualOptions = (currentStatus: string) => {
    const st = currentStatus || 'Diproses';

    if (['Belum Diproses', 'Pesanan Baru'].includes(st)) {
      return [
        { value: 'Belum Diproses', label: 'Belum Diproses' },
        { value: 'Diproses', label: 'Diproses' },
        { value: 'Dibatalkan', label: 'Dibatalkan' }
      ];
    }
    if (st === 'Diproses') {
      return [
        { value: 'Diproses', label: 'Diproses' },
        { value: 'Siap Pickup', label: 'Siap Pickup' },
        { value: 'Dikirim', label: 'Serahkan ke Kurir (Dikirim)' },
        { value: 'Belum Diproses', label: '↩ Kembali ke Belum Diproses' },
        { value: 'Dibatalkan', label: 'Dibatalkan' }
      ];
    }
    if (st === 'Siap Pickup') {
      return [
        { value: 'Siap Pickup', label: 'Siap Pickup' },
        { value: 'Diterima Ekspedisi', label: 'Diterima Ekspedisi' },
        { value: 'Gagal Pickup', label: 'Gagal Pickup' },
        { value: 'Diproses', label: '↩ Kembali ke Diproses' },
        { value: 'Dibatalkan', label: 'Dibatalkan' }
      ];
    }
    if (st === 'Gagal Pickup') {
      return [
        { value: 'Gagal Pickup', label: 'Gagal Pickup' },
        { value: 'Siap Pickup', label: 'Siap Pickup (Coba Ulang)' },
        { value: 'Diproses', label: '↩ Kembali ke Diproses' },
        { value: 'Dibatalkan', label: 'Dibatalkan' }
      ];
    }
    if (['Diterima Ekspedisi', 'Dikirim'].includes(st)) {
      return [
        { value: st, label: st },
        { value: 'Dalam Pengiriman', label: 'Dalam Pengiriman' },
        { value: 'Siap Pickup', label: '↩ Kembali ke Siap Pickup' },
        { value: 'Dibatalkan', label: 'Dibatalkan' }
      ];
    }
    if (st === 'Dalam Pengiriman') {
      return [
        { value: 'Dalam Pengiriman', label: 'Dalam Pengiriman' },
        { value: 'Tiba di Tujuan', label: 'Tiba di Tujuan' },
        { value: 'Pengiriman Gagal', label: 'Pengiriman Gagal' },
        { value: 'Diterima Ekspedisi', label: '↩ Kembali ke Diterima Ekspedisi' },
        { value: 'Dibatalkan', label: 'Dibatalkan' }
      ];
    }
    if (st === 'Tiba di Tujuan') {
      return [
        { value: 'Tiba di Tujuan', label: 'Tiba di Tujuan' },
        { value: 'Selesai', label: 'Pesanan Selesai' },
        { value: 'Komplain / Retur', label: 'Komplain / Retur' },
        { value: 'Dalam Pengiriman', label: '↩ Kembali ke Dalam Pengiriman' }
      ];
    }
    if (st === 'Selesai') {
      return [
        { value: 'Selesai', label: 'Pesanan Selesai' },
        { value: 'Tiba di Tujuan', label: '↩ Kembali ke Tiba di Tujuan' },
        { value: 'Komplain / Retur', label: 'Komplain / Retur' }
      ];
    }
    if (st === 'Pengiriman Gagal') {
      return [
        { value: 'Pengiriman Gagal', label: 'Pengiriman Gagal' },
        { value: 'Dalam Pengiriman', label: 'Dalam Pengiriman (Kirim ulang)' },
        { value: 'Diterima Ekspedisi', label: '↩ Kembali ke Diterima Ekspedisi' },
        { value: 'Dibatalkan', label: 'Dibatalkan' }
      ];
    }
    if (['Komplain / Retur', 'Komplain', 'Retur'].includes(st)) {
      return [
        { value: st, label: st },
        { value: 'Tiba di Tujuan', label: '↩ Kembali ke Tiba di Tujuan' },
        { value: 'Dikembalikan', label: 'Pesanan Dikembalikan' }
      ];
    }
    if (st === 'Dibatalkan') {
      return [
        { value: 'Dibatalkan', label: 'Dibatalkan' },
        { value: 'Diproses', label: 'Diproses (Pemulihan)' }
      ];
    }
    if (st === 'Dikembalikan') {
      return [
        { value: 'Dikembalikan', label: 'Pesanan Dikembalikan' },
        { value: 'Diproses', label: 'Diproses (Penggantian)' }
      ];
    }

    return [
      { value: st, label: st },
      { value: 'Diproses', label: 'Diproses' },
      { value: 'Dibatalkan', label: 'Dibatalkan' }
    ];
  };

  if (loading) {
    return (
      <div className="p-8 h-full flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-primary-light border-t-primary rounded-full animate-spin"></div>
      </div>
    );
  }

  return (
    <div className="owner-page owner-orders space-y-4 pb-12">
      <header className="owner-list-heading">
        <div><h1>Pesanan</h1><p className="owner-subtitle">Kelola dan pantau pesanan toko.</p></div>
        <button type="button" className="owner-control catalog-filter-mobile" onClick={openFilters}><SlidersHorizontal size={16} />Filter</button>
      </header>

      <div className="owner-list-toolbar orders-toolbar">
        <div className="owner-list-tabs" role="group" aria-label="Kelompok pesanan">
          {([
            ['all', 'Semua'], ...orderWorkflow.map(stage => [stage.id, stage.label] as const),
          ] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={activeMainTab === id}
            onClick={() => setSearchParams(previous => {
              const next = new URLSearchParams(previous);
              if (id === 'all') next.delete('tab'); else next.set('tab', id);
              return next;
            })}>
            {label}{counts[id] > 0 && <span>{counts[id]}</span>}
          </button>)}
        </div>
        <div className="owner-list-filter-row">
          <label className="owner-search"><Search size={16} />
            <input type="search" value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
              aria-label={"Cari " + searchFields[searchCategory].toLowerCase()} placeholder={"Cari " + searchFields[searchCategory].toLowerCase()} />
          </label>
          <div className="catalog-filter-wide owner-list-actions">
            <OwnerSelect className="owner-control" value={dateFilter} onChange={e => setDateFilter(e.target.value as typeof dateFilter)} aria-label="Tanggal pesanan">
              {Object.entries(orderDates).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </OwnerSelect>
            <OwnerSelect className="owner-control" value={sortBy} onChange={e => setSortBy(e.target.value as typeof sortBy)} aria-label="Urutkan pesanan">
              {Object.entries(orderSorts).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </OwnerSelect>
            <button type="button" className="owner-control" onClick={openFilters}><SlidersHorizontal size={16} />Filter lanjutan</button>
          </div>
        </div>
      </div>
      <div className="owner-list-meta items-center">
        <span>{filteredOrders.length} dari {orders.length} pesanan</span>
        {(searchQuery || searchCategory !== "id" || dateFilter !== "all" || sortBy !== "newest" || activeSubTab !== "all") &&
          <button type="button" className="owner-control" onClick={resetFilters}>Reset filter</button>}
      </div>
      {/* 4. Orders List View */}
      <div className="space-y-4">
        {filteredOrders.length === 0 ? (
          <div className="owner-empty">
            <span className="owner-empty-icon"><Package size={19} /></span>
            <h2>Pesanan tidak ditemukan</h2>
            <p>Coba kata kunci lain atau reset filter.</p>
            <button type="button" className="owner-control owner-control-primary" onClick={resetFilters}>Reset filter</button>
          </div>
        ) : (
          filteredOrders.map(order => {
            const currentSt = order.status || 'Status belum tersedia';
            const stage = orderStage(order);
            const availableOptions = getContextualOptions(currentSt);

            return (
              <div key={order.id} className="order-list-card">
                {/* Top Order Card Bar */}
                <div className="bg-gray-50 px-5 py-3 border-b border-gray-200 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-medium text-gray-900 ">ID: #{order.id.slice(0, 8).toUpperCase()}</span>
                    <span className="text-gray-400">•</span>
                    <span className="text-gray-500">{new Date(order.created_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                    <span className="text-gray-400">•</span>
                    <span className="flex items-center gap-1 font-normal text-gray-700"><User size={13} /> {order.customer_name}</span>
                    {order.is_simulation && <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">Simulasi</span>}
                    <span className="text-gray-400">•</span>
                    <span className="flex items-center gap-1 font-normal text-gray-600"><Phone size={13} /> {order.customer_phone}</span>
                  </div>

                  {/* Status Badge */}
                  <div className="flex items-center gap-2">
                    <span className="owner-status" data-tone={stage?.tone ?? (currentSt === 'Dibatalkan' ? 'rose' : undefined)}>
                      {stage?.label ?? currentSt}
                    </span>
                  </div>
                </div>

                {/* Order Card Content */}
                <div className="p-5">
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                    {/* Left: Items list */}
                    <div className="lg:col-span-7 space-y-3">
                      {order.order_items?.map((item: any) => (
                        <div key={item.id} className="flex items-center gap-3 bg-gray-50/50 p-2.5 rounded-lg border border-gray-100">
                          <div className="w-14 h-14 bg-white rounded border border-gray-200 flex-shrink-0 overflow-hidden">
                            <img src={item.product_image} alt={item.product_name} className="w-full h-full object-cover" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="font-medium text-gray-900 text-xs truncate">{item.product_name}</p>
                            <p className="text-[11px] text-gray-500 mt-0.5">Ukuran: {item.size} | Model: {item.outsole_model || 'Standard'}</p>
                            <p className="text-xs font-normal text-gray-700 mt-1">{item.quantity}x <span className="">Rp {item.price?.toLocaleString('id-ID')}</span></p>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Middle: Address & Summary */}
                    <div className="lg:col-span-3 text-xs border-t lg:border-t-0 lg:border-l lg:border-r border-gray-100 pt-3 lg:pt-0 px-0 lg:px-4 space-y-2">
                      <div>
                        <span className="text-gray-400 font-normal">Alamat Pengiriman:</span>
                        <p className="text-gray-800 font-normal line-clamp-2 mt-0.5">{order.customer_address || 'Tidak ada alamat'}</p>
                      </div>
                      <div className="pt-2 border-t border-gray-100">
                        <span className="text-gray-400 font-normal">Total Tagihan:</span>
                        <p className="text-xs font-medium text-primary  mt-0.5">Rp {order.total_amount?.toLocaleString('id-ID')}</p>
                      </div>
                    </div>

                    {/* Right: Quick Action Buttons & Status Changer */}
                    <div className="lg:col-span-2 flex flex-col gap-2 justify-center border-t lg:border-t-0 border-gray-100 pt-3 lg:pt-0">
                      {usesBallqishSchema ? orderActions(order) : <>
                      {/* Contextual Quick Action Button */}
                      {['Belum Diproses', 'Pesanan Baru'].includes(currentSt) && (
                        <button
                          onClick={() => updateOrderStatus(order.id, 'Diproses')}
                          className="owner-control owner-control-primary w-full"
                        >
                          <CheckCircle2 size={13} /> Proses pesanan
                        </button>
                      )}

                      {currentSt === 'Diproses' && (
                        <button
                          onClick={() => updateOrderStatus(order.id, 'Siap Pickup')}
                          className="owner-control owner-control-primary w-full"
                        >
                          <Truck size={13} /> Siap Pickup
                        </button>
                      )}

                      {currentSt === 'Siap Pickup' && (
                        <button
                          onClick={() => updateOrderStatus(order.id, 'Diterima Ekspedisi')}
                          className="owner-control owner-control-primary w-full"
                        >
                          <Truck size={13} /> Serahkan Ekspedisi
                        </button>
                      )}

                      {currentSt === 'Gagal Pickup' && (
                        <button
                          onClick={() => updateOrderStatus(order.id, 'Siap Pickup')}
                          className="owner-control owner-control-primary w-full"
                        >
                          <RefreshCw size={13} /> Coba pickup lagi
                        </button>
                      )}

                      {['Diterima Ekspedisi', 'Dikirim'].includes(currentSt) && (
                        <button
                          onClick={() => updateOrderStatus(order.id, 'Dalam Pengiriman')}
                          className="owner-control owner-control-primary w-full"
                        >
                          <Truck size={13} /> Dalam Pengiriman
                        </button>
                      )}

                      {currentSt === 'Dalam Pengiriman' && (
                        <button
                          onClick={() => updateOrderStatus(order.id, 'Tiba di Tujuan')}
                          className="owner-control owner-control-primary w-full"
                        >
                          <CheckCircle2 size={13} /> Tiba di Tujuan
                        </button>
                      )}

                      {currentSt === 'Tiba di Tujuan' && (
                        <button
                          onClick={() => updateOrderStatus(order.id, 'Selesai')}
                          className="owner-control owner-control-primary w-full"
                        >
                          <CheckCircle2 size={13} /> Konfirmasi selesai
                        </button>
                      )}

                      {currentSt === 'Pengiriman Gagal' && (
                        <button
                          onClick={() => updateOrderStatus(order.id, 'Dalam Pengiriman')}
                          className="owner-control owner-control-primary w-full"
                        >
                          <RefreshCw size={13} /> Kirim Ulang
                        </button>
                      )}

                      {['Komplain / Retur', 'Komplain', 'Retur'].includes(currentSt) && (
                        <button
                          onClick={() => updateOrderStatus(order.id, 'Dikembalikan')}
                          className="owner-control owner-control-primary w-full"
                        >
                          <RotateCcw size={13} /> Proses pengembalian
                        </button>
                      )}

                      {/* Manual Contextual Status Override Select */}
                      <div className="w-full">
                        <label className="block text-[11px] font-medium text-gray-500 mb-1">
                          Ubah status
                        </label>
                        <div className="relative">
                          <OwnerSelect
                            value={currentSt}
                            onChange={(e) => updateOrderStatus(order.id, e.target.value)}
                            aria-label={"Ubah status pesanan " + order.id.slice(0, 8).toUpperCase()}
                            className="owner-control w-full"
                          >
                            {availableOptions.map(opt => (
                              <option key={opt.value} value={opt.value}>{opt.label}</option>
                            ))}
                          </OwnerSelect>
                        </div>
                      </div>
                      </>}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
      {feedback.dialog}
      {trackingOrder && <OwnerDialog title="Masukkan resi J&T" onClose={() => setTrackingOrder(null)}>
        <form onSubmit={event => { event.preventDefault(); void advance(trackingOrder,'dispatch',tracking.trim()); }} className="space-y-3">
          <label className="block">Nomor resi J&T
            <input className="owner-control w-full" required maxLength={80} value={tracking} onChange={event => setTracking(event.target.value)} />
          </label>
          <button className="owner-control owner-control-primary" disabled={!tracking.trim() || Boolean(transition)}>Simpan resi dan tandai dikirim</button>
        </form>
      </OwnerDialog>}
      {filterDraft && <OwnerDialog title="Filter pesanan" onClose={() => setFilterDraft(null)}>
        <div className="owner-filter-fields">
          <label>Cari berdasarkan<OwnerSelect aria-label="Cari berdasarkan" value={filterDraft.search} onChange={e => setFilterDraft({ ...filterDraft, search: e.target.value as typeof searchCategory })}>
            {Object.entries(searchFields).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </OwnerSelect></label>
          <label>Status<OwnerSelect aria-label="Status pesanan" value={filterDraft.status} onChange={e => setFilterDraft({ ...filterDraft, status: e.target.value })}>
            {statusOptions.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
          </OwnerSelect></label>
          <label>Tanggal<OwnerSelect aria-label="Tanggal pesanan" value={filterDraft.date} onChange={e => setFilterDraft({ ...filterDraft, date: e.target.value as typeof dateFilter })}>
            {Object.entries(orderDates).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </OwnerSelect></label>
          <label>Urutkan<OwnerSelect aria-label="Urutkan pesanan" value={filterDraft.sort} onChange={e => setFilterDraft({ ...filterDraft, sort: e.target.value as typeof sortBy })}>
            {Object.entries(orderSorts).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </OwnerSelect></label>
        </div>
        <footer className="owner-dialog-actions">
          <button type="button" className="owner-control" onClick={() => setFilterDraft({ search: "id", date: "all", sort: "newest", status: "all" })}>Reset</button>
          <button type="button" className="owner-control owner-control-primary" onClick={() => {
            setSearchCategory(filterDraft.search); setDateFilter(filterDraft.date); setSortBy(filterDraft.sort);
            setActiveSubTab(filterDraft.status); setFilterDraft(null);
          }}>Terapkan</button>
        </footer>
      </OwnerDialog>}
    </div>
  );
}

