import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, SlidersHorizontal, Upload, UploadCloud } from 'lucide-react';
import { MarketplaceTrend, comparedChannels } from '../components/MarketplaceTrend';
import { OwnerDialog } from '../components/OwnerDialog';
import { OwnerSelect } from '../components/OwnerSelect';
import { useOwnerFeedback } from '../components/OwnerFeedback';
import FigCraftIcon from '../components/FigCraftIcon';
import { supabase } from '../lib/supabase';
import { channels, describeMarketplaceError, findExistingOrders, getMarketplaceBatches, getMarketplaceOrders, importMarketplaceOrders, marketplaceRequestId, rupiah } from '../lib/marketplace';
import type { Channel, ImportBatch, MarketplaceRecord } from '../lib/marketplace';
import { currentJakartaDay, getSalesCoverage, getSalesReport, marketplaceChannels, offsetDay, rangeDays, trendBucket } from '../lib/salesAnalytics';
import type { Coverage, SalesReport } from '../lib/salesAnalytics';
import { jakartaDay, productSubtotalBasis } from '../lib/financialMetrics';
import { detectMapping, prepareMarketplaceRows, requiredFields } from '../lib/marketplaceCsv';
import type { MarketplaceCsv } from '../lib/marketplaceCsv';
import { readMarketplaceFile } from '../lib/marketplaceFile';

const dateLabel = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'Asia/Jakarta' });
const dateTimeLabel = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
const count = new Intl.NumberFormat('id-ID');
const tabs = [
  { id: 'overview', title: 'Ringkasan marketplace' }, { id: 'orders', title: 'Transaksi' }, { id: 'history', title: 'Riwayat impor' },
] as const;
const batchNames = { completed: 'Selesai', processing: 'Diproses', failed: 'Gagal' };
const transactionStatuses = { completed: 'Selesai', cancelled: 'Batal', returned: 'Retur', other: 'Lainnya' } as const;
const optionalColumns = [
  { id: 'sku', name: 'SKU referensi' }, { id: 'payment', name: 'Pembayaran pembeli' }, { id: 'units', name: 'Pasang' },
] as const;
type MarketTab = (typeof tabs)[number]['id'] | 'audit';
type OptionalColumn = (typeof optionalColumns)[number]['id'];
type Filter = { channel: Channel | ''; from: string; until: string; status: keyof typeof transactionStatuses | ''; sort: 'newest' | 'oldest' };
const defaults: Filter = { channel: '', from: '', until: '', status: '', sort: 'newest' };
type ImportResult = Awaited<ReturnType<typeof importMarketplaceOrders>>;
type Detail = { type: 'order'; order: MarketplaceRecord } | { type: 'batch'; batch: ImportBatch };

function money(value: number | null | undefined) { return value == null ? '—' : rupiah.format(value); }
function shortDate(value: string | undefined) { return value ? dateLabel.format(new Date(value)) : '—'; }
function timestamp(value: string | undefined) { return value ? dateTimeLabel.format(new Date(value)) + ' WIB' : '—'; }
function subtotal(order: MarketplaceRecord) { return order.marketplace_order_items.reduce((sum, item) => sum + Number(item.line_total), 0); }
function orderKind(order: MarketplaceRecord): keyof typeof transactionStatuses {
  const state = (order.external_order_status ?? '').trim().toLowerCase();
  if (/batal|cancel/.test(state)) return 'cancelled';
  if (/refund|retur|dikembalikan|pengembalian/.test(state) || /refund selesai|pengembalian dana selesai|dikembalikan|refunded|returned/i.test(order.return_status ?? '')) return 'returned';
  if (['selesai', 'pesanan selesai', 'completed', 'complete', 'order completed', 'delivered', 'diterima', 'pesanan diterima', 'diterima pembeli', 'berhasil', 'order complete'].includes(state)) return 'completed';
  return 'other';
}

function detectChannel(file: File, csv: MarketplaceCsv): Channel | '' {
  const identity = (file.name + ' ' + (csv.sheet ?? '')).toLowerCase();
  const explicit = [
    ['shopee', /shopee/], ['tiktokshop', /tik[ _-]?tok/], ['tokopedia', /tokopedia/], ['lazada', /lazada/],
  ] as const;
  const named = explicit.filter(([, pattern]) => pattern.test(identity));
  if (named.length === 1) return named[0][0];
  const headers = csv.headers.map(value => value.toLowerCase().replace(/[^a-z0-9]/g, ''));
  if (headers.includes('nomorreferensisku') && headers.includes('waktupesanandibuat')) return 'shopee';
  if (headers.includes('ordercreatedtime') && headers.includes('skuid')) return 'tiktokshop';
  if (headers.includes('nomorinvoice') || headers.includes('nomorinvoicepesanan')) return 'tokopedia';
  return '';
}

function isCompletedOrder(order: MarketplaceRecord) { return orderKind(order) === "completed"; }

function MarketBadge({ status, label }: { status: string; label?: string }) {
  return <span className="owner-status" data-tone={status === 'completed' ? 'green' : status === 'cancelled' || status === 'failed' ? 'rose' : status === 'returned' || status === 'processing' ? 'amber' : 'blue'}>
    {label || transactionStatuses[status as keyof typeof transactionStatuses] || status}
  </span>;
}

function MarketPagination({ length, page, size, onPage }: { length: number; page: number; size: number; onPage: (page: number) => void }) {
  if (!length) return null;
  return <footer className="market-table-footer">
    <span>{count.format(page * size + 1)}–{count.format(Math.min(length, (page + 1) * size))} dari {count.format(length)}</span>
    <div className="owner-list-actions">
      <button type="button" className="owner-control" disabled={!page} onClick={() => onPage(page - 1)}>Sebelumnya</button>
      <button type="button" className="owner-control" disabled={(page + 1) * size >= length} onClick={() => onPage(page + 1)}>Berikutnya</button>
    </div>
  </footer>;
}

