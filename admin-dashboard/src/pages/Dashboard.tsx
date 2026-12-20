import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CircleAlert, ClipboardList, Settings2, TrendingUp, Truck } from 'lucide-react';
import FigCraftIcon from '../components/FigCraftIcon';
import type { FigCraftIconName } from '../components/FigCraftIcon';
import { ReportPeriodPicker, reportMonth as monthStart } from '../components/ReportPeriodPicker';
import type { ReportPeriod } from '../components/ReportPeriodPicker';
import { SalesTrend } from '../components/SalesTrend';
import { currentJakartaDay, getSalesCoverage, getSalesReport, marketplaceChannels, offsetDay, rangeDays, salesChannels, trendBucket } from '../lib/salesAnalytics';
import type { Bucket, Coverage, SalesReport } from '../lib/salesAnalytics';
import { collectPages, jakartaDay, productSubtotalBasis } from '../lib/financialMetrics';
import { rupiah } from '../lib/marketplace';
import { downloadExcelReport } from '../lib/spreadsheet';
import { usesBallqishSchema, supabase } from '../lib/supabase';
import { orderStage, orderWorkflow } from '../lib/orderStatus';

const monthLabel = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dateLabel = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'Asia/Jakarta' });
const compactMoney = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', notation: 'compact', maximumFractionDigits: 1 });
const number = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
const ranges = [{ months: 3, short: '3 bln', label: '3 bulan' }, { months: 6, short: '6 bln', label: '6 bulan' }, { months: 12, short: '1 thn', label: '1 tahun' }];
const missing = 'Belum tersedia';
const title = 'Tren penjualan';
const stages = [
  { ...orderWorkflow[0], icon: ClipboardList, tab: 'new' },
  { ...orderWorkflow[1], icon: Settings2, tab: 'processing' },
  { ...orderWorkflow[2], icon: Truck, tab: 'shipping' },
  { ...orderWorkflow[4], icon: CircleAlert, tab: 'issues' },
];
const closedStatuses = new Set(['Selesai', 'Dibatalkan', 'Dikembalikan']);
type Order = { id: string; status: string | null; fulfillment_status?: string | null; customer_name: string | null; created_at: string; payment_status?: string | null; total_amount: number | null; order_items: { quantity: number }[] };
type Product = { name: string; model?: string; image_url?: string };
type Reports = { website?: SalesReport; marketplace?: SalesReport };

async function channelReports(from: string, to: string, bucket: Bucket, signal: AbortSignal): Promise<Reports> {
  const [website, marketplace] = await Promise.allSettled([
    getSalesReport(['website'], from, to, bucket, signal, usesBallqishSchema),
    getSalesReport(marketplaceChannels, from, to, bucket, signal, usesBallqishSchema),
  ]);
  return {
    website: website.status === 'fulfilled' ? website.value : undefined,
    marketplace: marketplace.status === 'fulfilled' ? marketplace.value : undefined,
  };
}

function OrderBadge({ order }: { order: Order }) {
  const status = order.status || 'Status belum tersedia';
  const stage = orderStage(order);
  return <span className="summary-badge" data-tone={stage?.tone}>{stage?.label ?? status}</span>;
}

function ProductThumbnail({ src }: { src?: string }) {
  const [failed, setFailed] = useState(false);
  return <span className="ledger-photo" aria-hidden="true">{src && !failed
    ? <img src={src} alt="" width={40} height={40} onError={() => setFailed(true)} />
    : <FigCraftIcon name="box" size={17} />}</span>;
}

