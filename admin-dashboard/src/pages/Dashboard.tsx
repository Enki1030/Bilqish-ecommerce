import { useState, useEffect, useMemo } from 'react';
import { supabase } from '../lib/supabase';
import { 
  ShoppingBag, 
  Package, 
  Clock, 
  CheckCircle2, 
  ChevronRight, 
  ArrowUpRight,
  TrendingUp,
  FileSpreadsheet,
  Bell,
  AlertCircle
} from 'lucide-react';

export default function Dashboard() {
  const [orders, setOrders] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  
  // Period toggles
  const [revenuePeriod, setRevenuePeriod] = useState<'week' | 'month' | 'year'>('month');
  const [trendComparison, setTrendComparison] = useState<'7days' | '30days'>('7days');
  const [activeTrendTab, setActiveTrendTab] = useState<'orders' | 'items' | 'cancelled' | 'revenue'>('orders');

  useEffect(() => {
    fetchDashboardData();
  }, []);

  const fetchDashboardData = async () => {
    setLoading(true);
    const { data: ordersData } = await supabase
      .from('orders')
      .select('*, order_items(*)')
      .order('created_at', { ascending: false });

    const { data: productsData } = await supabase
      .from('products')
      .select('*');

    setOrders(ordersData || []);
    setProducts(productsData || []);
    setLoading(false);
  };

  // Ultra-Lightweight Native Multi-Sheet Excel Export (Zero External Packages)
  const handleExportNativeExcel = async () => {
    setExporting(true);
    try {
      const { data: productsData } = await supabase.from('products').select('*');

      const periodLabel = revenuePeriod === 'week' ? 'Mingguan' : revenuePeriod === 'month' ? 'Bulanan' : 'Tahunan';
      const periodText = revenuePeriod === 'week' ? 'Mingguan (7 Hari Terakhir)' : revenuePeriod === 'month' ? 'Bulanan (30 Hari Terakhir)' : 'Tahunan (365 Hari Terakhir)';
      const dateStr = new Date().toISOString().split('T')[0];
      const generatedAt = new Date().toLocaleString('id-ID');

      const escapeXml = (str: any) => {
        if (str === null || str === undefined) return '';
        return String(str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&apos;');
      };

      const makeRow = (cells: (string | number)[]) => {
        return `<Row>${cells.map(c => typeof c === 'number' ? `<Cell><Data ss:Type="Number">${c}</Data></Cell>` : `<Cell><Data ss:Type="String">${escapeXml(c)}</Data></Cell>`).join('')}</Row>`;
      };

      // Filter Orders based on period
      let filteredOrders = orders.filter(o => o.status !== 'Dibatalkan');
      const limitDays = revenuePeriod === 'week' ? 7 : revenuePeriod === 'month' ? 30 : 365;
      const limitMs = limitDays * 24 * 60 * 60 * 1000;
      filteredOrders = filteredOrders.filter(o => (Date.now() - new Date(o.created_at || Date.now()).getTime()) <= limitMs);

      const totalRevenue = stats.revenue || 0;
      const totalOrdersCount = filteredOrders.length;
      const avgOrderValue = totalOrdersCount > 0 ? Math.round(totalRevenue / totalOrdersCount) : 0;
      const estCOGS = Math.round(totalRevenue * 0.55);
      const estGrossProfit = totalRevenue - estCOGS;
      const estGrossMargin = totalRevenue > 0 ? Math.round((estGrossProfit / totalRevenue) * 100) : 0;

      // SHEET 1: Ringkasan Omzet & Keuangan
      const sheet1Rows = [
        makeRow(['LAPORAN KEUANGAN & OMZET EKSEKUTIF BALLQISH']),
        makeRow(['Periode Laporan', periodText]),
        makeRow(['Tanggal Cetak', generatedAt]),
        makeRow(['']),
        makeRow(['Indikator Keuangan', 'Nilai (IDR / Satuan)', 'Catatan Analisis']),
        makeRow(['Total Omzet Kotor (Gross Sales)', totalRevenue, `Akumulasi transaksi selesai periode ${periodLabel.toLowerCase()}`]),
        makeRow(['Estimasi HPP (COGS ~55%)', estCOGS, 'Standar modal bahan kulit sintetis, sol, pengerjaan']),
        makeRow(['Estimasi Laba Kotor (Gross Profit)', estGrossProfit, 'Laba kotor sebelum operasional & pemasaran']),
        makeRow(['Gross Profit Margin (%)', `${estGrossMargin}%`, 'Persentase margin kotor rata-rata toko']),
        makeRow(['Total Pesanan Berhasil', totalOrdersCount, 'Pesanan valid non-batal']),
        makeRow(['Rata-Rata Nilai Pesanan (AOV)', avgOrderValue, 'Rata-rata belanja per transaksi pelanggan'])
      ].join('');

      // SHEET 2: Performa & Profit Produk
      const productSalesMap: Record<string, { name: string; qty: number; price: number; costPrice: number }> = {};
      filteredOrders.forEach(o => {
        (o.order_items || []).forEach((item: any) => {
          const pId = item.product_id || item.product_name;
          const matchProd = (productsData || []).find(p => p.id === pId || p.name === item.product_name);
          const price = Number(item.price) || (matchProd ? Number(matchProd.price) : 85000);
          const cPrice = matchProd && Number(matchProd.cost_price) > 0 ? Number(matchProd.cost_price) : Math.round(price * 0.55);

          if (!productSalesMap[pId]) {
            productSalesMap[pId] = {
              name: item.product_name || (matchProd ? matchProd.name : 'Sepatu Pantofel'),
              qty: 0,
              price: price,
              costPrice: cPrice
            };
          }
          productSalesMap[pId].qty += Number(item.quantity) || 1;
        });
      });

      const productProfitList = Object.values(productSalesMap).map(p => {
        const rev = p.qty * p.price;
        const totalCost = p.qty * p.costPrice;
        const profit = rev - totalCost;
        const margin = rev > 0 ? Math.round((profit / rev) * 100) : 0;
        return {
          name: p.name,
          qtySold: p.qty,
          price: p.price,
          estUnitCOGS: p.costPrice,
          estUnitProfit: p.price - p.costPrice,
          revenue: rev,
          totalProfit: profit,
          marginPercent: margin
        };
      }).sort((a, b) => b.revenue - a.revenue);

      const sheet2Rows = [
        makeRow(['Peringkat', 'Nama Model Sepatu', 'Unit Terjual (Pcs)', 'Harga Satuan (Rp)', 'Estimasi HPP/Pcs (Rp)', 'Estimasi Laba/Pcs (Rp)', 'Total Omzet (Rp)', 'Total Laba (Rp)', 'Margin (%)']),
        ...productProfitList.map((p, idx) => makeRow([
          `#${idx + 1}`,
          p.name,
          p.qtySold,
          p.price,
          p.estUnitCOGS,
          p.estUnitProfit,
          p.revenue,
          p.totalProfit,
          `${p.marginPercent}%`
        ]))
      ].join('');

      // SHEET 3: Transaksi Penjualan Detail
      const sheet3Rows = [
        makeRow(['ID Pesanan', 'Tanggal Transaksi', 'Nama Pelanggan', 'No. Telepon', 'Item Sepatu & Size', 'Total Bayar (Rp)', 'Status Pembayaran', 'Status Pengiriman']),
        ...filteredOrders.map(o => {
          const items = Array.isArray(o.order_items) ? o.order_items : (o.order_items ? [o.order_items] : []);
          const itemDesc = items.map((i: any) => `${i.product_name || 'Sepatu'} (Sz ${i.size || '39'}) x${i.quantity || 1}`).join('; ') || 'Sepatu Pantofel';
          return makeRow([
            o.id,
            new Date(o.created_at || Date.now()).toLocaleDateString('id-ID'),
            o.customer_name || 'Pelanggan Toko',
            o.customer_phone || '-',
            itemDesc,
            Number(o.total_amount) || 0,
            o.payment_status || 'Lunas',
            o.status || 'Diproses'
          ]);
        })
      ].join('');

      const xmlContent = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:html="http://www.w3.org/TR/REC-html40">
 <Worksheet ss:Name="Ringkasan Omzet & Keuangan">
  <Table>${sheet1Rows}</Table>
 </Worksheet>
 <Worksheet ss:Name="Performa & Profit Produk">
  <Table>${sheet2Rows}</Table>
 </Worksheet>
 <Worksheet ss:Name="Detail Transaksi Penjualan">
  <Table>${sheet3Rows}</Table>
 </Worksheet>
</Workbook>`;

      const blob = new Blob([xmlContent], { type: 'application/vnd.ms-excel' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Ballqish_Executive_Report_${dateStr}.xls`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (e: any) {
      console.error('Export Error:', e);
      alert('Gagal mendownload laporan Excel: ' + e.message);
    } finally {
      setExporting(false);
    }
  };

  // Top Executive Stat Calculations
  const stats = useMemo(() => {
    const now = Date.now();
    const oneDay = 24 * 60 * 60 * 1000;

    // Status 1: Pesanan Aktif
    const activeOrders = orders.filter(o => {
      const st = o.status || 'Diproses';
      return ['Diproses', 'Siap Pickup', 'Gagal Pickup', 'Dikirim', 'Diterima Ekspedisi', 'Dalam Pengiriman', 'Tiba di Tujuan'].includes(st);
    });

    // Status 2: Pesanan Baru
    const newOrders = orders.filter(o => {
      const st = o.status || 'Diproses';
      return ['Pesanan Baru', 'Belum Diproses'].includes(st);
    });

    // Status 3: Komplain Pelanggan & Retur
    const complaintOrders = orders.filter(o => ['Komplain / Retur', 'Komplain', 'Retur', 'Dikembalikan'].includes(o.status));

    // Status 4: Pengiriman Gagal / Masalah
    const failedShipmentOrders = orders.filter(o => ['Pengiriman Gagal', 'Gagal Pickup', 'Terkendala'].includes(o.status));

    // Revenue Summary & Dynamic Previous Period Comparison
    let limitDays = 30;
    if (revenuePeriod === 'week') limitDays = 7;
    if (revenuePeriod === 'month') limitDays = 30;
    if (revenuePeriod === 'year') limitDays = 365;

    const limitMs = limitDays * oneDay;

    // Current Period Revenue
    const currentRevenueOrders = orders.filter(o => {
      if (o.status === 'Dibatalkan') return false;
      const diff = now - new Date(o.created_at).getTime();
      return diff <= limitMs;
    });
    const totalRevenue = currentRevenueOrders.reduce((sum, o) => sum + (o.total_amount || 0), 0);

    // Previous Period Revenue
    const previousRevenueOrders = orders.filter(o => {
      if (o.status === 'Dibatalkan') return false;
      const diff = now - new Date(o.created_at).getTime();
      return diff > limitMs && diff <= (limitMs * 2);
    });
    const previousRevenue = previousRevenueOrders.reduce((sum, o) => sum + (o.total_amount || 0), 0);

    // Comparison Difference & Percentage Growth
    const revenueDiff = totalRevenue - previousRevenue;
    const revenueGrowthPercent = previousRevenue === 0 
      ? (totalRevenue > 0 ? 100 : 0) 
      : Math.round((revenueDiff / previousRevenue) * 100);

    // Top 3 Selling Shoe Models
    const modelSalesCount: Record<string, { name: string; count: number; price: number; img: string }> = {};
    orders.forEach(o => {
      if (o.status === 'Dibatalkan') return;
      o.order_items?.forEach((item: any) => {
        const name = item.product_name || 'Sepatu Pantofel';
        if (!modelSalesCount[name]) {
          modelSalesCount[name] = { name, count: 0, price: item.price || 85000, img: item.product_image };
        }
        modelSalesCount[name].count += item.quantity || 1;
      });
    });
    const sortedModels = Object.values(modelSalesCount).sort((a, b) => b.count - a.count);
    const top3Selling = sortedModels.slice(0, 3);

    return {
      activeOrdersCount: activeOrders.length,
      newOrdersCount: newOrders.length,
      complaintCount: complaintOrders.length,
      failedShipmentCount: failedShipmentOrders.length,
      revenue: totalRevenue,
      previousRevenue,
      revenueDiff,
      revenueGrowthPercent,
      top3Selling
    };
  }, [orders, revenuePeriod]);

  // Trend Pembelian Calculations
  const trendMetrics = useMemo(() => {
    const now = Date.now();
    const daysLimit = trendComparison === '7days' ? 7 : 30;
    const limitMs = daysLimit * 24 * 60 * 60 * 1000;

    const currentPeriodOrders = orders.filter(o => (now - new Date(o.created_at).getTime()) <= limitMs);
    const previousPeriodOrders = orders.filter(o => {
      const diff = now - new Date(o.created_at).getTime();
      return diff > limitMs && diff <= (limitMs * 2);
    });

    const totalOrdersCurr = currentPeriodOrders.length;
    const totalOrdersPrev = previousPeriodOrders.length;
    const ordersGrowth = totalOrdersPrev === 0 ? 100 : Math.round(((totalOrdersCurr - totalOrdersPrev) / totalOrdersPrev) * 100);

    const itemsCurr = currentPeriodOrders.reduce((s, o) => s + (o.order_items?.reduce((is: number, i: any) => is + (i.quantity || 1), 0) || 1), 0);
    const itemsPrev = previousPeriodOrders.reduce((s, o) => s + (o.order_items?.reduce((is: number, i: any) => is + (i.quantity || 1), 0) || 1), 0);
    const itemsGrowth = itemsPrev === 0 ? 100 : Math.round(((itemsCurr - itemsPrev) / itemsPrev) * 100);

    const cancelledCurr = currentPeriodOrders.filter(o => o.status === 'Dibatalkan').length;
    const cancelledPrev = previousPeriodOrders.filter(o => o.status === 'Dibatalkan').length;
    const cancelledGrowth = cancelledPrev === 0 ? 0 : Math.round(((cancelledCurr - cancelledPrev) / cancelledPrev) * 100);

    const revCurr = currentPeriodOrders.filter(o => o.status !== 'Dibatalkan').reduce((s, o) => s + (o.total_amount || 0), 0);
    const revPrev = previousPeriodOrders.filter(o => o.status !== 'Dibatalkan').reduce((s, o) => s + (o.total_amount || 0), 0);
    const revGrowth = revPrev === 0 ? 100 : Math.round(((revCurr - revPrev) / revPrev) * 100);

    return {
      orders: { count: totalOrdersCurr, growth: ordersGrowth },
      items: { count: itemsCurr, growth: itemsGrowth },
      cancelled: { count: cancelledCurr, growth: cancelledGrowth },
      revenue: { count: revCurr, growth: revGrowth }
    };
  }, [orders, trendComparison]);

  // Daily Chart Data Generator for Trend Pembelian
  const chartDailyData = useMemo(() => {
    const daysLimit = trendComparison === '7days' ? 7 : 14;
    const result = [];
    const now = new Date();

    for (let i = daysLimit - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(now.getDate() - i);
      const dateStr = d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
      const dayStart = new Date(d.setHours(0, 0, 0, 0)).getTime();
      const dayEnd = new Date(d.setHours(23, 59, 59, 999)).getTime();

      const dayOrders = orders.filter(o => {
        const t = new Date(o.created_at).getTime();
        return t >= dayStart && t <= dayEnd;
      });

      const orderCount = dayOrders.length;
      const itemsCount = dayOrders.reduce((s, o) => s + (o.order_items?.reduce((is: number, item: any) => is + (item.quantity || 1), 0) || 1), 0);
      const cancelledCount = dayOrders.filter(o => o.status === 'Dibatalkan').length;
      const revTotal = dayOrders.filter(o => o.status !== 'Dibatalkan').reduce((s, o) => s + (o.total_amount || 0), 0);

      result.push({
        date: dateStr,
        orders: orderCount,
        items: itemsCount,
        cancelled: cancelledCount,
        revenue: revTotal
      });
    }

    const maxVal = Math.max(...result.map(r => 
      activeTrendTab === 'orders' ? r.orders :
      activeTrendTab === 'items' ? r.items :
      activeTrendTab === 'cancelled' ? r.cancelled :
      r.revenue
    ), 1);

    return { data: result, maxVal };
  }, [orders, trendComparison, activeTrendTab]);

  // Operational metrics
  const completedOrdersCount = useMemo(() => {
    return orders.filter(o => o.status === 'Selesai').length;
  }, [orders]);

  const successRate = useMemo(() => {
    if (orders.length === 0) return 100;
    const nonCancelled = orders.filter(o => o.status !== 'Dibatalkan').length;
    return Math.round((nonCancelled / orders.length) * 100);
  }, [orders]);

  if (loading) {
    return (
      <div className="min-h-[400px] flex flex-col items-center justify-center text-slate-500 gap-3">
        <div className="w-8 h-8 border-2 border-slate-300 border-t-[#5c1616] rounded-full animate-spin"></div>
        <p className="text-xs font-medium tracking-wide">Memuat analitik toko...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-[1400px] mx-auto font-sans pb-16 px-1 sm:px-2">
      {/* 1. Header Bar: Minimal & Elegant */}
      <header className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-5 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Ringkasan Eksekutif
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Pantau arus omzet, pesanan berjalan, dan metrik operasional toko Ballqish secara riil.
          </p>
        </div>

        <div className="flex items-center gap-2.5 w-full sm:w-auto">
          <button
            onClick={handleExportNativeExcel}
            disabled={exporting}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 bg-[#5c1616] hover:bg-[#4a1212] text-white text-xs font-semibold px-4 py-2.5 rounded-xl transition-all shadow-xs cursor-pointer disabled:opacity-50"
            title="Download Laporan Eksekutif Multi-Sheet Excel"
          >
            <FileSpreadsheet size={15} />
            <span>{exporting ? 'Menyiapkan...' : 'Ekspor Laporan (.xlsx)'}</span>
          </button>

          <a
            href="/notifications"
            className="w-10 h-10 bg-white border border-slate-200 hover:border-[#5c1616] text-slate-700 hover:text-[#5c1616] rounded-xl flex items-center justify-center relative transition-all shadow-xs cursor-pointer shrink-0"
            title="Pusat Notifikasi"
          >
            <Bell size={17} />
            {stats.newOrdersCount > 0 && (
              <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-white"></span>
            )}
          </a>
        </div>
      </header>

      {/* 2. Primary KPI Row: Revenue Card + Top Selling Preview */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Revenue Card (7 Cols) */}
        <div className="lg:col-span-7 bg-white p-6 sm:p-7 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div className="flex justify-between items-center gap-3">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 block">Total Omzet</span>
              <p className="text-sm font-medium text-slate-600 mt-0.5">Penjualan Bersih (Non-Batal)</p>
            </div>
            
            {/* Period Segmented Control */}
            <div className="inline-flex p-1 bg-slate-100 rounded-xl text-xs font-medium text-slate-600">
              <button 
                onClick={() => setRevenuePeriod('week')}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${revenuePeriod === 'week' ? 'bg-white text-slate-900 font-semibold shadow-xs' : 'hover:text-slate-900'}`}
              >
                7 Hari
              </button>
              <button 
                onClick={() => setRevenuePeriod('month')}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${revenuePeriod === 'month' ? 'bg-white text-slate-900 font-semibold shadow-xs' : 'hover:text-slate-900'}`}
              >
                30 Hari
              </button>
              <button 
                onClick={() => setRevenuePeriod('year')}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${revenuePeriod === 'year' ? 'bg-white text-slate-900 font-semibold shadow-xs' : 'hover:text-slate-900'}`}
              >
                1 Tahun
              </button>
            </div>
          </div>

          <div className="my-6 space-y-2">
            <div className="flex flex-wrap items-baseline gap-3">
              <span className="text-4xl sm:text-5xl font-medium text-slate-900 tracking-tight font-sans">
                Rp {stats.revenue.toLocaleString('id-ID')}
              </span>

              {/* Dynamic Comparison Badge */}
              <span className={`text-xs font-semibold px-2.5 py-1 rounded-full border inline-flex items-center gap-1 ${
                stats.revenueDiff >= 0 
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200' 
                  : 'bg-rose-50 text-rose-700 border-rose-200'
              }`}>
                {stats.revenueDiff >= 0 ? '+' : ''}{stats.revenueGrowthPercent}%
              </span>
            </div>

            <p className="text-xs text-slate-500">
              Periode sebelumnya: <span className="font-medium text-slate-700">Rp {stats.previousRevenue.toLocaleString('id-ID')}</span>
              {stats.revenueDiff !== 0 && (
                <span className="ml-1 text-slate-400">
                  ({stats.revenueDiff > 0 ? `+Rp ${stats.revenueDiff.toLocaleString('id-ID')}` : `-Rp ${Math.abs(stats.revenueDiff).toLocaleString('id-ID')}`})
                </span>
              )}
            </p>
          </div>

          <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>Rata-rata order: Rp {orders.length > 0 ? Math.round(stats.revenue / (orders.length || 1)).toLocaleString('id-ID') : 0}</span>
            <span className="text-slate-400">HPP diestimasi 55% sebelum data cost_price lengkap</span>
          </div>
        </div>

        {/* Top 3 Selling Models (5 Cols) */}
        <div className="lg:col-span-5 bg-white p-6 sm:p-7 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div className="flex justify-between items-center border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 tracking-tight">Katalog Terlaris</h2>
              <p className="text-xs text-slate-500">Top 3 kontributor volume</p>
            </div>
            <a href="/products" className="text-xs text-[#5c1616] hover:underline font-semibold inline-flex items-center gap-0.5">
              Semua Produk <ChevronRight size={13} />
            </a>
          </div>

          {stats.top3Selling.length === 0 ? (
            <div className="py-10 text-center my-auto text-xs text-slate-400">
              Belum ada data penjualan tercatat.
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2.5 my-3">
              {stats.top3Selling.map((shoe, idx) => (
                <div key={idx} className="bg-slate-50/80 p-2.5 rounded-xl border border-slate-100 flex flex-col space-y-2 relative">
                  <span className={`absolute top-3.5 left-3.5 w-5 h-5 rounded-md text-[10px] font-bold flex items-center justify-center text-white ${
                    idx === 0 ? 'bg-[#5c1616]' : idx === 1 ? 'bg-slate-700' : 'bg-slate-500'
                  }`}>
                    #{idx + 1}
                  </span>

                  <div className="w-full aspect-square bg-white rounded-lg border border-slate-200 overflow-hidden">
                    <img src={shoe.img} alt={shoe.name} className="w-full h-full object-cover" />
                  </div>

                  <div className="space-y-0.5 min-w-0">
                    <p className="font-semibold text-slate-900 text-xs truncate leading-snug" title={shoe.name}>
                      {shoe.name}
                    </p>
                    <p className="text-[11px] font-bold text-[#5c1616]">
                      {shoe.count} pasang
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Rp {shoe.price?.toLocaleString('id-ID')}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="pt-2 text-right">
            <span className="text-[11px] text-slate-400">Diperbarui otomatis dari transaksi</span>
          </div>
        </div>
      </section>

      {/* 3. Operational Quick Action KPIs (4 Equal Cards) */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        {/* Card 1: Pesanan Baru */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs hover:border-slate-300 transition-all flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Pesanan Baru</span>
            <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center">
              <ShoppingBag size={16} />
            </div>
          </div>
          <div className="my-3">
            <span className="text-3xl font-medium text-slate-900">{stats.newOrdersCount}</span>
            <span className="text-xs text-slate-500 ml-1.5">menunggu diproses</span>
          </div>
          <a href="/orders" className="text-xs text-[#5c1616] font-medium hover:underline inline-flex items-center gap-1">
            Buka pesanan <ChevronRight size={12} />
          </a>
        </div>

        {/* Card 2: Pesanan Aktif */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs hover:border-slate-300 transition-all flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Sedang Berjalan</span>
            <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center">
              <Package size={16} />
            </div>
          </div>
          <div className="my-3">
            <span className="text-3xl font-medium text-slate-900">{stats.activeOrdersCount}</span>
            <span className="text-xs text-slate-500 ml-1.5">dalam pengiriman</span>
          </div>
          <a href="/orders" className="text-xs text-[#5c1616] font-medium hover:underline inline-flex items-center gap-1">
            Lihat progres <ChevronRight size={12} />
          </a>
        </div>

        {/* Card 3: Pesanan Selesai */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs hover:border-slate-300 transition-all flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Selesai / Lunas</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
              <CheckCircle2 size={16} />
            </div>
          </div>
          <div className="my-3">
            <span className="text-3xl font-medium text-slate-900">{completedOrdersCount}</span>
            <span className="text-xs text-slate-500 ml-1.5">transaksi sukses</span>
          </div>
          <span className="text-xs text-emerald-700 font-medium">Tingkat sukses: {successRate}%</span>
        </div>

        {/* Card 4: Komplain & Kendala */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs hover:border-slate-300 transition-all flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Perlu Perhatian</span>
            <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-700 flex items-center justify-center">
              <AlertCircle size={16} />
            </div>
          </div>
          <div className="my-3">
            <span className="text-3xl font-medium text-slate-900">{stats.complaintCount + stats.failedShipmentCount}</span>
            <span className="text-xs text-slate-500 ml-1.5">komplain / retur</span>
          </div>
          <a href="/orders" className="text-xs text-rose-700 font-medium hover:underline inline-flex items-center gap-1">
            Tinjau kendala <ChevronRight size={12} />
          </a>
        </div>
      </section>

      {/* 4. Interactive Trend Section: Clean Tabs + Daily Chart */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 sm:p-7 space-y-6">
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900 tracking-tight flex items-center gap-2">
              <TrendingUp size={18} className="text-[#5c1616]" /> Tren Aktivitas Toko
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">Analisis pertumbuhan volume dan nilai transaksi berkala.</p>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={trendComparison}
              onChange={(e) => setTrendComparison(e.target.value as any)}
              className="bg-slate-50 border border-slate-200 text-slate-700 text-xs font-medium py-1.5 px-3 rounded-xl outline-none cursor-pointer hover:border-slate-300"
            >
              <option value="7days">Rentang 7 Hari</option>
              <option value="30days">Rentang 30 Hari</option>
            </select>
          </div>
        </div>

        {/* 4 Clean Metric Selector Tabs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            onClick={() => setActiveTrendTab('orders')}
            className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
              activeTrendTab === 'orders'
                ? 'bg-slate-50 border-[#5c1616] ring-1 ring-[#5c1616]'
                : 'bg-white border-slate-200 hover:border-slate-300'
            }`}
          >
            <span className="text-xs text-slate-500 block">Total Pesanan</span>
            <div className="text-2xl font-medium text-slate-900 mt-1">{trendMetrics.orders.count}</div>
            <div className={`text-[11px] font-medium mt-1 ${trendMetrics.orders.growth >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
              {trendMetrics.orders.growth >= 0 ? `+${trendMetrics.orders.growth}%` : `${trendMetrics.orders.growth}%`}
            </div>
          </button>

          <button
            onClick={() => setActiveTrendTab('items')}
            className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
              activeTrendTab === 'items'
                ? 'bg-slate-50 border-[#5c1616] ring-1 ring-[#5c1616]'
                : 'bg-white border-slate-200 hover:border-slate-300'
            }`}
          >
            <span className="text-xs text-slate-500 block">Sepatu Terjual</span>
            <div className="text-2xl font-medium text-slate-900 mt-1">{trendMetrics.items.count} <span className="text-xs font-normal text-slate-400">pasang</span></div>
            <div className={`text-[11px] font-medium mt-1 ${trendMetrics.items.growth >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
              {trendMetrics.items.growth >= 0 ? `+${trendMetrics.items.growth}%` : `${trendMetrics.items.growth}%`}
            </div>
          </button>

          <button
            onClick={() => setActiveTrendTab('cancelled')}
            className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
              activeTrendTab === 'cancelled'
                ? 'bg-slate-50 border-[#5c1616] ring-1 ring-[#5c1616]'
                : 'bg-white border-slate-200 hover:border-slate-300'
            }`}
          >
            <span className="text-xs text-slate-500 block">Pesanan Batal</span>
            <div className="text-2xl font-medium text-slate-900 mt-1">{trendMetrics.cancelled.count}</div>
            <div className={`text-[11px] font-medium mt-1 ${trendMetrics.cancelled.growth <= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
              {trendMetrics.cancelled.growth >= 0 ? `+${trendMetrics.cancelled.growth}%` : `${trendMetrics.cancelled.growth}%`}
            </div>
          </button>

          <button
            onClick={() => setActiveTrendTab('revenue')}
            className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
              activeTrendTab === 'revenue'
                ? 'bg-slate-50 border-[#5c1616] ring-1 ring-[#5c1616]'
                : 'bg-white border-slate-200 hover:border-slate-300'
            }`}
          >
            <span className="text-xs text-slate-500 block">Nominal Transaksi</span>
            <div className="text-2xl font-medium text-[#5c1616] mt-1">Rp {trendMetrics.revenue.count.toLocaleString('id-ID')}</div>
            <div className={`text-[11px] font-medium mt-1 ${trendMetrics.revenue.growth >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
              {trendMetrics.revenue.growth >= 0 ? `+${trendMetrics.revenue.growth}%` : `${trendMetrics.revenue.growth}%`}
            </div>
          </button>
        </div>

        {/* Minimal Bar Chart */}
        <div className="pt-2">
          <div className="h-44 flex items-end justify-between gap-2 pt-6 pb-2 px-2 border-b border-slate-100">
            {chartDailyData.data.map((day, idx) => {
              const val = activeTrendTab === 'orders' ? day.orders :
                          activeTrendTab === 'items' ? day.items :
                          activeTrendTab === 'cancelled' ? day.cancelled : day.revenue;
              const heightPct = Math.max((val / chartDailyData.maxVal) * 100, 6);

              return (
                <div key={idx} className="flex-1 flex flex-col items-center gap-2 h-full justify-end group">
                  <span className="text-[10px] font-medium text-slate-700 opacity-0 group-hover:opacity-100 transition-opacity bg-white px-1.5 py-0.5 rounded border border-slate-200 shadow-xs">
                    {activeTrendTab === 'revenue' ? `Rp ${(val/1000).toFixed(0)}k` : val}
                  </span>
                  <div 
                    style={{ height: val === 0 ? '4px' : `${heightPct}%` }}
                    className={`w-full max-w-[28px] rounded-t transition-all ${
                      val === 0 
                        ? 'bg-slate-200' 
                        : activeTrendTab === 'cancelled' 
                          ? 'bg-rose-400 group-hover:bg-rose-500' 
                          : 'bg-[#5c1616] group-hover:bg-[#400f0f]'
                    }`}
                  ></div>
                  <span className="text-[10px] text-slate-400 font-medium truncate w-full text-center">{day.date}</span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 5. Product Catalog & Operational Health */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Catalog Quick Glance (7 cols) */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
          <div className="flex justify-between items-center border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 tracking-tight">Katalog Produk</h3>
              <p className="text-xs text-slate-500">Stok riil dan performa produk aktif</p>
            </div>
            <a href="/products" className="text-xs text-[#5c1616] font-semibold hover:underline inline-flex items-center gap-1">
              Kelola Produk <ArrowUpRight size={13} />
            </a>
          </div>

          <div className="overflow-x-auto -mx-2 sm:mx-0">
            <table className="w-full text-left text-xs min-w-[500px]">
              <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Produk</th>
                  <th className="py-2.5 px-3">Harga</th>
                  <th className="py-2.5 px-3">Stok</th>
                  <th className="py-2.5 px-3 text-right">Terjual</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {products.slice(0, 5).map(prod => {
                  const stk = prod.stock ?? 50;
                  return (
                    <tr key={prod.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2.5">
                          <div className="w-9 h-9 bg-slate-100 rounded-lg border border-slate-200 overflow-hidden shrink-0">
                            <img src={prod.image_url} alt={prod.name} className="w-full h-full object-cover" />
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 truncate">{prod.name}</p>
                            <span className="text-[11px] text-slate-400">{prod.category || 'Slip-on'}</span>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 font-medium text-slate-900">
                        Rp {prod.price?.toLocaleString('id-ID')}
                      </td>
                      <td className="py-3 px-3">
                        <span className={`font-semibold ${stk === 0 ? 'text-rose-600' : stk < 10 ? 'text-amber-600' : 'text-emerald-700'}`}>
                          {stk} pasang
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right font-medium text-slate-700">
                        {prod.sold || 0} pasang
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Operational Health Overview (5 cols) */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-xs p-6 flex flex-col justify-between space-y-4">
          <div>
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900 tracking-tight">Kesehatan Operasional</h3>
              <p className="text-xs text-slate-500">Tinjauan pemenuhan dan pengiriman pesanan</p>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div className="flex justify-between items-center p-3 bg-slate-50 rounded-xl border border-slate-100">
                <span className="text-slate-600 font-medium">Tingkat Penyelesaian Pesanan</span>
                <span className="font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                  {successRate}% Sukses
                </span>
              </div>

              <div className="flex justify-between items-center p-3 bg-slate-50 rounded-xl border border-slate-100">
                <span className="text-slate-600 font-medium">Total Pesanan Terselesaikan</span>
                <span className="font-bold text-slate-900">
                  {completedOrdersCount} Pesanan
                </span>
              </div>

              <div className="flex justify-between items-center p-3 bg-slate-50 rounded-xl border border-slate-100">
                <span className="text-slate-600 font-medium">Paket Sedang Dikirim</span>
                <span className="font-bold text-indigo-700 bg-indigo-50 px-2.5 py-0.5 rounded-full border border-indigo-200">
                  {stats.activeOrdersCount} Paket
                </span>
              </div>

              <div className="flex justify-between items-center p-3 bg-slate-50 rounded-xl border border-slate-100">
                <span className="text-slate-600 font-medium">Pembatalan & Retur</span>
                <span className="font-bold text-rose-700 bg-rose-50 px-2.5 py-0.5 rounded-full border border-rose-200">
                  {orders.filter(o => o.status === 'Dibatalkan').length} Pesanan
                </span>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-400">
            <span>Sistem Operasional Ballqish</span>
            <span className="text-emerald-600 font-medium flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500"></span> Online
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}