export default function Marketplace() {
  const [params, setParams] = useSearchParams();
  const rawTab = params.get('tab');
  const tab: MarketTab = rawTab === 'orders' || rawTab === 'history' || rawTab === 'audit' ? rawTab : 'overview';
  const requestedChannel = params.get('channel');
  const channel = requestedChannel && Object.hasOwn(channels, requestedChannel) ? requestedChannel as Channel : '';
  const feedback = useOwnerFeedback();
  const [filters, setFilters] = useState<Filter>(defaults);
  const [draft, setDraft] = useState<Filter | null>(null);
  const [overview, setOverview] = useState<SalesReport>();
  const [coverage, setCoverage] = useState<Coverage[]>([]);
  const [scope, setScope] = useState<{ from: string; until: string }>();
  const [orders, setOrders] = useState<MarketplaceRecord[]>([]);
  const [batches, setBatches] = useState<ImportBatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [error, setError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [orderSearch, setOrderSearch] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  const [historyChannel, setHistoryChannel] = useState<Channel | ''>('');
  const [historyStatus, setHistoryStatus] = useState('');
  const [historyDraft, setHistoryDraft] = useState<{ channel: Channel | ''; status: string } | null>(null);
  const [orderPage, setOrderPage] = useState(0);
  const [batchPage, setBatchPage] = useState(0);
  const [size, setSize] = useState(20);
  const [columns, setColumns] = useState<OptionalColumn[]>(['sku', 'units']);
  const [columnDialog, setColumnDialog] = useState(false);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [removing, setRemoving] = useState(false);

  const [showImport, setShowImport] = useState(params.get('import') === '1');
  const [importChannel, setImportChannel] = useState<Channel | ''>('');
  const [autoDetected, setAutoDetected] = useState<Channel | ''>('');
  const [file, setFile] = useState<File | null>(null);
  const [csv, setCsv] = useState<MarketplaceCsv | null>(null);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewPage, setPreviewPage] = useState(0);
  const [importNotice, setImportNotice] = useState('');
  const [importError, setImportError] = useState('');
  const [checkError, setCheckError] = useState('');
  const [checked, setChecked] = useState<Awaited<ReturnType<typeof findExistingOrders>> | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [dragging, setDragging] = useState(false);
  const [dropMessage, setDropMessage] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const generation = useRef(0);

  const transactionView = tab === 'orders';
  const batchFilter = params.get('batch');
  const from = transactionView && !batchFilter ? filters.from : '';
  const until = transactionView && !batchFilter ? filters.until : '';
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setError('');
    (async () => {
      const ranges = await getSalesCoverage(signal);
      const marketplace = ranges.filter(row => row.channel !== 'website');
      if (transactionView) {
        const rows = await getMarketplaceOrders({
          channel: channel || undefined,
          batchId: batchFilter || undefined,
          from: from ? from + 'T00:00:00+07:00' : undefined,
          until: until ? offsetDay(until, 1) + 'T00:00:00+07:00' : undefined,
        }, signal);
        if (!signal.aborted) {
          setCoverage(marketplace);
          setOrders(rows);
        }
        return;
      }
      const recorded = marketplace.map(row => row.first_day).sort()[0];
      const end = until || marketplace.map(row => row.last_day).sort().at(-1) || currentJakartaDay();
      const floor = offsetDay(end, -730);
      const start = from || (recorded && recorded <= end && recorded >= floor ? recorded : recorded && recorded < floor ? floor : end);
      const days = rangeDays(start, end);
      if (days < 1 || days > 731) throw new Error('Pilih rentang tanggal maksimal 731 hari, dengan tanggal akhir sesudah atau sama dengan awal.');
      const [report, rows] = await Promise.all([
        getSalesReport(marketplaceChannels, start, end, trendBucket(days), signal),
        getMarketplaceOrders({ from: start + 'T00:00:00+07:00', until: offsetDay(end, 1) + 'T00:00:00+07:00' }, signal),
      ]);
      if (!signal.aborted) { setCoverage(marketplace); setScope({ from: start, until: end }); setOverview(report); setOrders(rows); }
    })().catch(reason => { if (!signal.aborted) setError(reason instanceof Error ? reason.message : describeMarketplaceError(reason)); })
      .finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [from, until, refresh, transactionView, batchFilter, channel]);

  useEffect(() => {
    const controller = new AbortController();
    setHistoryLoading(true);
    setHistoryError('');
    void getMarketplaceBatches(controller.signal)
      .then(rows => { if (!controller.signal.aborted) setBatches(rows); })
      .catch(reason => { if (!controller.signal.aborted) setHistoryError(describeMarketplaceError(reason)); })
      .finally(() => { if (!controller.signal.aborted) setHistoryLoading(false); });
    return () => controller.abort();
  }, [refresh]);

  const prepared = useMemo(() => {
    if (!csv) return null;
    const mapping = detectMapping(csv.headers);
    const positions = Object.values(mapping);
    if (requiredFields.some(field => mapping[field] === undefined) || (mapping.unitPrice === undefined && mapping.lineTotal === undefined)
      || new Set(positions).size !== positions.length) return null;
    return prepareMarketplaceRows(csv, mapping);
  }, [csv]);
  const requestId = useMemo(() => prepared?.orders.length && importChannel ? marketplaceRequestId() : null, [prepared, importChannel]);

  useEffect(() => {
    setChecked(null);
    setCheckError('');
    if (!prepared?.orders.length || !importChannel) return;
    let active = true;
    void findExistingOrders(importChannel, prepared.orders)
      .then(next => { if (active) setChecked(next); })
      .catch(reason => { if (active) setCheckError(describeMarketplaceError(reason)); });
    return () => { active = false; };
  }, [prepared, importChannel, refresh]);

  function go(next: MarketTab, nextChannel: Channel | '' = '', nextBatch = '') {
    setDetail(null);
    setOrderPage(0);
    setBatchPage(0);
    setParams({ ...(next === 'overview' ? {} : { tab: next }), ...(nextChannel ? { channel: nextChannel } : {}), ...(nextBatch ? { batch: nextBatch } : {}) });
  }

  function applyFilters(next: Filter) {
    setFilters(next);
    go('orders', next.channel);
    setDraft(null);
  }

  async function chooseFile(next: File | undefined) {
    if (!next || saving) return;
    const token = ++generation.current;
    setDropMessage('');
    setFile(next);
    setPreviewPage(0);
    setImportNotice('');
    setCsv(null);
    setResult(null);
    setImportChannel('');
    setAutoDetected('');
    setImportError('');
    setReading(true);
    try {
      const parsed = await readMarketplaceFile(next);
      if (token !== generation.current) return;
      const detected = detectChannel(next, parsed);
      setCsv(parsed);
      setAutoDetected(detected);
      setImportChannel(detected);
    } catch (reason) {
      if (token === generation.current) setImportError(reason instanceof Error ? reason.message : 'File tidak dapat dibaca.');
    } finally {
      if (token === generation.current) setReading(false);
    }
  }

  function closeImport(next: MarketTab = tab) {
    generation.current++;
    setDropMessage('');
    setReading(false);
    setShowImport(false);
    setResult(null);
    setFile(null);
    setCsv(null);
    setImportError('');
    go(next);
  }

  async function startImport() {
    if (!file || !csv || !prepared?.orders.length || !checked || !importChannel || !requestId || saving) return;
    setSaving(true);
    setImportError('');
    try {
      const saved = await importMarketplaceOrders(file, importChannel, csv.rows.length, prepared.duplicates + prepared.errors.length, prepared.orders, requestId);
      setRefresh(value => value + 1);
      if (!saved.orders_inserted && !saved.orders_updated && !saved.orders_recovered) {
        setResult(saved);
        return;
      }
      const days = prepared.orders.map(order => jakartaDay(order.order_date)).filter(Boolean).sort();
      setFilters({ ...defaults, from: days[0] ?? '', until: days.at(-1) ?? '' });
      setOrderSearch('');
      setImportNotice('Impor selesai. ' + count.format(saved.orders_inserted) + ' pesanan baru, ' +
        count.format(saved.orders_updated + saved.orders_recovered) + ' diperbarui, ' +
        count.format(saved.orders_unchanged) + ' tanpa perubahan.');
      closeImport('orders');
    } catch (reason) {
      setImportError(reason instanceof Error ? reason.message : 'Impor marketplace gagal.');
    } finally { setSaving(false); }
  }

  async function deleteBatch(batch: ImportBatch) {
    if (batch.status === 'completed' || removing || !(await feedback.confirm('Data transaksi yang terkait dengan batch ini akan ikut dihapus.', 'Hapus batch impor?', 'Hapus batch'))) return;
    setRemoving(true);
    try {
      const { data, error } = await supabase.from('marketplace_import_batches').delete().eq('id', batch.id)
        .neq('status', 'completed').select('id').maybeSingle();
      if (error || !data) throw error ?? new Error('Batch tidak dapat dihapus.');
      go('history');
      setRefresh(value => value + 1);
      void feedback.alert('Batch impor dan data terkait telah dihapus.', 'Batch terhapus');
    } catch { void feedback.alert('Periksa status batch, koneksi, dan hak akses admin.', 'Batch gagal dihapus'); }
    finally { setRemoving(false); }
  }

  const query = orderSearch.trim().toLowerCase();
  const visibleOrders = orders.filter(order => (!batchFilter || order.batch_id === batchFilter) && (!channel || channel === order.channel) && (!filters.status || filters.status === orderKind(order))
    && (!query || order.external_order_id.toLowerCase().includes(query)
      || order.marketplace_order_items.some(item => [item.product_name, item.sku ?? ''].some(value => value.toLowerCase().includes(query)))));
  visibleOrders.sort((left, right) => filters.sort === 'oldest'
    ? Date.parse(left.order_date) - Date.parse(right.order_date)
    : Date.parse(right.order_date) - Date.parse(left.order_date));
  const visibleBatches = batches.filter(batch => (!historyChannel || batch.channel === historyChannel)
    && (!historyStatus || batch.status === historyStatus) && (batch.file_name + ' ' + batch.id).toLowerCase().includes(historySearch.trim().toLowerCase()));
  const totals = overview?.totals;
  const invalidDraftDates = Boolean(draft?.from && draft.until && draft.from > draft.until);
  const recorded = totals ? totals.completed + totals.cancelled + totals.returned + totals.other : 0;
  const missingSku = orders.reduce((sum, order) => sum + order.marketplace_order_items.filter(item => !item.sku?.trim()).length, 0);
  const latest = batches[0];
  const batchDates = new Map<string, { first: string; last: string }>();
  for (const order of orders) {
    const range = batchDates.get(order.batch_id);
    batchDates.set(order.batch_id, {
      first: !range || order.order_date < range.first ? order.order_date : range.first,
      last: !range || order.order_date > range.last ? order.order_date : range.last,
    });
  }
  const batchPeriod = (id: string) => {
    const range = batchDates.get(id);
    if (!range) return "—";
    const first = shortDate(range.first), last = shortDate(range.last);
    return first === last ? first : first + " – " + last;
  };
  const duplicateTotal = checked?.ids.size ?? 0;
  const resultTitle = result && result.orders_unchanged > 0 && !result.orders_inserted && !result.orders_updated && !result.orders_recovered
    ? 'Semua pesanan sudah tercatat' : 'Impor selesai';
  const heading = showImport ? result ? resultTitle : saving ? 'Menyimpan impor' : prepared ? 'Pratinjau impor' : 'Unggah file'
    : detail?.type === 'order' ? 'Detail transaksi' : detail?.type === 'batch' ? 'Detail batch'
    : tab === 'audit' ? 'Audit data marketplace' : tab === 'orders' ? 'Transaksi marketplace' : tab === 'history' ? 'Riwayat impor' : 'Marketplace';
  const channelSelect = (value: Channel | '', update: (channel: Channel | '') => void) =>
    <OwnerSelect value={value} aria-label="Kanal marketplace" onChange={event => update(event.target.value as Channel | '')}><option value="">Semua kanal</option>{Object.entries(channels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</OwnerSelect>;

  const batchStatusSelect = (value: string, update: (status: string) => void) =>
    <OwnerSelect aria-label="Status batch" value={value} onChange={event => update(event.target.value)}>
      <option value="">Semua status</option>{Object.entries(batchNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </OwnerSelect>;

  return (
    <div className="owner-page owner-market space-y-4">
      <header className="owner-list-heading">
        <div><p className="ledger-note">Marketplace · {import.meta.env.VITE_DATA_SIMULATION === "1" ? "Data simulasi" : "Impor file"}</p><h1>{heading}</h1>
          <p className="owner-subtitle">{showImport ? 'Periksa data yang terbaca sebelum menyimpannya.' : 'Kelola file penjualan, cek kualitas data, dan telusuri asal transaksi.'}</p></div>
        {showImport || detail ? <button className="owner-control" type="button" disabled={saving} onClick={() => showImport ? closeImport() : setDetail(null)}>Kembali ke Marketplace</button>
          : <button className="owner-control owner-control-primary market-import-wide" type="button" onClick={() => setShowImport(true)}><Upload size={16} />Impor data</button>}
      </header>

      {!showImport && !detail && <nav className="owner-list-tabs market-tabs" aria-label="Halaman Marketplace">
        {tabs.map(item => <button key={item.id} type="button" aria-pressed={item.id === tab} aria-label={item.title} onClick={() => go(item.id)}>
          <span className="market-tab-long">{item.title}</span>
          <span className="market-tab-short">{item.id === "overview" ? "Ringkasan" : item.id === "history" ? "Riwayat" : "Transaksi"}</span>
        </button>)}
      </nav>}
      {!showImport && !detail && <button className="owner-control owner-control-primary market-import-compact" type="button" onClick={() => setShowImport(true)}><Upload size={16} />Impor data</button>}

      {showImport ? <section className="space-y-4" aria-busy={reading || saving}>
        {result ? <div className="owner-empty">
          <h2>{resultTitle}</h2><p>{count.format(result.orders_inserted)} baru · {count.format(result.orders_updated)} diperbarui · {count.format(result.orders_recovered)} dipulihkan · {count.format(result.orders_unchanged)} tanpa perubahan · {count.format(result.rows_skipped)} baris dilewati</p>
          <div className="owner-list-actions"><button type="button" className="owner-control" onClick={() => closeImport('history')}>Lihat riwayat impor</button>
          <button type="button" className="owner-control owner-control-primary" onClick={() => closeImport('orders')}>Lihat transaksi</button></div>
        </div> : <>
          <div className="owner-photo-drop market-drop" data-dragging={dragging}
            onDragOver={event => {
              if (!event.dataTransfer.types.includes('Files')) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = saving ? 'none' : 'copy';
              if (!saving) setDragging(true);
            }}
            onDragLeave={event => {
              if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDragging(false);
            }}
            onDrop={event => {
              if (!event.dataTransfer.types.includes('Files')) return;
              event.preventDefault();
              event.stopPropagation();
              setDragging(false);
              if (saving) return;
              if (event.dataTransfer.files.length > 1) {
                setDropMessage('Unggah satu file penjualan setiap kali.');
                return;
              }
              void chooseFile(event.dataTransfer.files[0]);
            }}>
            <button type="button" disabled={saving} className="owner-photo-picker market-file-picker" onClick={() => fileInput.current?.click()}>
              <UploadCloud size={26} aria-hidden="true" />
              <span>{file ? 'Tarik file baru ke sini atau klik untuk mengganti' : 'Tarik file ke sini atau klik untuk memilih'}</span>
              <small>XLSX atau CSV · Maks. 5 MB dan 5.000 baris</small>
            </button>
            <input hidden ref={fileInput} type="file" aria-label="File penjualan marketplace" accept=".xlsx,.csv"
              onChange={event => { void chooseFile(event.target.files?.[0]); event.target.value = ''; }} />
          </div>
          {dropMessage && <p className="ledger-note" role="alert">{dropMessage}</p>}
          {file && <div className="ledger-panel market-file-summary">
            <div><strong>{file.name}</strong><p className="ledger-note">{count.format(file.size / 1024) + ' KB' + (csv?.sheet ? ' · Sheet ' + csv.sheet : '')}</p></div>
            {autoDetected && <MarketBadge status="completed" label={channels[autoDetected] + ' terdeteksi'} />}
          </div>}
          {reading && <p role="status" className="ledger-panel">Membaca file…</p>}
          {csv && !prepared && <p role="alert" className="ledger-panel">Format belum dikenali. Gunakan file dengan ID pesanan, tanggal, produk, jumlah, serta harga satuan atau subtotal.</p>}
          {prepared && !autoDetected && <label className="market-import-channel">Pilih kanal sumber{channelSelect(importChannel, setImportChannel)}</label>}
          {prepared && <>
            <dl className="market-kpis">
              <div className="ledger-panel"><dt>Baris file</dt><dd>{count.format(csv?.rows.length ?? 0)}</dd><small>{count.format(prepared.orders.length)} pesanan valid</small></div>
              <div className="ledger-panel"><dt>Pesanan baru</dt><dd>{checked ? count.format(prepared.orders.length - duplicateTotal) : '—'}</dd><small>Dibandingkan dengan data tersimpan</small></div>
              <div className="ledger-panel"><dt>Sudah tercatat</dt><dd>{checked ? count.format(duplicateTotal) : '—'}</dd><small>Diperiksa untuk perubahan atau duplikasi</small></div>
            </dl>
            {prepared.orders.length > 0 ? <div className="market-table"><table><thead><tr><th>ID pesanan</th><th>Tanggal</th><th>Produk</th><th>Status</th><th>Subtotal produk</th><th>Pembayaran</th></tr></thead>
              <tbody>{prepared.orders.slice(previewPage * 10, (previewPage + 1) * 10).map(order => <tr key={order.external_order_id}>
                <td data-label="ID">{order.external_order_id}</td><td data-label="Tanggal">{shortDate(order.order_date)}</td><td data-label="Produk">{order.items[0].product_name}{order.items.length > 1 && <small>+{order.items.length - 1} item lain</small>}</td>
                <td data-label="Status">{order.external_order_status || '—'}</td><td data-label="Subtotal">{money(order.items.reduce((sum, item) => sum + item.line_total, 0))}</td>
                <td data-label="Pembayaran">{money(order.payment_total)}</td>
              </tr>)}</tbody></table><MarketPagination length={prepared.orders.length} page={previewPage} size={10} onPage={setPreviewPage} /></div> : <div className="owner-empty"><h2>Tidak ada pesanan valid</h2><p>Periksa tanggal, jumlah, dan konsistensi baris pesanan.</p></div>}
            <p className="market-note">{prepared.duplicates} baris identik · {prepared.errors.length} baris gagal validasi · {prepared.orders.flatMap(order => order.items).filter(item => !item.sku?.trim()).length} item tanpa SKU.</p>
            {prepared.errors.length > 0 && <p className="ledger-note">Baris bermasalah {prepared.errors.slice(0, 10).join(', ')}. Header dihitung sebagai baris 1.</p>}
            {checked?.failed && <p className="market-note">Batch lama yang gagal dapat dipulihkan dengan file ekspor lengkap.</p>}
          </>}
          {saving && <div className="ledger-panel" role="status"><strong>Menyimpan batch</strong><p className="ledger-note">Memvalidasi dan merekonsiliasi data pesanan.</p><progress aria-label="Menyimpan batch" /></div>}
          {!saving && prepared?.orders.length && importChannel && !checked && !checkError ? <p role="status" className="ledger-note">Memeriksa pesanan yang sudah tercatat…</p> : null}
          {(importError || checkError) && <p role="alert" className="ledger-panel text-rose-700">{importError || checkError}</p>}
          {checkError && <button type="button" className="owner-control" onClick={() => setRefresh(value => value + 1)}>Cek ulang</button>}
          <div className="market-import-actions"><button type="button" className="owner-control" disabled={saving} onClick={() => closeImport()}>Batal</button>
            <button type="button" className="owner-control owner-control-primary" disabled={reading || saving || !importChannel || !prepared?.orders.length || !checked}
              onClick={() => void startImport()}>{importError && prepared ? 'Coba simpan lagi' : 'Simpan ' + (prepared?.orders.length ?? 0) + ' pesanan'}</button></div>
        </>}
      </section> : detail?.type === 'order' ? <section className="space-y-4">
        <div className="ledger-panel space-y-2">
          <div className="owner-list-heading"><h2 className="ledger-heading">{detail.order.external_order_id}</h2><MarketBadge status={orderKind(detail.order)} label={detail.order.external_order_status ?? undefined} /></div>
          <p className="ledger-note">{channels[detail.order.channel]} · {timestamp(detail.order.order_date)}</p>
          <dl className="market-detail-grid">
            <div><dt>Subtotal produk</dt><dd>{money(subtotal(detail.order))}</dd></div>
            <div><dt>Pembayaran pembeli</dt><dd>{money(detail.order.payment_total)}</dd></div>
            <div><dt>Metode pembayaran</dt><dd>{detail.order.payment_method || '—'}</dd></div>
            <div><dt>Kurir</dt><dd>{detail.order.shipping_courier || '—'}</dd></div>
            <div><dt>Status retur</dt><dd>{detail.order.return_status || '—'}</dd></div>
            <div><dt>Sumber batch</dt><dd>{batches.find(batch => batch.id === detail.order.batch_id)?.file_name ?? detail.order.batch_id}</dd></div>
          </dl>
        </div>
        <div className="market-table"><table><thead><tr><th>Produk</th><th>SKU</th><th>Pasang</th><th>Retur</th><th>Subtotal</th></tr></thead>
          <tbody>{detail.order.marketplace_order_items.map((item, index) => <tr key={index}>
            <td data-label="Produk">{item.product_name}<small>{item.variation}</small></td><td data-label="SKU">{item.sku || '—'}</td><td data-label="Pasang">{count.format(item.quantity)}</td>
            <td data-label="Retur">{item.returned_quantity ?? '—'}</td><td data-label="Subtotal">{money(item.line_total)}</td>
          </tr>)}</tbody></table></div>
        <p className="market-note">Subtotal produk berbeda dari pembayaran pembeli. Nilai pengembalian dana dan settlement belum tersedia.</p>
      </section> : detail?.type === 'batch' ? <section className="space-y-4">
        <div className="ledger-panel space-y-3">
          <div className="owner-list-heading"><h2 className="ledger-heading wrap-anywhere">{detail.batch.file_name}</h2>
            <MarketBadge status={detail.batch.status} label={batchNames[detail.batch.status]} /></div>
          <p className="ledger-note">{channels[detail.batch.channel]} · {timestamp(detail.batch.created_at)} · {detail.batch.id}</p>
          <dl className="market-detail-grid">
            <div><dt>Periode transaksi</dt><dd>{batchPeriod(detail.batch.id)}</dd></div><div><dt>Baris file</dt><dd>{detail.batch.row_count ?? '—'}</dd></div>
            <div><dt>Pesanan baru / item baru</dt><dd>{detail.batch.orders_inserted} / {detail.batch.items_inserted}</dd></div>
            <div><dt>Baris dilewati</dt><dd>{detail.batch.rows_skipped}</dd></div>
            <div><dt>Ukuran sumber</dt><dd>{detail.batch.file_size_bytes ? count.format(detail.batch.file_size_bytes / 1024) + ' KB' : '—'}</dd></div>
          </dl>
          {detail.batch.recovery_result && <p className="ledger-note">{detail.batch.recovery_result.orders_updated} diperbarui · {detail.batch.recovery_result.orders_recovered} dipulihkan · {detail.batch.recovery_result.orders_unchanged} tanpa perubahan</p>}
          {detail.batch.error_message && <p role="alert" className="text-rose-700">{detail.batch.error_message}</p>}
        </div>
        <p className="market-note">Riwayat menyimpan nama dan ukuran sumber. Berkas asli belum tersedia untuk diunduh.</p>
        <div className="owner-list-actions">
          <button type="button" className="owner-control" onClick={() => go('orders', detail.batch.channel, detail.batch.id)}>Lihat transaksi batch</button>
          {detail.batch.status !== 'completed' && <button type="button" className="owner-control text-rose-700" disabled={removing} onClick={() => void deleteBatch(detail.batch)}>Hapus batch</button>}
        </div>
      </section> : tab === 'history' ? <section className="space-y-3">
        <div className="owner-list-toolbar"><div className="owner-list-filter-row market-filters">
          <label className="owner-search"><Search size={16} /><input type="search" aria-label="Cari nama file atau batch" placeholder="Cari nama file atau batch" value={historySearch}
            onChange={event => { setHistorySearch(event.target.value); setBatchPage(0); }} /></label>
          <div className="catalog-filter-wide owner-list-actions">
            {channelSelect(historyChannel, value => { setHistoryChannel(value); setBatchPage(0); })}
            {batchStatusSelect(historyStatus, value => { setHistoryStatus(value); setBatchPage(0); })}
          </div>
          <button type="button" className="owner-control catalog-filter-mobile" onClick={() => setHistoryDraft({ channel: historyChannel, status: historyStatus })}><SlidersHorizontal size={16} />Filter</button>
        </div></div>
        {historyLoading ? <p role="status" className="ledger-panel">Memuat riwayat…</p>
          : historyError ? <div className="owner-empty"><p role="alert">{historyError}</p><button className="owner-control" type="button" onClick={() => setRefresh(value => value + 1)}>Muat ulang</button></div>
          : !visibleBatches.length ? <div className="owner-empty"><h2>{batches.length ? 'Batch tidak ditemukan' : 'Belum ada riwayat impor'}</h2><p>{batches.length ? 'Coba kata kunci atau filter lain.' : 'Unggah file penjualan untuk memulai.'}</p></div> :
            <div className="market-table"><table><thead><tr><th>File / batch</th><th>Kanal</th><th>Diimpor</th><th>Periode</th><th>Pesanan / item</th><th>Dilewati</th><th>Status</th><th>Aksi</th></tr></thead>
              <tbody>{visibleBatches.slice(batchPage * 20, (batchPage + 1) * 20).map(batch => <tr key={batch.id}>
                <td data-label="File"><span>{batch.file_name}</span><small>{batch.id.slice(0, 8)}</small></td><td data-label="Kanal">{channels[batch.channel]}</td>
                <td data-label="Diimpor">{timestamp(batch.created_at)}</td><td data-label="Periode">{batchPeriod(batch.id)}</td><td data-label="Pesanan / item">{batch.orders_inserted} / {batch.items_inserted}</td>
                <td data-label="Dilewati">{batch.rows_skipped}</td><td data-label="Status"><MarketBadge status={batch.status} label={batchNames[batch.status]} /></td>
                <td><button className="market-link" type="button" onClick={() => setDetail({ type: 'batch', batch })}>Lihat batch</button></td>
              </tr>)}</tbody></table><MarketPagination length={visibleBatches.length} page={batchPage} size={20} onPage={setBatchPage} /></div>}
        <p className="market-note">Status batch dipisahkan dari status pesanan. Batch gagal atau masih diproses tidak masuk laporan transaksi.</p>
      </section> : loading ? <p className="ledger-panel" role="status">Memuat data marketplace…</p> : error ? (
        <div className="owner-empty"><h2>Data marketplace belum tersedia</h2><p role="alert">{error}</p><div className="owner-list-actions"><button type="button" className="owner-control" onClick={() => setRefresh(value => value + 1)}>Muat ulang</button>{tab === "orders" && <button type="button" className="owner-control" onClick={() => setDraft({ ...filters, channel })}>Ubah filter</button>}</div></div>
      ) : tab === 'orders' ? <section className="space-y-3">
        {importNotice && <p className="market-note" role="status">{importNotice}</p>}
        <div className="owner-list-toolbar"><div className="owner-list-filter-row market-filters">
          <label className="owner-search"><Search size={16} /><input type="search" aria-label="Cari ID, produk, atau SKU" placeholder="Cari ID, produk, atau SKU" value={orderSearch}
            onChange={event => { setOrderSearch(event.target.value); setOrderPage(0); }} /></label>
          <div className="catalog-filter-wide owner-list-actions">{channelSelect(channel, value => go('orders', value))}</div>
          <button type="button" aria-label="Filter transaksi" aria-haspopup="dialog" className="owner-control" onClick={() => setDraft({ ...filters, channel })}><SlidersHorizontal size={16} />Filter</button>
          <button type="button" className="owner-control" onClick={() => setColumnDialog(true)}>Kolom</button>
        </div></div>
        <div className="owner-list-meta"><div>
          <span>{count.format(visibleOrders.length)} transaksi · {from || until ? (from ? shortDate(from) : 'Awal data') + ' – ' + (until ? shortDate(until) : 'Akhir data') : batchFilter ? 'Batch terpilih' : 'Semua tanggal'}</span>
          {(from || until || batchFilter) && <button type="button" className="market-link ml-3" onClick={() => { setOrderSearch(''); setImportNotice(''); applyFilters(defaults); }}>Lihat semua tanggal</button>}
        </div>
          <OwnerSelect aria-label="Transaksi per halaman" value={size} onChange={event => { setSize(Number(event.target.value)); setOrderPage(0); }}><option value={10}>10 / halaman</option><option value={20}>20 / halaman</option><option value={50}>50 / halaman</option></OwnerSelect></div>
        {visibleOrders.length ? <div className="market-table"><table><thead><tr><th>ID pesanan</th><th>Kanal</th><th>Tanggal</th><th>Produk</th>{columns.includes('units') && <th>Pasang</th>}<th>Status</th><th>Subtotal produk</th>
          {columns.includes('sku') && <th>SKU referensi</th>}{columns.includes('payment') && <th>Pembayaran</th>}<th>Aksi</th></tr></thead>
          <tbody>{visibleOrders.slice(orderPage * size, (orderPage + 1) * size).map(order => {
            const first = order.marketplace_order_items[0];
            return <tr key={order.id}>
              <td data-label="ID pesanan">{order.external_order_id}</td><td data-label="Kanal">{channels[order.channel]}</td><td data-label="Tanggal">{shortDate(order.order_date)}</td>
              <td data-label="Produk">{first?.product_name || '—'}<small>{first?.variation}</small></td>
              {columns.includes('units') && <td data-label="Pasang">{count.format(order.marketplace_order_items.reduce((sum, item) => sum + item.quantity, 0))}</td>}
              <td data-label="Status"><MarketBadge status={orderKind(order)} label={order.external_order_status ?? undefined} /></td><td data-label="Subtotal">{money(subtotal(order))}</td>
              {columns.includes('sku') && <td data-label="SKU">{first?.sku || 'Tanpa SKU'}</td>}{columns.includes('payment') && <td data-label="Pembayaran">{money(order.payment_total)}</td>}
              <td><button type="button" className="market-link" onClick={() => setDetail({ type: 'order', order })}>Detail</button></td>
            </tr>;
          })}</tbody></table><MarketPagination length={visibleOrders.length} page={orderPage} size={size} onPage={setOrderPage} /></div> :
          <div className="owner-empty"><h2>{channel && !coverage.some(row => row.channel === channel) ? 'Belum ada data ' + channels[channel] : 'Transaksi tidak ditemukan'}</h2>
            <p>Ubah filter atau unggah file penjualan.</p><button type="button" className="owner-control" onClick={() => { setOrderSearch(''); applyFilters(defaults); }}>Reset filter</button></div>}
      </section> : tab === 'audit' ? <section className="space-y-3">
        <div className="ledger-panel"><h2 className="ledger-heading">Kualitas data pada periode ini</h2><p>{count.format(missingSku)} item tanpa SKU referensi. Item tetap tercatat di transaksi.</p></div>
        <div className="ledger-panel"><h2 className="ledger-heading">Definisi laporan</h2><p>{productSubtotalBasis} Pembayaran ditampilkan bila tersedia di sumber.</p></div>
        <div className="ledger-panel"><h2 className="ledger-heading">Cakupan data</h2><p>Berkas asli, nilai pengembalian dana dan settlement belum tersedia. Data retur hanya tampil jika dicatat oleh sumber.</p></div>
      </section> : <section className="space-y-4">
        <dl className="market-kpis market-overview-kpis">
          <div className="ledger-panel"><dt>Pesanan tercatat</dt><dd>{count.format(recorded)}</dd><small>{count.format(totals?.completed ?? 0)} selesai · {count.format(totals?.cancelled ?? 0)} batal</small></div>
          <div className="ledger-panel"><dt>Subtotal produk selesai</dt><dd>{money(totals?.sales)}</dd><small>Dari {count.format(totals?.completed ?? 0)} pesanan selesai</small></div>
          <div className="ledger-panel"><dt>Pembayaran pembeli</dt><dd>{money(totals?.payments)}</dd><small>Tercatat untuk {count.format(totals?.payment_orders ?? 0)} pesanan selesai</small></div>
        </dl>
        {scope && overview && <MarketplaceTrend coverage={coverage} scope={scope} points={overview.trend} orders={orders} isCompleted={isCompletedOrder} />}
        <div className="market-table market-channel-table">
          <div className="market-table-heading"><h2>Kanal marketplace</h2><p className="ledger-note">Cakupan berdasarkan batch impor yang selesai.</p></div>
          <table><thead><tr><th>Kanal</th><th>Cakupan periode</th><th>Pesanan tercatat</th><th>Impor terakhir</th><th>Kondisi data</th><th>Aksi</th></tr></thead>
            <tbody>{[...new Set<Channel>([...comparedChannels, ...coverage.map(row => row.channel as Channel)])].map(key => {
              const range = coverage.find(row => row.channel === key);
              const last = batches.find(batch => batch.channel === key && batch.status === 'completed');
              return <tr key={key}><td data-label="Kanal"><span className="market-channel"><span data-channel={key}>{channels[key].slice(0, 1)}</span>{channels[key]}</span></td>
                <td data-label="Cakupan">{range ? shortDate(range.first_day) + " – " + shortDate(range.last_day) : <span className="market-channel-empty">Belum ada data</span>}
                  {range && <span className="market-channel-mobile-count"> · {count.format(orders.filter(order => order.channel === key).length)} pesanan</span>}
                </td>
                <td data-label="Pesanan">{range ? count.format(orders.filter(order => order.channel === key).length) : '—'}</td>
                <td data-label="Impor terakhir" data-empty={!last}>{timestamp(last?.created_at)}</td><td data-label="Kondisi"><MarketBadge status={range ? 'completed' : 'other'} label={range ? 'Data tersedia' : 'Belum ada data'} /></td>
                <td className="market-channel-action"><button type="button" className="owner-control" aria-label={'Lihat ' + channels[key]} onClick={() => go('orders', key)}><FigCraftIcon name="chevron" size={12} />Lihat</button></td></tr>;
            })}</tbody></table>
        </div>
        <div className="market-support">
          <div className="ledger-panel"><h2 className="ledger-heading">Kualitas data</h2><p className="ledger-note">{count.format(missingSku)} item tanpa SKU referensi dalam periode laporan.</p><button type="button" className="owner-control mt-3" onClick={() => go('audit')}>Lihat audit</button></div>
          <div className="ledger-panel"><h2 className="ledger-heading">Impor terakhir</h2><p className="ledger-note">{latest ? latest.file_name : 'Belum ada batch impor.'}</p>
            {latest && <button type="button" className="owner-control mt-3" onClick={() => setDetail({ type: 'batch', batch: latest })}>Lihat batch</button>}</div>
        </div>
        <p className="market-note">{shortDate(scope?.from)} – {shortDate(scope?.until)} · Data bersumber dari batch yang selesai diimpor. {productSubtotalBasis}</p>
      </section>}

      {historyDraft && <OwnerDialog title="Filter riwayat impor" onClose={() => setHistoryDraft(null)}>
        <div className="owner-filter-fields">
          <label>Kanal{channelSelect(historyDraft.channel, value => setHistoryDraft({ ...historyDraft, channel: value }))}</label>
          <label>Status{batchStatusSelect(historyDraft.status, value => setHistoryDraft({ ...historyDraft, status: value }))}</label>
        </div>
        <footer className="owner-dialog-actions"><button type="button" className="owner-control" onClick={() => setHistoryDraft({ channel: '', status: '' })}>Reset</button>
          <button type="button" className="owner-control owner-control-primary" onClick={() => { setHistoryChannel(historyDraft.channel); setHistoryStatus(historyDraft.status); setBatchPage(0); setHistoryDraft(null); }}>Terapkan</button></footer>
      </OwnerDialog>}
      {draft && <OwnerDialog title="Filter transaksi" onClose={() => setDraft(null)}>
        <div className="owner-filter-fields">
          <label>Kanal{channelSelect(draft.channel, value => setDraft({ ...draft, channel: value }))}</label>
          <label>Dari tanggal<input type="date" value={draft.from} onChange={event => setDraft({ ...draft, from: event.target.value })} /></label>
          <label>Sampai tanggal<input type="date" value={draft.until} onChange={event => setDraft({ ...draft, until: event.target.value })} /></label>
          <label>Status<OwnerSelect value={draft.status} aria-label="Status transaksi" onChange={event => setDraft({ ...draft, status: event.target.value as Filter['status'] })}>
            <option value="">Semua status</option>{Object.entries(transactionStatuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </OwnerSelect></label>
          <label>Urutkan<OwnerSelect value={draft.sort} aria-label="Urutkan transaksi" onChange={event => setDraft({ ...draft, sort: event.target.value as Filter['sort'] })}><option value="newest">Terbaru</option><option value="oldest">Terlama</option></OwnerSelect></label>
        </div>
        <footer className="owner-dialog-actions"><button type="button" className="owner-control" onClick={() => setDraft(defaults)}>Reset</button>
          <button type="button" className="owner-control owner-control-primary" disabled={invalidDraftDates} onClick={() => applyFilters(draft)}>Terapkan</button></footer>
        {invalidDraftDates && <p className="mt-3 text-sm text-rose-700" role="alert">Pilih tanggal akhir setelah atau sama dengan tanggal awal.</p>}
      </OwnerDialog>}
      {columnDialog && <OwnerDialog title="Kolom transaksi" onClose={() => setColumnDialog(false)}>
        <div className="owner-dialog-menu">{optionalColumns.map(column => <label className="owner-control" key={column.id}>
          <input type="checkbox" checked={columns.includes(column.id)} onChange={event => setColumns(current => event.target.checked ? [...current, column.id] : current.filter(id => id !== column.id))} />{column.name}
        </label>)}</div>
        <footer className="owner-dialog-actions"><button type="button" className="owner-control owner-control-primary" onClick={() => setColumnDialog(false)}>Selesai</button></footer>
      </OwnerDialog>}
      {feedback.dialog}
    </div>
  );
}
