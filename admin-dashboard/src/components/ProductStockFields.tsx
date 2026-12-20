export type StockMode = 'aggregate' | 'per_size';

const modes = [
  { value: 'aggregate', title: 'Stok agregat', description: 'Satu stok untuk semua ukuran' },
  { value: 'per_size', title: 'Stok per ukuran', description: 'Stok terpisah untuk setiap ukuran' },
] as const;

export function StockModeChoices({ mode, disabled, onChange }: {
  mode?: StockMode;
  disabled?: boolean;
  onChange: (mode: StockMode) => void;
}) {
  return (
    <>
      <h4 className="product-stock-heading" id="product-stock-mode">Alokasi stok</h4>
      <p className="product-stock-caption" id="product-stock-help">Gunakan satu mode stok untuk model ini.</p>
      <div className="product-stock-modes" role="group" aria-labelledby="product-stock-mode" aria-describedby="product-stock-help">
        {modes.map(option => (
          <button key={option.value} type="button" aria-pressed={mode === option.value} disabled={disabled}
            onClick={() => onChange(option.value)}>
            <span><i aria-hidden="true" />{option.title}</span>
            <small>{option.description}</small>
          </button>
        ))}
      </div>
    </>
  );
}

export function StockSizeFields({ sizes, value, minimum, required, disabled, onChange }: {
  sizes: string[];
  value: (size: string) => string;
  minimum?: (size: string) => number;
  required?: boolean;
  disabled?: boolean;
  onChange: (size: string, value: string) => void;
}) {
  return <div className="product-stock-sizes">
    {sizes.map(size => (
      <label key={size}>Ukuran {size}
        <input type="number" inputMode="numeric" min={minimum?.(size) ?? 0} max={2147483647}
          step={1} required={required} disabled={disabled} value={value(size)}
          onChange={event => onChange(size, event.target.value)} />
      </label>
    ))}
  </div>;
}
