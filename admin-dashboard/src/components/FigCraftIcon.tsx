export type FigCraftIconName = 'wallet' | 'receipt' | 'box' | 'dashboard' | 'article' | 'cards'
  | 'marketplace' | 'calendar' | 'chevron' | 'chevron-down' | 'download' | 'bell' | 'shield';

export default function FigCraftIcon({ name, size = 18 }: { name: FigCraftIconName; size?: number }) {
  const source = import.meta.env.BASE_URL + 'icons/figcraft/' + name + '.svg';
  return <span aria-hidden="true" className="figcraft-icon"
    style={{ width: size, height: size, maskImage: 'url(' + source + ')' }} />;
}
