import { OwnerSelect } from '../components/OwnerSelect';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, SlidersHorizontal, Upload, X } from 'lucide-react';
import { SalesTrend } from '../components/SalesTrend';
import { rupiah } from '../lib/marketplace';
import {
  analyticsError, chartPeriod, currentJakartaDay, getSalesCoverage, getSalesReport, marketplaceChannels,
  metrics, offsetDay, rangeDays, salesChannels, trendBucket,
} from '../lib/salesAnalytics';
import type { Bucket, Coverage, Metric, SalesChannel, SalesReport } from '../lib/salesAnalytics';
import { buildCsvReport, downloadExcelReport, downloadReport } from '../lib/spreadsheet';
import type { ReportSheet } from '../lib/spreadsheet';

const panel = 'ledger-panel';
const field = 'ledger-button min-w-0 max-w-full';
const action = 'ledger-button';
const integer = new Intl.NumberFormat('id-ID');
const detailDate = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'UTC' });
const signedPercent = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1, signDisplay: 'exceptZero' });

const latestDay = (coverage: Coverage[], selected: SalesChannel[]) =>
  coverage.filter(item => selected.includes(item.channel)).reduce((latest, item) => item.last_day > latest ? item.last_day : latest, '');

function changeText(value: number, baseline?: number) {
  if (baseline === undefined) return '';
  if (!baseline) return value ? 'Periode sebelumnya 0' : 'Sama dengan periode sebelumnya';
  return `${signedPercent.format((value - baseline) / baseline * 100)}% vs periode sebelumnya`;
}

function exportSheets(
  report: SalesReport, previous: SalesReport | null, selected: SalesChannel[], from: string, to: string,
): ReportSheet[] {
  const totals = report.totals;
  const label = selected.map(channel => salesChannels[channel]).join(', ');
  const trendRows = (data: SalesReport, period: string) => data.trend.map(row => [period, row.bucket, row.sales, row.completed, row.units]);
  return [
    { name: 'Ringkasan', rows: [
      ['Metrik', 'Nilai'], ['Kanal', label], ['Dari tanggal (WIB)', from], ['Sampai tanggal (WIB)', to],
      ['Penjualan produk (Rp)', totals.sales], ['Pesanan selesai', totals.completed], ['Pasang terjual', totals.units],
      ['Rata-rata nilai pesanan (Rp)', totals.completed ? totals.sales / totals.completed : null],
      ['Pembayaran pembeli tercatat (Rp)', totals.payments], ['Pesanan dengan pembayaran tercatat', totals.payment_orders],
      ['Pesanan batal', totals.cancelled], ['Pesanan retur atau refund', totals.returned], ['Pesanan lainnya', totals.other],
      ['Pasang diretur pada pesanan selesai', totals.returned_units],
    ] },
    { name: 'Tren', rows: [
      ['Periode', 'Awal kelompok (WIB)', 'Penjualan produk (Rp)', 'Pesanan selesai', 'Pasang terjual'],
      ...trendRows(report, 'Dipilih'), ...(previous ? trendRows(previous, 'Sebelumnya') : []),
    ] },
    { name: 'Kanal', rows: [
      ['Kanal', 'Penjualan produk (Rp)', 'Pesanan selesai', 'Pasang terjual'],
      ...report.channels.map(row => [salesChannels[row.channel], row.sales, row.completed, row.units]),
    ] },
    { name: 'Produk', rows: [
      ['Kanal', 'Produk', 'SKU', 'Variasi', 'Penjualan produk (Rp)', 'Pasang terjual'],
      ...report.products.map(row => [salesChannels[row.channel], row.product, row.sku, row.variation, row.sales, row.units]),
    ] },
  ];
}

function RankedBar({ label, detail, value, max, amount }: { label: string; detail?: string; value: number; max: number; amount: string }) {
  return (
    <li className="min-w-0 space-y-2">
      <div className="flex items-start justify-between gap-3 text-sm">
        <div className="min-w-0">
          <p className="break-words font-medium text-slate-900">{label}</p>
          {detail && <p className="break-words text-xs text-slate-600">{detail}</p>}
        </div>
        <span className="shrink-0 text-right font-medium text-slate-800 tabular-nums">{amount}</span>
      </div>
      <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full bg-ledger-slate" style={{ width: `${value / Math.max(1, max) * 100}%` }} />
      </div>
    </li>
  );
}

