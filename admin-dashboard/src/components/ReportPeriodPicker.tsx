import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import './ReportPeriodPicker.css';

export type ReportPeriod =
  | { kind: 'all' | 'current' | 'previous' | 'year' }
  | { kind: 'custom'; from: string; to: string };

const choices = [
  ['all', 'Semua waktu'], ['current', 'Bulan ini'], ['previous', 'Bulan lalu'], ['year', 'Tahun ini'],
] as const;
const days = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const monthFormat = new Intl.DateTimeFormat('id-ID', { month: 'long', timeZone: 'UTC' });
const fullDate = new Intl.DateTimeFormat('id-ID', { dateStyle: 'full', timeZone: 'UTC' });

export function reportMonth(day: string, offset = 0) {
  const date = new Date(day.slice(0, 7) + '-01');
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 10);
}

function display(day: string) {
  return day.split('-').reverse().join('/');
}

function parse(text: string) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  if (!match) return '';
  const iso = match[3] + '-' + match[2] + '-' + match[1];
  const parsed = new Date(iso);
  return match[3] >= '0001' && Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === iso ? iso : '';
}

function formatDateInput(raw: string, deleting: boolean) {
  if (/[^\d/]/.test(raw)) return;
  const digits = raw.replaceAll('/', '');
  if (!/^(?:[0-3]|0[1-9]|[12]\d|3[01])?$/.test(digits.slice(0, 2))
    || !/^(?:[01]|0[1-9]|1[0-2])?$/.test(digits.slice(2, 4))
    || digits.length > 8) return;
  const day = digits.slice(0, 2);
  const month = digits.slice(2, 4);
  const year = digits.slice(4);
  const value = [day, month, year].filter(Boolean).join('/');
  return !deleting && (digits.length === 2 || digits.length === 4) ? value + '/' : value;
}

