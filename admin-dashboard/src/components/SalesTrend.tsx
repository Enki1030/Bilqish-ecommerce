import { useId, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent } from 'react';
import { rupiah } from '../lib/marketplace';
import { chartPeriod, metrics } from '../lib/salesAnalytics';
import type { Bucket, Metric, TrendPoint } from '../lib/salesAnalytics';

const compact = new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 });
const number = new Intl.NumberFormat('id-ID');
const axisNumber = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 3 });
const rupiahAxisUnits = [{ value: 1e9, unit: 'miliar rupiah' }, { value: 1e6, unit: 'juta rupiah' }, { value: 1e3, unit: 'ribu rupiah' }];
const longMonth = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const shortMonth = new Intl.DateTimeFormat('id-ID', { month: 'short', timeZone: 'UTC' });
const chartWidth = 800;
const chartHeight = 224;
const top = 12;
const bottom = 212;

export type ChartSeries = { label: string; key: string; rows?: TrendPoint[] };

export function SalesTrend({ points, previous, metric, bucket, label = metrics[metric], compact: short = false, presentation, channels, series }: {
  points: TrendPoint[];
  previous?: TrendPoint[];
  metric: Metric;
  bucket: Bucket;
  label?: string;
  compact?: boolean;
  presentation?: 'line' | 'bar';
  channels?: { websiteAvailable: boolean; marketplace?: TrendPoint[] };
  series?: ChartSeries[];
}) {
  const [cursor, setCursor] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const touchPointer = useRef<number | null>(null);
  const fillId = useId();
  const revealId = fillId + '-reveal';
  const count = points.length;
  const secondary = channels?.marketplace;
  const multiSeries = Boolean(channels || series);
  const sources = series ?? (channels ? [
    { label: 'Website', key: 'website', rows: channels.websiteAvailable ? points : undefined },
    { label: 'Marketplace', key: 'marketplace', rows: secondary },
  ] : []);
  const scaleRows = series ? sources.flatMap(source => source.rows ?? []) : [...points, ...(previous ?? []), ...(secondary ?? [])];
  const peak = Math.max(1, ...scaleRows.map(point => point[metric]));
  const magnitude = 10 ** Math.floor(Math.log10(peak / 4));
  const ceiling = 4 * Math.max(1, Math.ceil(peak / 4 / magnitude) * magnitude);
  const axisUnit = metric === 'sales' ? rupiahAxisUnits.find(unit => ceiling >= unit.value) ?? { value: 1, unit: 'rupiah' } : undefined;
  const edge = 12;
  const barWidth = (chartWidth - 2 * edge) / count * 0.70;
  const inset = presentation === 'bar' ? edge + barWidth / 2 : edge;
  const x = (index: number, size: number) => size > 1
    ? inset + index / (size - 1) * (chartWidth - 2 * inset) : chartWidth / 2;
  const y = (value: number) => bottom - value / ceiling * (bottom - top);
  const path = (rows: TrendPoint[], smooth = false) => rows.map((point, index) => {
    const px = x(index, rows.length);
    const py = y(point[metric]);
    if (index === 0) return 'M ' + px + ' ' + py;
    if (!smooth) return 'L ' + px + ' ' + py;
    const previousX = x(index - 1, rows.length);
    const previousY = y(rows[index - 1][metric]);
    const offset = (px - previousX) * 0.4;
    return ['C', previousX + offset, previousY, px - offset, py, px, py].join(' ');
  }).join(' ');
  const seriesPath = path(points, presentation === 'line');
  const areaPath = count > 1 ? `${seriesPath} L ${x(count - 1, count)} ${bottom} L ${x(0, count)} ${bottom} Z` : '';
  const active = Math.min(hover ?? cursor ?? count - 1, count - 1);
  const showDetails = hover !== null || cursor !== null;
  const chosen = points[active];
  const comparison = previous?.[Math.round(active / Math.max(1, count - 1) * (previous.length - 1))];
  const format = metric === 'sales' ? rupiah : number;
  const values = sources.map(source => source.rows?.[active]?.[metric]);
  const observed = values.filter(value => value != null);
  const total = observed.length && (series || observed.length === 2) ? observed.reduce((sum, value) => sum + value, 0) : undefined;
  const period = multiSeries && bucket === 'month' ? longMonth.format(new Date(chosen.bucket)) : chartPeriod(chosen.bucket, bucket);
  const selectedX = x(active, count) / chartWidth * 100 + '%';
  const barGap = Math.min(12, barWidth * .11);
  const seriesCount = Math.max(1, series ? sources.filter(source => source.rows).length : sources.length);
  const groupGap = series ? Math.min(7, barWidth * 0.065) : barGap;
  const channelBarWidth = (barWidth - groupGap * (seriesCount - 1)) / seriesCount;
  const tickIndexes = presentation && bucket === 'month' && count <= 6 ? points.map((_, index) => index)
    : [...new Set([0, Math.round((count - 1) / 3), Math.round((count - 1) * 2 / 3), count - 1])];

  function indexAtPointer(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!bounds.width || event.clientY < bounds.top || event.clientY > bounds.bottom ||
      event.clientX < bounds.left || event.clientX > bounds.right) return null;
    const position = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
    const index = Math.round((position * chartWidth - inset) / (chartWidth - 2 * inset) * (count - 1));
    return Math.max(0, Math.min(count - 1, index));
  }

  function finishTouch(event: PointerEvent<HTMLDivElement>) {
    if (touchPointer.current !== event.pointerId) return;
    touchPointer.current = null;
    setHover(null);
  }

  return (
    <div className={short ? 'space-y-2' : 'space-y-4'}>
      {multiSeries ? <div className="summary-chart-meta">
        {axisUnit && <p className="summary-axis-unit">Dalam {axisUnit.unit}</p>}
        <ul className="summary-chart-legend" aria-label="Seri grafik">
          {sources.map(source => <li key={source.key} className="summary-series" data-series={source.key}>
            <span className="summary-series-dot" aria-hidden="true" />{source.label}{series && !source.rows && <small className="market-series-unavailable">Belum ada data</small>}
          </li>)}
        </ul>
      </div> : <div className="flex min-h-6 flex-wrap items-baseline gap-x-4 gap-y-1 text-[0.9375rem] tabular-nums">
        <span className={presentation ? "summary-chart-readout inline-flex items-center gap-2 text-slate-700" : "inline-flex items-center gap-2 text-slate-700"}>
          <span aria-hidden="true" className="h-0.5 w-4 bg-ledger-accent" />
          {chartPeriod(chosen.bucket, bucket)} <strong className="font-semibold text-slate-900">{format.format(chosen[metric])}</strong>
        </span>
        {comparison && <span className="inline-flex items-center gap-2 text-slate-600">
          <span aria-hidden="true" className="w-4 border-t-2 border-dashed border-ledger-slate" />
          Sebelumnya, {chartPeriod(comparison.bucket, bucket)} <strong className="font-medium">{format.format(comparison[metric])}</strong>
        </span>}
      </div>}
      <div data-channel-chart={multiSeries ? true : undefined} className="sales-chart-grid grid grid-cols-[3.5rem_minmax(0,1fr)] gap-2 sm:grid-cols-[4.5rem_minmax(0,1fr)] sm:gap-4">
        <div aria-hidden="true" className={`sales-chart-axis ledger-note relative text-right tabular-nums ${short ? 'h-44 sm:h-56' : 'h-52 sm:h-[300px]'}`}>
          {[1, 0.75, 0.5, 0.25, 0].map(tick => <span className="absolute right-0 -translate-y-1/2 whitespace-nowrap" key={tick} style={{ top: `${y(ceiling * tick) / chartHeight * 100}%` }}>
            {multiSeries && axisUnit ? <>
              <span className="summary-axis-rupiah">Rp {compact.format(tick * ceiling)}</span>
              <span className="summary-axis-number">{axisNumber.format(tick * ceiling / axisUnit.value)}</span>
            </> : <>{metric === 'sales' && 'Rp '}{compact.format(tick * ceiling)}</>}
          </span>)}
        </div>
        <div className="min-w-0 space-y-2">
          <div role="group" tabIndex={0} aria-label={`Grafik ${label}. Gunakan panah kiri dan kanan untuk membaca periode.`}
            className={`sales-chart-plot relative rounded-md ${short ? 'h-44 sm:h-56' : 'h-52 sm:h-[300px]'}`}
            onPointerDown={event => {
              if (event.pointerType !== 'mouse') {
                if (touchPointer.current !== null) return;
                event.preventDefault();
                touchPointer.current = event.pointerId;
                event.currentTarget.setPointerCapture(event.pointerId);
              }
              setCursor(null);
              setHover(indexAtPointer(event));
            }}
            onPointerMove={event => {
              if (event.pointerType === 'mouse' || touchPointer.current === event.pointerId) {
                setHover(indexAtPointer(event));
              }
            }}
            onPointerUp={finishTouch}
            onPointerCancel={finishTouch}
            onLostPointerCapture={finishTouch}
            onPointerLeave={event => { if (event.pointerType === 'mouse') setHover(null); }}
            onBlur={() => setCursor(null)}
            onKeyDown={event => {
              if (event.key === 'Escape') { setCursor(null); setHover(null); }
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
              event.preventDefault();
              setHover(null);
              setCursor(Math.max(0, Math.min(count - 1, active + (event.key === 'ArrowRight' ? 1 : -1))));
            }}>
            {multiSeries && showDetails && <div className="summary-series-tooltip" style={{ "--selected-x": selectedX } as CSSProperties}>
            <p className="font-semibold">{period}</p>
            <dl>
              {sources.map((source, index) => <div key={source.key} className="summary-tooltip-row summary-series" data-series={source.key}>
                <dt><span className="summary-series-dot" aria-hidden="true" />{source.label}</dt>
                <dd>{values[index] == null ? '—' : format.format(values[index])}</dd>
              </div>)}
              <div className="summary-tooltip-row summary-tooltip-total"><dt>Total</dt><dd>{total == null ? '—' : format.format(total)}</dd></div>
            </dl>
            </div>}
            <span className="sr-only" aria-live="polite">{showDetails || !multiSeries ? period : null}
              {multiSeries ? showDetails && sources.map((source, index) => ' · ' + source.label + ' ' + (values[index] == null ? 'tidak tersedia' : format.format(values[index]))).join('')
                : ' ' + format.format(chosen[metric])}
              {showDetails && total != null && ' · Total ' + format.format(total)}
              {comparison && ` · Sebelumnya, ${chartPeriod(comparison.bucket, bucket)} ${format.format(comparison[metric])}`}
            </span>
            <svg key={[presentation, metric, points[0].bucket, points.at(-1)?.bucket, count].join(':')} aria-hidden="true" viewBox={`0 0 ${chartWidth} ${chartHeight}`} preserveAspectRatio="none" className="block h-full w-full">
              <defs>
                <clipPath id={revealId}><rect className="sales-line-reveal" width={chartWidth} height={chartHeight} /></clipPath>
                <linearGradient id={fillId} x1="0%" x2="0%" y1="0%" y2="100%">
                  <stop offset="0%" stopColor="var(--color-ledger-accent)" stopOpacity=".18" />
                  <stop offset="100%" stopColor="var(--color-ledger-accent)" stopOpacity=".015" />
                </linearGradient>
              </defs>
              {!multiSeries && presentation !== 'bar' && areaPath && <path d={areaPath} fill={`url(#${fillId})`} clipPath={`url(#${revealId})`} />}
              {[1, 0.75, 0.5, 0.25, 0].map(tick => <line key={tick} x1={0} x2={chartWidth} y1={y(ceiling * tick)} y2={y(ceiling * tick)} className="ledger-chart-grid" vectorEffect="non-scaling-stroke" />)}
              {previous && previous.length > 1 && <path d={path(previous)} clipPath={`url(#${revealId})`} fill="none" className="stroke-ledger-slate" strokeWidth="1.5" strokeDasharray="5 5" vectorEffect="non-scaling-stroke" />}
              {multiSeries && showDetails && <line x1={x(active, count)} x2={x(active, count)} y1={0} y2={bottom}
                className="summary-chart-guide" vectorEffect="non-scaling-stroke" />}
              {multiSeries ? sources.map((source, seriesIndex) => source.rows && (
                <g key={source.key} className="summary-series" data-series={source.key}>
                  {presentation === 'bar' ? source.rows.map((point, index) => (
                    <rect key={point.bucket} className="sales-bar-reveal" style={{ animationDelay: Math.min(index * 42, 420) + 'ms' }} x={x(index, count) - barWidth / 2 + (series ? sources.slice(0, seriesIndex).filter(item => item.rows).length : seriesIndex) * (channelBarWidth + groupGap)}
                      y={y(point[metric])} width={channelBarWidth} height={bottom - y(point[metric])}
                      rx={Math.min(5, channelBarWidth / 4)} fill="var(--series-color)" opacity={showDetails && index !== active ? 0.77 : 1} />
                  )) : series && source.rows.length === 1 ? <circle clipPath={`url(#${revealId})`} cx={x(0, count)} cy={y(source.rows[0][metric])} r={4} fill="var(--series-color)" />
                    : <path d={path(source.rows, true)} clipPath={`url(#${revealId})`} fill="none" stroke="var(--series-color)" strokeWidth="2"
                    strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
                </g>
              )) : presentation === 'bar' ? points.map((point, index) => (
                <rect key={point.bucket} className="sales-bar-reveal" style={{ animationDelay: Math.min(index * 42, 420) + 'ms' }} x={x(index, count) - barWidth / 2} y={y(point[metric])}
                  width={barWidth} height={bottom - y(point[metric])} rx={Math.min(5, barWidth / 4)}
                  fill="var(--color-ledger-accent)" opacity={index === active ? 1 : 0.5} />
              )) : <path d={seriesPath} clipPath={`url(#${revealId})`} fill="none" className="ledger-chart-series" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
              {!multiSeries && <line x1={x(active, count)} x2={x(active, count)} y1={top} y2={bottom} className="stroke-slate-300" vectorEffect="non-scaling-stroke" />}
            </svg>
            {multiSeries && showDetails && presentation !== 'bar' && sources.map((source, index) => values[index] != null && (
              <span key={source.key} className="summary-chart-marker summary-series" data-series={source.key} aria-hidden="true"
                style={{ left: selectedX, top: y(values[index]!) / chartHeight * 100 + "%" }} />
            ))}
            {!multiSeries && presentation !== 'bar' && <span aria-hidden="true" className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-ledger-accent shadow-sm"
              style={{ left: `${x(active, count) / chartWidth * 100}%`, top: `${y(chosen[metric]) / chartHeight * 100}%` }} />}
          </div>
          <div className={presentation ? "sales-chart-periods ledger-note relative h-5 tabular-nums" : "ledger-note flex flex-wrap justify-between gap-x-2 gap-y-1 tabular-nums"}>
            {tickIndexes.map(index => <span key={points[index].bucket} className={presentation ? "absolute -translate-x-1/2 whitespace-nowrap" : undefined} style={presentation ? { left: "clamp(12px, " + x(index, count) / chartWidth * 100 + "%, calc(100% - 12px))" } : undefined}>{presentation && bucket === 'month' && count <= 12 ? shortMonth.format(new Date(points[index].bucket)) : chartPeriod(points[index].bucket, bucket)}</span>)}
          </div>
        </div>
      </div>
    </div>
  );
}