export default function Dashboard() {
  const today = currentJakartaDay();
  const currentMonth = monthStart(today);
  const [period, setPeriod] = useState<ReportPeriod>({kind:'all'});
  const [history, setHistory] = useState<{ key: string; data: Reports }>();
  const [coverage, setCoverage] = useState<Coverage[]>();
  const [coverageError, setCoverageError] = useState(false);
  const earliest = coverage?.reduce((first, entry) => entry.first_day < first ? entry.first_day : first, today);
  const oneMonth = period.kind === 'current' || period.kind === 'previous';
  const from = period.kind === 'all' ? earliest : period.kind === 'year' ? today.slice(0,4) + '-01-01'
    : period.kind === 'custom' ? period.from : monthStart(today, period.kind === 'previous' ? -1 : 0);
  const lastDay = period.kind === 'previous' ? offsetDay(currentMonth,-1) : today;
  const until = period.kind === 'custom' ? period.to : lastDay;
  const periodName = period.kind === 'all' ? 'Semua waktu' : period.kind === 'year' ? today.slice(0,4)
    : period.kind === 'custom' ? dateLabel.format(new Date(period.from)) + ' – ' + dateLabel.format(new Date(period.to))
      : monthLabel.format(new Date(from ?? currentMonth));
  const reportKey = from && from + '/' + until;
  const [monthly, setMonthly] = useState<{ key: string; data: Reports }>();
  const report = monthly && monthly.key === reportKey ? monthly.data : undefined;
  const [orders, setOrders] = useState<Order[]>();
  const [products, setProducts] = useState<Product[]>([]);
  const [orderError, setOrderError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [mode, setMode] = useState<'line' | 'bar'>('bar');
  const [months, setMonths] = useState<number | null>(6);
  const windowStart = months === null ? undefined : monthStart(until, 1 - months);
  const chartFrom = from && (windowStart && (oneMonth || period.kind === 'all' || windowStart > from) ? windowStart : from);
  const bucket = period.kind === 'custom' && months === null ? trendBucket(rangeDays(period.from,period.to)) : 'month';
  const historyKey = chartFrom && chartFrom + '/' + until + '/' + bucket;
  const chartReport = history && history.key === historyKey ? history.data : undefined;
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void getSalesCoverage(signal, usesBallqishSchema).then(data => {
      if (!signal.aborted) { setCoverage(data); setCoverageError(false); }
    }).catch(() => { if (!signal.aborted) setCoverageError(true); });
    return () => controller.abort();
  }, [retry]);

  useEffect(() => {
    if (!chartFrom || !historyKey || chartFrom === from && bucket === 'month') return;
    const controller = new AbortController();
    const { signal } = controller;
    void channelReports(chartFrom, until, bucket, signal).then(data => { if (!signal.aborted) setHistory({key: historyKey, data}); });
    return () => controller.abort();
  }, [chartFrom, from, until, bucket, historyKey, retry]);

  useEffect(() => {
    const refresh = () => setRetry(value => value + 1);
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);

  useEffect(() => {
    if (!from || !reportKey) return;
    const controller = new AbortController();
    const { signal } = controller;
    void channelReports(from, until, 'month', signal).then(data => { if (!signal.aborted) setMonthly({ key: reportKey, data }); });
    return () => controller.abort();
  }, [from, until, reportKey, retry]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setOrderError(false);
    void collectPages((first, last) => (usesBallqishSchema
      ? supabase.rpc('list_admin_orders', {page_offset:first,page_limit:last-first+1})
      : supabase.from('orders').select('id,status,customer_name,created_at,payment_status,total_amount,order_items(quantity)')
        .order('created_at', { ascending: false }).order('id').range(first, last)).abortSignal(signal),100)
      .then(rows => { if (!signal.aborted) setOrders(rows as Order[]); })
      .catch(() => { if (!signal.aborted) setOrderError(true); });
    void collectPages((first, last) => supabase.from('products').select('name,model,image_url')
      .order('id').range(first, last).abortSignal(signal))
      .then(rows => { if (!signal.aborted) setProducts(rows as Product[]); }).catch(() => {});
    return () => controller.abort();
  }, [retry]);

  const marketplaces = Boolean(report?.marketplace?.channels.length);
  const source = report?.website && marketplaces ? 'Website dan Marketplace'
    : report?.website ? 'Website' : marketplaces ? 'Marketplace' : '';
  const reports = [report?.website, marketplaces ? report?.marketplace : undefined].flatMap(value => value ? [value] : []);
  const totals = reports.map(value => value.totals);
  const sales = totals.reduce((sum, value) => sum + Number(value.sales), 0);
  const units = totals.reduce((sum, value) => sum + Number(value.units), 0);
  const priorMonth = monthStart(from ?? today, -1);
  const chartData = chartFrom === from && bucket === 'month' ? report : chartReport;
  const chartWebsite = chartData?.website?.trend;
  const chartMarket = chartData?.marketplace?.channels.length ? chartData.marketplace.trend : undefined;
  const chart = chartWebsite ?? chartMarket ?? [];
  const chartCaption = chartWebsite && chartMarket ? 'Website dan Marketplace · subtotal produk'
    : chartWebsite ? chartData?.marketplace
      ? 'Website · subtotal produk. Tidak ada transaksi Marketplace pada periode grafik.'
      : 'Website · subtotal produk. Laporan Marketplace belum bisa dimuat.'
      : chartMarket ? 'Marketplace · subtotal produk. Data Website belum tersedia.'
        : 'Subtotal produk dari pesanan selesai';
  const priorWebsite = chartData?.website?.trend.find(point => point.bucket === priorMonth);
  const priorMarket = chartData?.marketplace?.trend.find(point => point.bucket === priorMonth);
  const comparable = report?.website && priorWebsite && report.marketplace && priorMarket &&
    Boolean(priorMarket.completed) === Boolean(report.marketplace.totals.completed);
  const prior = comparable ? Number(priorWebsite.sales) + Number(priorMarket.sales) : 0;
  const delta = period.kind === 'previous' && prior > 0 ? (sales - prior) / prior * 100 : undefined;
  const costs = reports.flatMap(value => value.costs ? [value.costs] : []);
  const coveredLines = costs.reduce((sum, value) => sum + value.covered_lines, 0);
  const totalLines = costs.reduce((sum, value) => sum + value.total_lines, 0);
  const isEstimate = costs.some(value => value.estimated_lines > 0);
  const isPartial = coveredLines < totalLines || costs.length < reports.length || !report?.website || !report.marketplace;
  const grossProfit = coveredLines ? costs.reduce((sum, value) => sum + Number(value.gross_profit ?? 0), 0) : undefined;
  const profitTitle = isEstimate ? 'Estimasi laba kotor' : isPartial && coveredLines ? 'Laba kotor tercatat' : 'Laba kotor';
  const profitDetail = grossProfit === undefined
    ? totals.some(value => value.completed) ? 'HPP belum tersedia untuk pesanan selesai' : 'Belum ada laba dari pesanan selesai'
    : isPartial ? `HPP tersedia untuk ${coveredLines} dari ${totalLines} baris tercatat. Laba parsial.`
      : isEstimate ? 'Pesanan selesai · HPP katalog untuk Marketplace' : 'Pesanan selesai · berdasarkan HPP saat checkout';
  const latestMarketPeriod = coverage?.filter(period => period.channel !== 'website' && period.last_day <= today)
    .reduce<Coverage | undefined>((latest, period) => !latest || period.last_day > latest.last_day ? period : latest, undefined);
  const latestMarketMonth = latestMarketPeriod ? monthStart(latestMarketPeriod.last_day) : undefined;
  const showMarketShortcut = report?.marketplace && !marketplaces && latestMarketMonth && latestMarketMonth !== from && latestMarketMonth;
  function selectPeriod(value: ReportPeriod) {
    setPeriod(value);
    if (value.kind === 'custom' || value.kind === 'year') setMonths(null);
    else if (oneMonth || period.kind === 'all') setMonths(months ?? 6);
    else setMonths(6);
    setExportError(false);
  }
  const active = (orders ?? []).filter(order => !closedStatuses.has(order.status ?? ''));
  const grouped = stages.map(stage => ({ ...stage, rows: active.filter(order => orderStage(order)?.id === stage.id) }));
  const unmapped = active.length - grouped.reduce((sum, group) => sum + group.rows.length, 0);
  const actions = [
    { label: 'Tinjau pesanan terkendala', group: grouped[3], detail: 'Periksa kendala pengiriman, komplain, atau retur.' },
    { label: 'Kemas dan kirim pesanan', group: grouped[1], detail: 'Masukkan resi setelah pesanan diserahkan ke J&T.' },
    { label: 'Proses pesanan baru', group: grouped[0], detail: 'Pesanan menunggu diproses.' },
  ].filter(action => action.group.rows.length);
  const priority = [...grouped[3].rows.slice().reverse(), ...grouped[0].rows.slice().reverse(), ...grouped[1].rows.slice().reverse()].slice(0, 5);
  const ranked = [...(report?.website?.products ?? []), ...(report?.marketplace?.products ?? [])]
    .reduce((models, item) => {
      const name = item.product.trim() || 'Produk tanpa nama';
      const key = name.toLowerCase();
      const existing = models.get(key);
      const image = products.find(product => product.name.trim().toLowerCase() === key ||
        (item.channel === 'website' && item.sku && product.model === item.sku))?.image_url;
      models.set(key, { name, units: (existing?.units ?? 0) + Number(item.units), image: existing?.image || image });
      return models;
    }, new Map<string, { name: string; units: number; image?: string }>());
  const top = [...ranked.values()].filter(item => item.units > 0).sort((a, b) => b.units - a.units || a.name.localeCompare(b.name)).slice(0, 7);
  const channels = [
    { name: 'Website', color: '#3168c8', value: report?.website?.totals.sales },
    { name: 'Marketplace', color: '#7547ab', value: marketplaces ? report?.marketplace?.totals.sales : undefined },
    { name: 'Penjualan langsung', color: '#71819c', value: undefined },
  ];
  const kpis: { title: string; value?: string | number; compact?: string; detail: string; tone: string; icon: FigCraftIconName; delta?: number }[] = [
    { title: 'Omzet tercatat', value: source ? rupiah.format(sales) : undefined, compact: source ? compactMoney.format(sales) : undefined,
      detail: delta !== undefined ? (delta > 0 ? '+' : '') + number.format(delta) + '% vs ' + monthLabel.format(new Date(priorMonth)) : source || 'Subtotal produk dari pesanan selesai', tone: 'amber', icon: 'wallet', delta },
    { title: profitTitle, value: grossProfit === undefined ? undefined : rupiah.format(grossProfit),
      compact: grossProfit === undefined ? undefined : compactMoney.format(grossProfit),
      detail: profitDetail, tone: 'purple', icon: 'dashboard' },
    { title: 'Pasang terjual', value: source ? units : undefined, detail: source || 'Pesanan selesai', tone: 'green', icon: 'box' },
    { title: 'Sisa pembayaran', detail: 'Saldo DP dan pelunasan belum tercatat', tone: 'blue', icon: 'receipt' },
  ];

  async function exportMonth() {
    if (!report || !from || !source || exporting) return;
    setExporting(true);
    setExportError(false);
    try {
      await downloadExcelReport([
        { name: 'Ringkasan', rows: [
          ['Metrik', 'Nilai'], ['Awal periode (WIB)', from], ['Akhir periode (WIB)', until],
          ['Cakupan kanal', source], ['Omzet tercatat', sales], ['Pasang terjual', units],
          [profitTitle, grossProfit ?? missing], ['Cakupan HPP', profitDetail],
          ['Sisa pembayaran', missing], ['Definisi omzet', productSubtotalBasis],
          ['Basis tanggal Website', 'Pesanan selesai'], ['Basis tanggal Marketplace', 'Impor pertama berhasil'],
        ] },
        { name: 'Kanal', rows: [['Kanal', 'Subtotal pesanan selesai'], ...channels.map(row => [row.name, row.value ?? missing])] },
        { name: 'Produk terlaris', rows: [['Model', 'Pasang'], ...top.map(item => [item.name, item.units]), ['Sumber: kandidat teratas laporan penjualan.']] },
        { name: 'Pesanan website', rows: [
          ['ID', 'Tanggal (WIB)', 'Pelanggan', 'Total tagihan', 'Pembayaran', 'Status'],
          ...(orders ?? []).filter(order => {
            const day = jakartaDay(order.created_at);
            return day >= from && day <= until;
          }).map(order => [order.id, jakartaDay(order.created_at), order.customer_name, order.total_amount, order.payment_status ?? '', order.status]),
          ...(!orders || orderError ? [['Detail pesanan website belum tersedia.']] : []),
        ] },
      ], 'Ballqish_Laporan_' + from + '_' + until);
    } catch {
      setExportError(true);
    } finally {
      setExporting(false);
    }
  }

  const rangeButtons = ranges.map(range => <button key={range.months} type="button" aria-label={range.label}
    aria-pressed={months === range.months} onClick={() => setMonths(range.months)}>
    <span className="summary-range-label-short">{range.short}</span><span className="summary-range-label-full">{range.label}</span>
  </button>);
  if (!oneMonth) rangeButtons.push(<button key="full" type="button" aria-label="Seluruh periode laporan"
    aria-pressed={months === null} onClick={() => setMonths(null)}>Penuh</button>);
  const operationalState = orderError ? 'Data pesanan belum tersedia.' : !orders ? 'Memuat pesanan…' : '';

  return <div className="owner-page summary-page owner-dashboard">
    <header className="owner-list-heading dashboard-header">
      <div>{import.meta.env.VITE_DATA_SIMULATION === "1" && <p className="ledger-note">Data simulasi</p>}<h1 className="ledger-title">Ringkasan bisnis</h1><p className="owner-subtitle">Performa bulanan dan pekerjaan yang sedang berjalan.</p></div>
      <div className="owner-list-actions">
        <ReportPeriodPicker period={period} today={today} onChange={selectPeriod} />
        <button type="button" className="owner-control owner-control-primary" disabled={!report || !source || exporting} onClick={() => void exportMonth()}>
          <FigCraftIcon name="download" size={16} />{exporting ? 'Menyiapkan…' : 'Unduh XLSX'}
        </button>
      </div>
    </header>
    {exportError && <p role="alert" className="ledger-note">Laporan gagal diunduh. Coba lagi.</p>}
    {coverageError && period.kind === 'all' && <p role="alert" className="ledger-note">Cakupan penjualan belum bisa dimuat. <button type="button" className="summary-link text-ledger-accent" onClick={() => setRetry(value => value + 1)}>Coba lagi</button></p>}
    <section aria-label={'Ringkasan ' + periodName}>
      <dl className="owner-kpis">
        {kpis.map(item => <div key={item.title} className="ledger-panel owner-kpi">
          <dt><span className="summary-chip" data-tone={item.tone}>{item.title === "Laba kotor" ? <TrendingUp size={17} aria-hidden="true" /> : <FigCraftIcon name={item.icon} size={17} />}</span>{item.title}</dt>
          <dd className={item.value === undefined ? 'summary-kpi-state' : undefined}>
            {item.compact ? <><span className="dashboard-value-wide">{item.value}</span><span className="dashboard-value-short" title={String(item.value)}>{item.compact}</span></>
              : item.value ?? (item.title === 'Laba kotor' || item.title === 'Sisa pembayaran' || report ? missing : 'Memuat…')}
          </dd>
          <dd className="ledger-note" data-delta={item.delta == null ? undefined : item.delta < 0 ? 'down' : 'up'}>{item.detail}</dd>
        </div>)}
      </dl>
    </section>
    <div className="dashboard-operations">
      <section className="ledger-panel dashboard-actions">
        <h2 className="ledger-heading">Perlu tindakan</h2><p className="ledger-note">Saat ini · termasuk pesanan dari bulan lalu</p>
        {operationalState ? <p role="status" className="ledger-note">{operationalState}</p> : !actions.length
          ? <p className="ledger-note mt-4">Tidak ada tindakan tertunda berdasarkan status pesanan.</p>
          : <ul>{actions.map(({ label, group, detail }) => <li key={label}>
            <Link className="dashboard-action summary-link" to={'/orders?tab=' + group.tab}>
              <span className="summary-chip dashboard-operation-icon" data-tone={group.tone}><group.icon size={17} aria-hidden="true" /></span>
              <span><strong>{label}</strong><small className="ledger-note">{group.rows.length === 1 && group.rows[0].customer_name ? group.rows[0].customer_name : detail}</small></span>
              <span className="summary-badge" data-tone={group.tone}>{group.rows.length}</span><FigCraftIcon name="chevron" size={12} />
            </Link>
          </li>)}</ul>}
        {orderError && <button type="button" className="owner-control mt-3" onClick={() => setRetry(value => value + 1)}>Muat ulang</button>}
      </section>
      <section className="ledger-panel dashboard-active">
        <div className="dashboard-panel-heading">
          <div><h2 className="ledger-heading">Pesanan aktif</h2><p className="ledger-note">Saat ini · website · semua periode</p></div>
          {!operationalState && <Link className="summary-link text-ledger-accent" to="/orders">{number.format(active.length)} pesanan aktif</Link>}
        </div>
        {operationalState ? <p role="status" className="ledger-note">{operationalState}</p> :
          <ul className="dashboard-active-list">
            {grouped.map(group => <li key={group.label}>
              <Link to={'/orders?tab=' + group.tab}><span className="summary-chip dashboard-operation-icon" data-tone={group.tone}><group.icon size={16} aria-hidden="true" /></span>{group.label}</Link>
              <span className="summary-badge" data-tone={group.tone}>{group.rows.length}</span>
            </li>)}
            {!!unmapped && <li><Link to="/orders"><span className="summary-chip dashboard-operation-icon"><ClipboardList size={16} aria-hidden="true" /></span>Status lain</Link><span className="summary-badge">{unmapped}</span></li>}
          </ul>}
      </section>
    </div>

    <div className="dashboard-insights">
      <section className="ledger-panel summary-trend dashboard-trend">
        <div className="summary-trend-header">
          <div><h2 className="ledger-heading">{title}</h2><p className="ledger-note">{chartCaption}</p>
            {chartFrom && <p className="ledger-note">{dateLabel.format(new Date(chartFrom))} – {dateLabel.format(new Date(until))}</p>}
            <p className="ledger-note">Website · tanggal pesanan selesai</p>
            <p className="ledger-note">Marketplace · tanggal impor pertama</p>
          </div>
          <div className="summary-filters">
            <div className="summary-toggle chart-mode-toggle" role="group" aria-label="Jenis grafik">
              <button type="button" aria-pressed={mode === 'line'} onClick={() => setMode('line')}>Garis</button>
              <button type="button" aria-pressed={mode === 'bar'} onClick={() => setMode('bar')}>Batang</button>
            </div>
            <div className="summary-toggle summary-range-wide" role="group" aria-label="Rentang grafik">{rangeButtons}</div>
          </div>
        </div>
        {chart.length ? <SalesTrend key={historyKey + '/' + mode} points={chart} metric="sales" bucket={bucket} label={title} presentation={mode}
          channels={{ websiteAvailable: Boolean(chartWebsite), marketplace: chartMarket }} />
          : <p role="status" className="ledger-note">{chartData || coverageError ? 'Tren belum tersedia.' : 'Memuat tren…'}</p>}
        <div className="summary-toggle summary-range-mobile" role="group" aria-label="Rentang grafik">{rangeButtons}</div>
      </section>

      <section className="ledger-panel summary-products dashboard-products">
        <h2 className="ledger-heading">Produk terlaris</h2><p className="ledger-note">Pasang terjual · {periodName}</p>
        {top.length ? <ul>{top.map(item => <li key={item.name} className="summary-row">
          <ProductThumbnail key={item.image ?? item.name} src={item.image} />
          <div className="min-w-0">
            <div className="flex flex-wrap justify-between gap-x-2"><span>{item.name}</span><span className="ledger-note">{number.format(item.units)} pasang</span></div>
            <div className="summary-track" aria-hidden="true"><span style={{ width: Math.min(100, units > 0 ? 100 * item.units / units : 0) + '%' }} /></div>
          </div>
        </li>)}</ul> : <p role="status" className="ledger-note mt-4">{!report ? 'Memuat produk…' : source ? 'Belum ada produk terjual pada periode ini.' : missing}</p>}
      </section>

      <section className="ledger-panel dashboard-channels">
        <h2 className="ledger-heading">Penjualan per kanal · {periodName}</h2>
        {showMarketShortcut && latestMarketPeriod && <>
          <p className="ledger-note">Belum ada transaksi Marketplace pada periode pilihan. Data {salesChannels[latestMarketPeriod.channel]} terakhir tercatat pada {monthLabel.format(new Date(showMarketShortcut))}.</p>
          <button type="button" className="owner-control" onClick={() => selectPeriod({ kind:'custom', from:showMarketShortcut,
            to:showMarketShortcut === currentMonth ? today : offsetDay(monthStart(showMarketShortcut,1),-1) })}>
            Lihat data {salesChannels[latestMarketPeriod.channel]} · {monthLabel.format(new Date(showMarketShortcut))}
          </button>
        </>}
        {sales > 0 && <div aria-hidden="true" className="dashboard-share-track">
          {channels.filter(row => Number(row.value) > 0).map(row => <span key={row.name} style={{ flexGrow: Number(row.value) / sales, backgroundColor: row.color }} />)}
        </div>}
        <dl>{channels.map(row => <div key={row.name}><dt><span style={{ backgroundColor: row.color }} />{row.name}</dt>
          <dd>{row.value == null
            ? row.name === 'Marketplace' && report?.marketplace ? 'Tidak ada transaksi pada periode ini' : missing
            : rupiah.format(row.value)}{row.value != null && sales > 0 ? ' · ' + number.format(100 * row.value / sales) + '%' : ''}</dd></div>)}</dl>
      </section>
    </div>

    <section className="ledger-panel summary-recent dashboard-priority">
      <div className="summary-recent-head">
        <div><h2 className="ledger-heading">Pesanan prioritas</h2><p className="ledger-note">Pesanan aktif website · berdasarkan status dan waktu masuk</p></div>
        <Link className="summary-link text-ledger-accent" to="/orders">Lihat pesanan</Link>
      </div>
      {priority.length ? <table>
        <thead><tr><th scope="col">Pesanan</th><th scope="col">Pelanggan</th><th scope="col">Jumlah</th><th scope="col">Tanggal masuk</th><th scope="col">Status</th></tr></thead>
        <tbody>{priority.map(order => <tr key={order.id}>
          <td className="summary-order-code">{'#' + order.id.slice(0, 8)}</td>
          <td>{order.customer_name || '—'}</td>
          <td>{number.format((order.order_items ?? []).reduce((sum, item) => sum + Number(item.quantity), 0))} pasang</td>
          <td><time dateTime={order.created_at}>{dateLabel.format(new Date(order.created_at))}</time></td>
          <td><OrderBadge order={order} /></td>
        </tr>)}</tbody>
      </table> : <p role="status" className="ledger-note px-4 pb-4">{operationalState || 'Belum ada pesanan prioritas.'}</p>}
    </section>
  </div>;
}