export function ReportPeriodPicker({ period, today, onChange }: {
  period: ReportPeriod; today: string; onChange: (period: ReportPeriod) => void;
}) {
  const [state, setState] = useState<'menu' | 'custom'>();
  const [field, setField] = useState<'from' | 'to'>('from');
  const [fromText, setFromText] = useState('');
  const [toText, setToText] = useState('');
  const [view, setView] = useState(() => reportMonth(today));
  const [showMonthFields, setShowMonthFields] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const firstDate = useRef<HTMLInputElement>(null);
  const popupId = useId();
  const headingId = useId();
  const from = parse(fromText);
  const to = parse(toText);
  const invalidDate = [from, to].some((day, index) => !day && [fromText, toText][index].length === 10);
  const problem = invalidDate ? 'Tanggal tidak valid. Periksa jumlah hari dalam bulan dan tahunnya.'
    : !from || !to ? 'Isi kedua tanggal dengan format DD/MM/YYYY.'
      : from > to ? 'Tanggal sampai harus sama dengan atau setelah tanggal dari.' : '';

  function close(restore = true) {
    setState(undefined);
    if (restore) trigger.current?.focus();
  }

  useEffect(() => {
    if (!state) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setState(undefined);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [state]);

  useEffect(() => {
    if (state === 'custom') {
      const target = window.matchMedia('(max-width: 600px)').matches ? panel.current : firstDate.current;
      target?.focus({ preventScroll: true });
    }
    if (state === 'menu') (panel.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')
      ?? panel.current?.querySelector<HTMLButtonElement>('button'))?.focus();
  }, [state]);

  const calendar = new Date(view);
  const offset = (calendar.getUTCDay() + 6) % 7;
  const next = new Date(calendar);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const count = new Date(next.valueOf() - 86_400_000).getUTCDate();
  const label = period.kind === 'custom' ? display(period.from) + ' – ' + display(period.to)
    : choices.find(choice => choice[0] === period.kind)?.[1];

  function openCustom() {
    setFromText(period.kind === 'custom' ? display(period.from) : '');
    setToText(period.kind === 'custom' ? display(period.to) : '');
    setView(reportMonth(period.kind === 'custom' ? period.from : today));
    setField('from');
    setShowMonthFields(false);
    setSubmitted(false);
    setState('custom');
  }

  function pick(day: string) {
    if (field === 'from') {
      setFromText(display(day));
      if (to && day > to) setToText('');
      setField('to');
    } else {
      setToText(display(day));
    }
  }

  return <div className="report-period" ref={root} onKeyDown={event => {
    if (event.key === 'Escape' && state) { event.preventDefault(); close(); }
    if (event.key === 'Tab' && state === 'custom' && window.matchMedia('(max-width: 600px)').matches) {
      const items = panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input, select');
      if (!items?.length) return;
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  }}>
    <button ref={trigger} type="button" className="owner-control report-period-trigger" aria-label={`Periode laporan, ${label}`}
      aria-expanded={Boolean(state)} aria-controls={state ? popupId : undefined}
      onClick={() => state ? close() : setState('menu')}>
      <span>{label}</span><ChevronDown size={15} aria-hidden="true" />
    </button>
    {state === 'menu' && <div ref={panel} id={popupId} className="report-period-menu" aria-label="Periode laporan">
      <p>Periode laporan</p>
      <div role="group" aria-label="Pilihan periode">
        {choices.map(([kind, text]) => <button key={kind} type="button" aria-pressed={period.kind === kind}
          onClick={() => { onChange({kind}); close(); }}>
          {text}{period.kind === kind && <Check size={16} aria-hidden="true" />}
        </button>)}
      </div>
      <button type="button" className="report-period-custom" onClick={openCustom}>Rentang kustom…<ChevronRight size={16} aria-hidden="true" /></button>
    </div>}
    {state === 'custom' && <>
      <div className="report-period-scrim" aria-hidden="true" onClick={() => close()} />
      <div ref={panel} id={popupId} className="report-period-calendar" role="dialog" aria-labelledby={headingId} tabIndex={-1}>
        <div className="report-period-grabber" aria-hidden="true" />
        <h2 id={headingId}>Rentang tanggal</h2>
        <form onSubmit={event => {
          event.preventDefault();
          setSubmitted(true);
          if (!problem) { onChange({kind:'custom',from,to}); close(); }
        }}>
          <div className="report-period-inputs">
            {(['from', 'to'] as const).map(item => <label key={item}>{item === 'from' ? 'Dari' : 'Sampai'}
              <input ref={item === 'from' ? firstDate : undefined} className="owner-control"
                autoComplete="off" inputMode="numeric" placeholder="DD/MM/YYYY" value={item === 'from' ? fromText : toText}
                data-active={field === item}
                onFocus={() => setField(item)}
                onChange={event => {
                  const input = event.currentTarget;
                  const raw = input.value;
                  const cursor = input.selectionStart ?? raw.length;
                  const digitsBefore = raw.slice(0, cursor).replaceAll('/', '').length;
                  const deleting = (event.nativeEvent as InputEvent).inputType?.startsWith('delete') ?? false;
                  const previous = item === 'from' ? fromText : toText;
                  const formatted = formatDateInput(raw, deleting);
                  const value = formatted ?? previous;
                  (item === 'from' ? setFromText : setToText)(value);
                  const day = parse(value);
                  if (day) setView(reportMonth(day));
                  let caret = 0;
                  for (let remaining = digitsBefore; remaining > 0 && caret < value.length; caret++) {
                    if (value[caret] !== '/') remaining--;
                  }
                  if (value[caret] === '/' && !deleting) caret++;
                  if (input.value !== value) input.value = value;
                  input.setSelectionRange(caret, caret);
                }} />
            </label>)}
          </div>
          <div className="report-period-month">
            <button type="button" className="owner-control" aria-label="Bulan sebelumnya" disabled={view === '0001-01-01'} onClick={() => setView(reportMonth(view,-1))}><ChevronLeft size={16} /></button>
            {showMonthFields ? <div className="report-period-month-fields">
              <select className="owner-control" aria-label="Bulan kalender" value={view.slice(5,7)}
                onChange={event => setView(view.slice(0,5) + event.target.value + '-01')}>
                {Array.from({length:12},(_,i) => String(i+1).padStart(2,'0')).map(value =>
                  <option key={value} value={value}>{monthFormat.format(new Date('2026-' + value + '-01'))}</option>)}
              </select>
              <input className="owner-control" aria-label="Tahun kalender" inputMode="numeric" maxLength={4}
                key={view.slice(0,4)} defaultValue={view.slice(0,4)} onBlur={event => {
                  const year = event.target.value;
                  if (/^\d{4}$/.test(year) && year >= '0001') setView(year + view.slice(4));
                  else event.target.value = view.slice(0,4);
                }} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }} />
            </div> : <button type="button" className="owner-control report-period-month-label"
              aria-label="Pilih bulan dan tahun" onClick={() => setShowMonthFields(true)}>
              {monthFormat.format(calendar)} {view.slice(0,4)}<ChevronDown size={14} aria-hidden="true" />
            </button>}
            <button type="button" className="owner-control" aria-label="Bulan berikutnya" disabled={view === '9999-12-01'} onClick={() => setView(reportMonth(view,1))}><ChevronRight size={16} /></button>
          </div>
          <div className="report-period-grid" aria-label="Tanggal pada bulan yang dipilih">
            {days.map(day => <span key={day} className="report-period-weekday">{day}</span>)}
            {Array.from({length:offset},(_,i) => <span key={'offset'+i} />)}
            {Array.from({length:count},(_,i) => {
              const day = view.slice(0,8) + String(i+1).padStart(2,'0');
              return <button key={day} type="button" className="report-period-day"
                data-range={Boolean(from && to && day >= from && day <= to)}
                aria-label={fullDate.format(new Date(day))} aria-pressed={day === from || day === to}
                onClick={() => pick(day)}>{i+1}</button>;
            })}
          </div>
          {submitted && problem && <p className="report-period-error" role="alert">{problem}</p>}
          <footer className="report-period-footer">
            <button type="button" className="owner-control" onClick={() => close()}>Batal</button>
            <button type="submit" className="owner-control owner-control-primary">Terapkan</button>
          </footer>
        </form>
      </div>
    </>}
  </div>;
}
