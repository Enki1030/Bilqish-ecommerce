import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { StockModeChoices, StockSizeFields, type StockMode } from './ProductStockFields';

type Stock = {
  stock_mode: StockMode;
  size: string | null;
  physical: number;
  held: number;
  available: number;
  revision: number;
};

export default function StockAllocationEditor({ productId, sizes, onModeChange }: {
  productId: string;
  sizes: string[];
  onModeChange?: (mode: Stock['stock_mode']) => void;
}) {
  const [rows, setRows] = useState<Stock[]>([]);
  const [balances, setBalances] = useState<Record<string, string>>({});
  const [distribution, setDistribution] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [readFailed, setReadFailed] = useState(false);
  const [requestedMode, setRequestedMode] = useState<StockMode>();
  const [savedStock, setSavedStock] = useState(false);
  const [fillAll, setFillAll] = useState(false);
  const [sharedStock, setSharedStock] = useState('');
  const writing = useRef(false);
  const read = useCallback(async () => {
    try {
      const { data, error } = await supabase.rpc('get_admin_stock', { product: productId });
      if (error || !Array.isArray(data)) throw error;
      const next = data as Stock[];
      setRows(next);
      setBalances(Object.fromEntries(next.map(row => [row.size ?? '', String(row.physical)])));
      setReadFailed(false);
    } catch {
      setRows([]);
      setReadFailed(true);
    }
  }, [productId]);

  useEffect(() => { void read(); }, [read]);

  async function saveStock() {
    if (writing.current) return;
    if (validation) {
      setSavedStock(false);
      setMessage(validation);
      return;
    }
    writing.current = true;
    setBusy(true);
    setMessage('');
    setSavedStock(false);
    let saved = 0;
    try {
      if (changingMode) {
        const { error } = await supabase.rpc('change_product_stock_mode', {
          product: productId, expected_revision: rows[0].revision, target_mode: changingMode,
          target_size_stock: converting ? Object.fromEntries(sizes.map((size, index) => [size, entered[index]])) : null,
        });
        if (error) throw error;
        onModeChange?.(changingMode);
      } else if (perSize && fillAll) {
        const { error } = await supabase.rpc('set_uniform_size_stock', {
          product: productId, target_stock: Number(stockValue('')), expected_revision: rows[0].revision,
        });
        if (error) throw error;
      } else {
        let revision = rows[0].revision;
        for (const row of changedRows) {
          const { data, error } = await supabase.rpc('adjust_product_stock', {
            product: productId, shoe_size: row.size, delta: Number(stockValue(row.size ?? '')) - row.physical,
            expected_revision: revision,
          });
          if (error) throw error;
          saved += 1;
          revision = data;
        }
      }
      resetSizeDraft();
      setSavedStock(true);
      setMessage('Stok berhasil disimpan.');
    } catch (error) {
      setMessage(saved ? `Stok ${saved} ukuran sudah tersimpan. Perubahan sisanya belum terkonfirmasi. Periksa stok terbaru.` :
        error && typeof error === 'object' && 'code' in error && error.code === 'PGRST202'
          ? 'Isi semua belum tersedia di database ini. Matikan centang untuk mengisi stok per ukuran.'
          : 'Stok belum dapat diperbarui. Periksa stok terbaru, stok ditahan, atau retur aktif.');
    } finally {
      await read();
      writing.current = false;
      setBusy(false);
    }
  }

  function resetSizeDraft() {
    setRequestedMode(undefined);
    setFillAll(false);
    setSharedStock('');
    setDistribution({});
  }

  function chooseMode(mode: StockMode) {
    if (busy || rows.length === 0 || mode === activeMode) return;
    resetSizeDraft();
    setSavedStock(false);
    setMessage('');
    setRequestedMode(mode);
  }

  const totals = rows.reduce((sum, row) => ({
    physical: sum.physical + Number(row.physical), held: sum.held + Number(row.held),
    available: sum.available + Number(row.available),
  }), {physical:0,held:0,available:0});
  const storedMode = rows[0]?.stock_mode;
  const activeMode = requestedMode ?? storedMode;
  const changingMode = activeMode !== storedMode ? activeMode : undefined;
  const converting = changingMode === 'per_size';
  const combining = changingMode === 'aggregate';
  const perSize = activeMode === 'per_size';
  const anyHeld = totals.held > 0;
  const stockSizes = converting ? sizes : rows.flatMap(row => row.size === null ? [] : [row.size]);
  const stockValue = (size: string) => perSize && fillAll ? sharedStock
    : converting ? distribution[size] ?? '0' : balances[size] ?? '';
  const stockMinimum = (size: string) => rows.find(row => (row.size ?? '') === size)?.held ?? 0;
  const setStockValue = (size: string, value: string) => {
    setSavedStock(false);
    setMessage('');
    if (perSize && fillAll) setSharedStock(value);
    else if (converting) setDistribution(current => ({ ...current, [size]: value }));
    else setBalances(current => ({ ...current, [size]: value }));
  };
  const valid = (size: string) => {
    const raw = stockValue(size);
    return /^\d+$/.test(raw) && Number(raw) >= stockMinimum(size) && Number(raw) <= 2147483647;
  };
  const entered = sizes.map(size => Number(stockValue(size)));
  const changedRows = rows.filter(row => Number(stockValue(row.size ?? '')) !== row.physical);
  const allocated = entered.reduce((total, value) => total + value, 0);
  let validation = '';
  if (!rows.length) validation = 'Muat stok produk terlebih dahulu.';
  else if (changingMode && anyHeld) validation = 'Mode stok tidak bisa diubah selama ada stok ditahan.';
  else if (converting && (!sizes.length || !sizes.every(valid))) validation = 'Isi stok yang valid untuk setiap ukuran.';
  else if (converting && allocated !== totals.physical) validation = `Alokasi sekarang ${allocated} dari ${totals.physical} pasang. Samakan totalnya sebelum menerapkan.`;
  else if (!changingMode && rows.some(row => !valid(row.size ?? ''))) validation = 'Isi stok dengan angka bulat dan pastikan jumlahnya mencakup stok ditahan.';
  else if (!changingMode && !changedRows.length) validation = 'Stok sudah sesuai. Tidak ada perubahan untuk disimpan.';

  return <section aria-label="Alokasi stok">
    <StockModeChoices mode={activeMode}
      disabled={busy || !rows.length} onChange={chooseMode} />
    {rows.length > 0 && <>
      <p className="product-stock-summary">Fisik {totals.physical} &nbsp; · &nbsp; Ditahan {totals.held} &nbsp; · &nbsp; Tersedia {totals.available}</p>
      {perSize ? <>
        <label className="product-stock-check">
          <input type="checkbox" checked={fillAll} disabled={busy} onChange={event => {
            setSavedStock(false);
            setMessage('');
            setSharedStock(stockValue(stockSizes[0] ?? ''));
            setFillAll(event.target.checked);
          }} /> Isi semua ukuran dengan stok yang sama
        </label>
        <StockSizeFields sizes={stockSizes} value={stockValue} minimum={stockMinimum} disabled={busy} onChange={setStockValue} />
      </> : <label className="product-stock-aggregate">Stok seluruh ukuran
        <input type="number" inputMode="numeric" min={totals.held} max={2147483647}
          step={1} disabled={busy || combining} value={combining ? totals.physical : stockValue('')} onChange={event => setStockValue('', event.target.value)} />
      </label>}
      {converting && <p className="product-stock-caption">Alokasi {allocated} dari {totals.physical} pasang. Total harus tetap sama.</p>}
      {combining && <p className="product-stock-caption">Semua stok ukuran akan digabung setelah diterapkan.</p>}
      <div className="product-stock-actions">
        <button type="button" disabled={busy} data-saved={savedStock} onClick={() => void saveStock()}>
          {busy ? 'Menerapkan…' : savedStock ? 'Stok tersimpan' : 'Terapkan stok'}
        </button>
        <p className="product-stock-caption">Stok disimpan terpisah.</p>
      </div>
    </>}
    {readFailed && <p role="status" className="product-stock-caption">Stok tidak dapat dimuat. <button type="button" onClick={() => void read()}>Muat ulang stok</button></p>}
    <p role="status" className="product-stock-notice" data-success={savedStock}>{message}</p>
  </section>;
}
