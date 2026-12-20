import { useMemo, useState } from 'react';
import { SalesTrend } from './SalesTrend';
import { channels } from '../lib/marketplace';
import type { MarketplaceRecord } from '../lib/marketplace';
import { jakartaDay, productSubtotalLabel } from '../lib/financialMetrics';
import { offsetDay, rangeDays, trendBucket } from '../lib/salesAnalytics';
import type { Coverage, TrendPoint } from '../lib/salesAnalytics';

export const comparedChannels = ['shopee', 'tokopedia', 'tiktokshop', 'lazada'] as const;
const dateLabel = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'UTC' });

export function MarketplaceTrend({ points, scope, coverage, orders, isCompleted }: {
  points: TrendPoint[];
  scope: { from: string; until: string };
  coverage: Coverage[];
  orders: MarketplaceRecord[];
  isCompleted: (order: MarketplaceRecord) => boolean;
}) {
  const [presentation, setPresentation] = useState<'bar' | 'line'>('bar');
  const bucket = trendBucket(rangeDays(scope.from, scope.until));
  const series = useMemo(() => {
    const keys = new Set(points.map(point => point.bucket));
    const totals = new Map<string, number>();
    for (const order of orders) {
      if (!isCompleted(order)) continue;
      const day = jakartaDay(order.order_date);
      if (!day || day < scope.from || day > scope.until) continue;
      const period = bucket === 'month' ? day.slice(0, 7) + '-01' : bucket === 'week'
        ? offsetDay(day, -(new Date(day).getUTCDay() + 6) % 7) : day;
      if (!keys.has(period)) continue;
      const key = order.channel + ':' + period;
      const subtotal = order.marketplace_order_items.reduce((sum, item) => sum + Number(item.line_total), 0);
      totals.set(key, (totals.get(key) ?? 0) + subtotal);
    }
    return comparedChannels.map(key => ({
      key,
      label: channels[key],
      rows: coverage.some(row => row.channel === key && row.first_day <= scope.until && row.last_day >= scope.from)
        ? points.map(point => ({ bucket: point.bucket, sales: totals.get(key + ':' + point.bucket) ?? 0, units: 0, completed: 0 }))
        : undefined,
    }));
  }, [bucket, coverage, isCompleted, orders, points, scope]);

  const from = dateLabel.format(new Date(scope.from));
  const until = dateLabel.format(new Date(scope.until));
  return <section className="ledger-panel market-chart space-y-4" aria-labelledby="market-chart-title">
    <header className="market-chart-heading">
      <div><h2 id="market-chart-title" className="ledger-heading">Tren penjualan marketplace</h2>
        <p className="ledger-note">{productSubtotalLabel} · {from === until ? from : from + ' – ' + until} (WIB)</p>
      </div>
      <div className="summary-toggle chart-mode-toggle" role="group" aria-label="Jenis grafik penjualan marketplace">
        <button type="button" aria-pressed={presentation === 'line'} onClick={() => setPresentation('line')}>Garis</button>
        <button type="button" aria-pressed={presentation === 'bar'} onClick={() => setPresentation('bar')}>Batang</button>
      </div>
    </header>
    {points.length > 0 && series.some(source => source.rows)
      ? <SalesTrend points={points} series={series} metric="sales" bucket={bucket} presentation={presentation} label="penjualan marketplace" />
      : <div className="owner-empty"><h3>Belum ada data penjualan kanal</h3><p>Impor transaksi Shopee, Tokopedia, TikTok Shop, atau Lazada untuk melihat perbandingan.</p></div>}
  </section>;
}