export default function Analytics() {
  const filters = useRef<HTMLDialogElement>(null);
  const filterButton = useRef<HTMLButtonElement>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selected, setSelected] = useState<SalesChannel[]>(marketplaceChannels);
  const [coverage, setCoverage] = useState<Coverage[] | null>(null);
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [compare, setCompare] = useState(false);
  const [metric, setMetric] = useState<Metric>('sales');
  const [productMetric, setProductMetric] = useState<'sales' | 'units'>('units');
  const [result, setResult] = useState<{ key: string; report: SalesReport; previous: SalesReport | null } | null>(null);
  const [failure, setFailure] = useState<{ key: string; text: string } | null>(null);
  const [coverageError, setCoverageError] = useState('');
  const [reload, setReload] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [csvSheet, setCsvSheet] = useState('Tren');

  useEffect(() => {
    const controller = new AbortController();
    getSalesCoverage(controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setCoverage(data);
      setCoverageError('');
      const end = latestDay(data, marketplaceChannels) || latestDay(data, ['website']) || currentJakartaDay();
      setRange(current => current ?? { from: `${end.slice(0, 7)}-01`, to: end });
    }).catch(error => {
      if (!controller.signal.aborted) setCoverageError(analyticsError(error));
    });
    return () => controller.abort();
  }, [reload]);

  const from = range?.from ?? '';
  const to = range?.to ?? '';
  const days = rangeDays(from, to);
  const validRange = Number.isFinite(days) && days > 0 && days <= 731;
  const bucket = trendBucket(days);
  const selectedKey = selected.join(',');
  const requestKey = `${selectedKey}|${from}|${to}|${compare}|${reload}`;
  useEffect(() => {
    if (!selectedKey || !validRange) return;
    const selectedChannels = selectedKey.split(',') as SalesChannel[];
    const controller = new AbortController();
    const current = getSalesReport(selectedChannels, from, to, bucket, controller.signal);
    const prior = compare
      ? getSalesReport(selectedChannels, offsetDay(from, -days), offsetDay(from, -1), bucket, controller.signal)
      : Promise.resolve(null);
    Promise.all([current, prior]).then(([report, previous]) => {
      if (!controller.signal.aborted) setResult({ key: requestKey, report, previous });
    }).catch(error => {
      if (!controller.signal.aborted) setFailure({ key: requestKey, text: analyticsError(error) });
    });
    return () => controller.abort();
  }, [validRange, selectedKey, from, to, bucket, days, compare, requestKey]);

  const report = result?.key === requestKey ? result.report : null;
  const previous = result?.key === requestKey ? result.previous : null;
  const reportError = failure?.key === requestKey ? failure.text : '';
  const hasActivity = report && report.totals.completed + report.totals.cancelled + report.totals.returned + report.totals.other > 0;
  const dataEnd = latestDay(coverage ?? [], selected);
  const chosenCoverage = (coverage ?? []).filter(item => selected.includes(item.channel));
  const bucketLabel: Record<Bucket, string> = { day: 'Harian', week: 'Mingguan', month: 'Bulanan' };
  const allMarketplace = marketplaceChannels.every(channel => selected.includes(channel)) && !selected.includes('website');
  const hasPrevious = previous && previous.totals.completed + previous.totals.cancelled + previous.totals.returned + previous.totals.other > 0;

  function jumpToRecent(length: number) {
    const end = dataEnd || currentJakartaDay();
    setRange({ from: offsetDay(end, 1 - length), to: end });
  }

  async function exportReport(format: 'xlsx' | 'csv') {
    if (!report || exporting || !hasActivity) return;
    const name = `Ballqish-Analitik-${from}-${to}`;
    const sheets = exportSheets(report, previous, selected, from, to);
    setExporting(true);
    setExportError('');
    try {
      if (format === 'xlsx') await downloadExcelReport(sheets, name);
      else {
        const sheet = sheets.find(item => item.name === csvSheet);
        if (sheet) downloadReport(buildCsvReport(sheet.rows), `${name}-${sheet.name}.csv`, 'text/csv;charset=utf-8');
      }
    } catch {
      setExportError('Laporan gagal diunduh. Coba lagi.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-5 sm:space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="ledger-title">Analitik penjualan</h1>
        <div className="flex flex-wrap items-center gap-2">
          {hasActivity && <a className={action} href="#unduh-laporan"><Download size={16} strokeWidth={1.5} aria-hidden="true" /> Ekspor</a>}
          <Link to="/marketplace?import=1" className={`${action} ledger-primary`}>
            <Upload size={16} strokeWidth={1.5} aria-hidden="true" /> Impor data
          </Link>
        </div>
      </header>

      {coverageError && <div role="alert" className={`${panel} text-sm text-red-800`}>
        <p>{coverageError}</p>
        <button className={`${action} mt-3`} onClick={() => setReload(value => value + 1)}>Muat ulang</button>
      </div>}
      {range && <section className="ledger-panel ledger-panel-secondary flex min-w-0 flex-wrap items-center justify-between gap-3" aria-label="Pilihan laporan aktif">
        <div className="min-w-0">
          <p className="text-[0.9375rem] font-semibold">{validRange ? `${chartPeriod(from, 'day')} – ${detailDate.format(new Date(to))}` : 'Periode belum valid'} · WIB</p>
          <p className="text-sm text-ledger-muted">{allMarketplace ? 'Semua marketplace' : selected.map(channel => salesChannels[channel]).join(', ') || 'Pilih kanal'}{compare ? ' · Dengan pembanding' : ''}</p>
        </div>
        <button ref={filterButton} type="button" className={action} aria-controls="analytics-filter" aria-expanded={filtersOpen}
          onClick={() => { filters.current?.showModal(); setFiltersOpen(true); }}>
          <SlidersHorizontal size={16} aria-hidden="true" /> Filter
        </button>
      </section>}
      {range && <dialog ref={filters} id="analytics-filter" aria-labelledby="filter-title"
        className="ledger-filter-dialog fixed max-h-[90dvh] w-full max-w-none overflow-auto rounded-t-xl border-0 bg-white p-4 backdrop:bg-black/45 sm:rounded-xl sm:p-6"
        onClose={() => { setFiltersOpen(false); filterButton.current?.focus(); }}>
        <div className="mb-4 flex justify-between gap-2">
          <h2 id="filter-title" className="text-lg font-semibold">Filter analitik</h2>
          <button type="button" className="ledger-button ledger-icon" aria-label="Tutup filter" onClick={() => filters.current?.close()}><X size={18} aria-hidden="true" /></button>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid min-w-0 gap-1 text-sm text-slate-600">Mulai (WIB)
            <input type="date" className={field} value={from} onChange={event => setRange({ from: event.target.value, to })} />
          </label>
          <label className="grid min-w-0 gap-1 text-sm text-slate-600">Sampai (WIB)
            <input type="date" className={field} value={to} onChange={event => setRange({ from, to: event.target.value })} />
          </label>
          <div className="flex flex-wrap gap-2">
            {[7, 30, 90].map(length => <button key={length} className={`${action} hover:bg-slate-50`} onClick={() => jumpToRecent(length)}>{length} hari terakhir</button>)}
          </div>
          <label className="flex min-h-11 items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" className="h-4 w-4 accent-ledger-accent" checked={compare} onChange={event => setCompare(event.target.checked)} />
            Bandingkan periode sebelumnya
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4" aria-label="Kanal penjualan">
          <button aria-pressed={allMarketplace} className={action}
            onClick={() => setSelected(marketplaceChannels)}>Semua marketplace</button>
          {(Object.keys(salesChannels) as SalesChannel[]).map(channel => {
            const enabled = selected.includes(channel);
            return <button key={channel} aria-pressed={enabled && !allMarketplace}
              className={action}
              onClick={() => setSelected(current => allMarketplace ? [channel] : enabled ? current.filter(item => item !== channel) : [...current, channel])}>
              {salesChannels[channel]}
            </button>;
          })}
        </div>
        {dataEnd && <p className="mt-3 text-xs text-ledger-muted">Transaksi terakhir pada kanal terpilih {detailDate.format(new Date(dataEnd))}</p>}
        <button type="button" className="ledger-button ledger-primary mt-4" onClick={() => filters.current?.close()}>Lihat laporan</button>
      </dialog>}

      {range && !validRange && <p role="alert" className={`${panel} text-sm text-red-800`}>Pilih rentang tanggal yang valid, maksimal 731 hari.</p>}
      {range && !selected.length && <p role="status" className={`${panel} text-sm text-slate-600`}>Pilih setidaknya satu kanal.</p>}
      {reportError && !coverageError && <div role="alert" className={`${panel} text-sm text-red-800`}>
        <p>{reportError}</p>
        <button className={`${action} mt-3`} onClick={() => setReload(value => value + 1)}>Muat ulang</button>
      </div>}
      {(!range || (selected.length > 0 && validRange && !report && !reportError)) && !coverageError &&
        <p role="status" className={`${panel} text-sm text-slate-600`}>Memuat penjualan…</p>}

      {report && !hasActivity && <div className={`${panel} space-y-2`}>
        <h2 className="font-semibold">Belum ada pesanan pada periode ini</h2>
        <p className="text-sm text-slate-600">Ubah periode, pilih kanal lain, atau impor laporan penjualan.</p>
        {!chosenCoverage.length && <p className="text-sm text-slate-600">Belum ada data untuk kanal terpilih.</p>}
      </div>}
      {report && hasActivity && (() => {
        const { totals } = report;
        const avg = totals.completed ? totals.sales / totals.completed : null;
        const previousTotals = hasPrevious ? previous?.totals : undefined;
        const baselineAvg = previousTotals?.completed ? previousTotals.sales / previousTotals.completed : undefined;
        const cards = [
          { label: metrics.sales, value: rupiah.format(totals.sales), numeric: totals.sales, baseline: previousTotals?.sales },
          { label: metrics.completed, value: integer.format(totals.completed), numeric: totals.completed, baseline: previousTotals?.completed },
          { label: metrics.units, value: integer.format(totals.units), numeric: totals.units, baseline: previousTotals?.units },
          { label: 'Rata-rata nilai pesanan', value: avg === null ? '—' : rupiah.format(avg), numeric: avg, baseline: baselineAvg },
        ];
        const topProducts = [...report.products].sort((a, b) => b[productMetric] - a[productMetric]).slice(0, 8);
        const detail = [
          ['Selesai', totals.completed], ['Batal', totals.cancelled], ['Retur atau refund', totals.returned], ['Status lain', totals.other],
        ] as const;
        const maxStatus = Math.max(...detail.map(([, count]) => count));
        return <>
          <dl className="ledger-kpis ledger-kpis-report rounded-xl border border-ledger-line bg-ledger-paper">
            {cards.map(card => <div key={card.label} className="ledger-kpi">
              <dt>{card.label}</dt>
              <dd className="ledger-kpi-value">{card.value}</dd>
              {card.numeric !== null && card.baseline !== undefined &&
                <dd className="ledger-note mt-1">{changeText(card.numeric, card.baseline)}</dd>}
            </div>)}
          </dl>
          <section className="ledger-panel space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="ledger-heading">Tren penjualan</h2>
                <p className="text-sm text-slate-600">{bucketLabel[bucket]} · {chartPeriod(from, 'day')} sampai {detailDate.format(new Date(to))}</p>
                {metric === 'sales' && <p className="ledger-note mt-1">Subtotal produk pada pesanan selesai, sebelum penyesuaian retur parsial</p>}
              </div>
              <div className="sm:hidden">
                <OwnerSelect className="ledger-button" aria-label="Metrik tren" value={metric}
                  onChange={event => setMetric(event.target.value as Metric)}>
                  {(Object.keys(metrics) as Metric[]).map(key => <option key={key} value={key}>{metrics[key]}</option>)}
                </OwnerSelect>
              </div>
              <div className="hidden flex-wrap gap-2 sm:flex">
                {(Object.keys(metrics) as Metric[]).map(key => <button key={key} aria-pressed={metric === key}
                  className={action}
                  onClick={() => setMetric(key)}>{metrics[key]}</button>)}
              </div>
            </div>
            {compare && !hasPrevious && <p className="text-sm text-slate-600">Belum ada transaksi pada periode pembanding.</p>}
            <SalesTrend key={requestKey} points={report.trend} previous={hasPrevious ? previous?.trend : undefined} metric={metric} bucket={bucket} />
          </section>

          <div className="grid gap-4 min-[600px]:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
            <section className="ledger-panel space-y-3">
              <h2 className="ledger-heading">Kontribusi kanal</h2>
              <ul className="space-y-4">
                {report.channels.map(row => <RankedBar key={row.channel} label={salesChannels[row.channel]}
                  detail={`${integer.format(row.completed)} pesanan selesai`} max={report.channels[0]?.sales ?? 0}
                  value={row.sales} amount={rupiah.format(row.sales)} />)}
              </ul>
            </section>
            <section className="ledger-panel space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="ledger-heading">Produk terlaris</h2>
                <OwnerSelect aria-label="Urutkan produk" className={field} value={productMetric} onChange={event => setProductMetric(event.target.value as 'sales' | 'units')}>
                  <option value="units">Pasang terjual</option>
                  <option value="sales">Penjualan produk</option>
                </OwnerSelect>
              </div>
              {topProducts.length ? <ol className="space-y-4">
                {topProducts.map((row, index) => <RankedBar key={`${row.channel}-${row.sku ?? row.product}-${index}`}
                  label={row.product} detail={[salesChannels[row.channel], row.sku, row.variation].filter(Boolean).join(' · ')}
                  max={topProducts[0][productMetric]} value={row[productMetric]}
                  amount={productMetric === 'units' ? `${integer.format(row.units)} pasang` : rupiah.format(row.sales)} />)}
              </ol> : <p className="text-sm text-slate-600">Belum ada item dari pesanan yang selesai.</p>}
            </section>
          </div>
          <div className="grid gap-4 min-[600px]:grid-cols-2">
            <section className="ledger-section space-y-3">
              <h2 className="ledger-heading">Status pesanan</h2>
              <ul className="space-y-4">
                {detail.map(([label, count]) => <RankedBar key={label} label={label} max={maxStatus} value={count} amount={integer.format(count)} />)}
              </ul>
              <p className="text-sm text-slate-600">
                {totals.payments === null ? 'Nilai pembayaran pembeli belum tersedia pada periode ini.'
                  : `Pembayaran pembeli tercatat ${rupiah.format(totals.payments)} dari ${integer.format(totals.payment_orders)} pesanan selesai.`}
                 Settlement, nilai retur, dan laba belum tersedia.
                {totals.returned_units > 0 && ` Retur pada pesanan selesai: ${integer.format(totals.returned_units)} pasang.`}
              </p>
            </section>
            <section className="ledger-section space-y-3">
              <h2 className="font-semibold">Tanggal transaksi tersedia</h2>
              <dl className="divide-y divide-slate-100 text-sm">
                {selected.map(channel => {
                  const row = chosenCoverage.find(item => item.channel === channel);
                  return <div key={channel} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2">
                    <dt className="font-medium">{salesChannels[channel]}</dt>
                    <dd className="text-slate-600 tabular-nums">{row ? `${detailDate.format(new Date(row.first_day))} – ${detailDate.format(new Date(row.last_day))}` : 'Belum ada data'}</dd>
                  </div>;
                })}
              </dl>
            </section>
          </div>
          <section id="unduh-laporan" className={`${panel} scroll-mt-20 space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-semibold">Unduh laporan</h2>
              <div className="flex flex-wrap items-center gap-2">
                <button className={action} disabled={exporting} onClick={() => void exportReport('xlsx')}><Download size={16} strokeWidth={1.5} aria-hidden="true" /> XLSX</button>
                <OwnerSelect className={field} aria-label="Tabel untuk CSV" value={csvSheet} onChange={event => setCsvSheet(event.target.value)}>
                  {['Ringkasan', 'Tren', 'Kanal', 'Produk'].map(sheet => <option key={sheet}>{sheet}</option>)}
                </OwnerSelect>
                <button className={action} disabled={exporting} onClick={() => void exportReport('csv')}><Download size={16} strokeWidth={1.5} aria-hidden="true" /> CSV</button>
              </div>
            </div>
            {exportError && <p role="alert" className="text-sm text-red-800">{exportError}</p>}
            <details className="rounded-lg border border-slate-200 px-3 text-sm">
              <summary className="cursor-pointer py-3 font-medium">Tabel tren</summary>
              <div className="max-h-72 overflow-auto pb-3" tabIndex={0} aria-label="Tabel tren penjualan">
                <table className="w-full min-w-[360px] tabular-nums">
                  <thead className="sticky top-0 bg-slate-50 text-slate-700"><tr>
                    <th className="p-2 text-left">Periode</th><th className="p-2 text-right">Penjualan</th>
                    <th className="p-2 text-right">Pesanan</th><th className="p-2 text-right">Pasang</th>
                  </tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.trend.map(row => <tr key={row.bucket}><td className="p-2">{chartPeriod(row.bucket, bucket)}</td>
                      <td className="p-2 text-right">{rupiah.format(row.sales)}</td><td className="p-2 text-right">{row.completed}</td>
                      <td className="p-2 text-right">{row.units}</td></tr>)}
                  </tbody>
                </table>
              </div>
            </details>
          </section>
        </>;
      })()}
    </div>
  );
}
