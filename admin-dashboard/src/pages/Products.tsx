import { productSeo } from '../lib/productSeo';
import { PhotoDrop, PhotoProgressCard } from '../components/OwnerPhoto';
import type { PhotoProgress } from '../components/OwnerPhoto';
import { useOwnerFeedback } from '../components/OwnerFeedback';
import { readProductDraft, writeProductDraft, removeProductDraft } from '../lib/productDraft';
import { OwnerSelect } from '../components/OwnerSelect';
import StockAllocationEditor from '../components/StockAllocationEditor';
import { StockModeChoices, StockSizeFields } from '../components/ProductStockFields';
import { useState, useEffect, useMemo, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { Plus, Edit, Trash2, X, Loader2, Search, RefreshCw, SlidersHorizontal, MoreHorizontal, Box, Upload } from 'lucide-react';
import { OwnerDialog } from '../components/OwnerDialog';
import { usesBallqishSchema, supabase } from '../lib/supabase';
import { convertToWebP, ensureWebPForUpload, imageInputError } from '../lib/productImage';

interface Product {
  id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  model: string;
  model_type?: string | null;
  sizes: string[];
  image_url: string;
  gallery_urls?: string[];
  stock?: number;
  stock_mode?: 'aggregate' | 'per_size';
  sold?: number;
  cost_price?: number;
  min_stock?: number;
  weight_grams?: number;
  status?: string;
  color?: string;
  material?: string;
  marketplace_url?: string | null;
  seo_title?: string;
  seo_description?: string;
  created_at?: string;
  is_b2b?: boolean;
  insole_option_ids?: string[];
  outsole_option_ids?: string[];
}

type SearchScope = "all" | "name" | "code";
type StockFilter = "all" | "available" | "low" | "out";
type PriceRange = "all" | "0-50k" | "50k-100k" | "100k-150k" | "150k-200k" | "200k+";
type SortOrder = "newest" | "price_high" | "price_low" | "sold_high" | "sold_low" | "stock_low";
const stockTabs = [["all", "Semua"], ["available", "Tersedia"], ["low", "Menipis"], ["out", "Habis"]] as const;
const sortLabels: Record<SortOrder, string> = { newest: "Terbaru", price_high: "Harga tertinggi", price_low: "Harga terendah", sold_high: "Paling laris", sold_low: "Penjualan terendah", stock_low: "Stok paling sedikit" };
const defaultFilters = { scope: "all" as SearchScope, category: "all", stock: "all" as StockFilter, price: "all" as PriceRange, sort: "newest" as SortOrder };

const shoeCategories = {
  'Slip-on': { label: 'Slip-on', formLabel: 'Upper Non-Tali', prefix: 'G' },
  Laced: { label: 'Tali', formLabel: 'Upper Tali', prefix: 'T' },
  Perekat: { label: 'Perekat', formLabel: 'Perekat', prefix: 'P' },
  Buaya: { label: 'Buaya', formLabel: 'Buaya', prefix: 'B' },
} as const;
type ShoeCategory = keyof typeof shoeCategories;
const shoeCategoryOptions = Object.entries(shoeCategories) as [ShoeCategory, typeof shoeCategories[ShoeCategory]][];

function categoryForProduct(product: Product): ShoeCategory {
  if (Object.hasOwn(shoeCategories, product.category)) return product.category as ShoeCategory;
  const prefix = (product.model_type || product.model?.[0])?.toUpperCase();
  return shoeCategoryOptions.find(([, info]) => info.prefix === prefix)?.[0] ?? 'Slip-on';
}

function stockGroup(stock: number) {
  return stock === 0 ? "out" : stock <= 5 ? "low" : "available";
}

function CatalogFilterFields({ values, onChange }: { values: typeof defaultFilters; onChange: (values: typeof defaultFilters) => void }) {
  return <>
    <label>Pencarian<OwnerSelect aria-label="Pencarian" value={values.scope} onChange={e => onChange({ ...values, scope: e.target.value as SearchScope })}>
      <option value="all">Nama atau kode</option><option value="name">Nama produk</option><option value="code">Kode model</option>
    </OwnerSelect></label>
    <label>Kategori<OwnerSelect aria-label="Kategori" value={values.category} onChange={e => onChange({ ...values, category: e.target.value })}>
      <option value="all">Semua kategori</option>
      {shoeCategoryOptions.map(([value, info]) => <option key={value} value={value}>{info.label}</option>)}
    </OwnerSelect></label>
    <label>Stok<OwnerSelect aria-label="Stok" value={values.stock} onChange={e => onChange({ ...values, stock: e.target.value as StockFilter })}>
      {stockTabs.map(([value, label]) => <option key={value} value={value}>{value === "all" ? "Semua stok" : label}</option>)}
    </OwnerSelect></label>
    <label>Harga<OwnerSelect aria-label="Harga" value={values.price} onChange={e => onChange({ ...values, price: e.target.value as PriceRange })}>
      <option value="all">Semua harga</option><option value="0-50k">Rp 0 – Rp 50.000</option><option value="50k-100k">Rp 50.000 – Rp 100.000</option>
      <option value="100k-150k">Rp 100.000 – Rp 150.000</option><option value="150k-200k">Rp 150.000 – Rp 200.000</option><option value="200k+">Di atas Rp 200.000</option>
    </OwnerSelect></label>
    <label>Urutkan<OwnerSelect aria-label="Urutkan" value={values.sort} onChange={e => onChange({ ...values, sort: e.target.value as SortOrder })}>
      {Object.entries(sortLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </OwnerSelect></label>
  </>;
}

const newProductDraft = () => ({
  category: 'Slip-on' as ShoeCategory,
  modelNumber: '',
  displayName: '',
  description: 'Sepatu Pantofel Ballqish kualitas tinggi, terbuat dari bahan sintetis premium lentur, nyaman dipakai seharian.',
  isCustomNameEdited: false,
  price: '85000',
  initialStock: '50',
  createStockMode: 'aggregate' as 'aggregate' | 'per_size',
  initialSizeStock: {} as Record<string, string>,
  fillAllStock: false,
  sharedInitialStock: '',
  costPrice: '0',
  weightGrams: '800',
  productStatus: 'active' as 'active' | 'draft' | 'archived',
  minStock: '5',
  color: 'Hitam',
  material: 'Kulit Sintetis Premium',
  marketplaceUrl: '',
  seoTitle: '',
  seoDescription: '',
  selectedSizes: ['39', '40', '41', '42', '43'],
  b2bEnabled: false,
  selectedInsoleIds: [] as string[],
  selectedOutsoleIds: [] as string[],
  newInsoleName: '',
  newInsoleFile: null as File | null,
  newOutsoleName: '',
  newOutsoleFile: null as File | null,
  imageFile: null as File | null,
  gallery: [] as File[],
});
type ProductDraft = ReturnType<typeof newProductDraft>;
type GalleryPhoto = { url: string; file?: File };

interface SoleOption {
  id: string;
  type: 'insole' | 'outsole';
  name: string;
  image_url: string;
  is_active: boolean;
  created_at?: string;
}


export default function Products() {
  const { state } = useLocation();
  const feedback = useOwnerFeedback();
  const [products, setProducts] = useState<Product[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  
  // Form State
  const [category, setCategory] = useState<ShoeCategory>('Slip-on');
  const [modelNumber, setModelNumber] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [description, setDescription] = useState('');
  const [isCustomNameEdited, setIsCustomNameEdited] = useState(false);
  const [price, setPrice] = useState('85000');
  const [editingPrice, setEditingPrice] = useState(false);
  const [formSection, setFormSection] = useState("product-information");
  const [initialStock, setInitialStock] = useState('50');
  const [createStockMode, setCreateStockMode] = useState<'aggregate' | 'per_size'>('aggregate');
  const [initialSizeStock, setInitialSizeStock] = useState<Record<string,string>>({});
  const [fillAllStock, setFillAllStock] = useState(false);
  const [sharedInitialStock, setSharedInitialStock] = useState('');
  const [costPrice, setCostPrice] = useState('0');
  const [weightGrams, setWeightGrams] = useState('800');
  const [productStatus, setProductStatus] = useState<'active' | 'draft' | 'archived'>('active');
  const [minStock, setMinStock] = useState('5');
  const [color, setColor] = useState('Hitam');
  const [material, setMaterial] = useState('Kulit Sintetis Premium');
  const [marketplaceUrl, setMarketplaceUrl] = useState('');
  const [seoTitle, setSeoTitle] = useState('');
  const [seoDescription, setSeoDescription] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState('');
  const [gallery, setGallery] = useState<GalleryPhoto[]>([]);
  const [photoProgress, setPhotoProgress] = useState<PhotoProgress | null>(null);
  const photoBusy = useRef(false);
  const previewURLs = useRef(new Set<string>());
  const draftWasEdited = useRef(false);
  const [draftUser, setDraftUser] = useState<string>();
  const [draftAvailable, setDraftAvailable] = useState(false);
  const [closing, setClosing] = useState(false);
  const [selectedSizes, setSelectedSizes] = useState<string[]>(['39', '40', '41', '42', '43']);

  // B2B + pilihan insole/outsole (global library)
  const [b2bEnabled, setB2bEnabled] = useState(false);
  const [soleOptions, setSoleOptions] = useState<SoleOption[]>([]);
  const [soleOptionsError, setSoleOptionsError] = useState('');
  const [selectedInsoleIds, setSelectedInsoleIds] = useState<string[]>([]);
  const [selectedOutsoleIds, setSelectedOutsoleIds] = useState<string[]>([]);
  const [newInsoleName, setNewInsoleName] = useState('');
  const [newInsoleFile, setNewInsoleFile] = useState<File | null>(null);
  const [newOutsoleName, setNewOutsoleName] = useState('');
  const [newOutsoleFile, setNewOutsoleFile] = useState<File | null>(null);
  const [isAddingOption, setIsAddingOption] = useState(false);
  const [soleForm, setSoleForm] = useState({ insole: false, outsole: false });
  const [soleNotice, setSoleNotice] = useState('');
  const soleBusy = useRef(false);

  // Filter & Search States
  const [searchQuery, setSearchQuery] = useState('');
  const [filters, setFilters] = useState({ ...defaultFilters, sort: (state?.sortBy === "sold_high" ? "sold_high" : "newest") as SortOrder });
  const [filterDraft, setFilterDraft] = useState<typeof defaultFilters | null>(null);
  const [actionProduct, setActionProduct] = useState<Product | null>(null);
  const { scope: searchCategory, category: filterCategory, stock: stockFilter, price: priceRange, sort: sortBy } = filters;
  const availableSizes = ['39', '40', '41', '42', '43'];
  const isAllSizesSelected = selectedSizes.length === availableSizes.length;
  const outsoleOptions = soleOptions.filter(option => option.type === 'outsole');
  const insoleOptions = soleOptions.filter(option => option.type === 'insole');

  const fetchSoleOptions = async () => {
    const { data, error } = await supabase
      .from('sole_options')
      .select('id, type, name, image_url, is_active, created_at')
      .eq('is_active', true)
      .order('created_at', { ascending: true });

    if (error) {
      console.error('Error fetching sole options:', error);
      setSoleOptionsError('Tabel sole_options belum tersedia. Jalankan SQL setup di Supabase.');
      setSoleOptions([]);
    } else {
      setSoleOptionsError('');
      setSoleOptions((data as SoleOption[]) || []);
    }
  };

  useEffect(() => {
    fetchProducts();
    fetchSoleOptions();
  }, []);

  // Sync display name automatically if admin has not custom-edited it (for new mode)
  useEffect(() => {
    if (!editingProduct && !isCustomNameEdited) {
      const { prefix } = shoeCategories[category];
      setDisplayName(modelNumber ? `${prefix}${modelNumber} Hitam` : '');
    }
  }, [category, modelNumber, isCustomNameEdited, editingProduct]);

  const fetchProducts = async () => {
    setIsLoading(true);
    const { data: prodData, error } = await (usesBallqishSchema || import.meta.env.VITE_BALLQISH_LOCAL_STOCK === '1'
      ? supabase.rpc('list_admin_products')
      : supabase
      .from('products')
      .select('*')
      .order('created_at', { ascending: false }));

    // Fetch order_items to calculate total sold per product dynamically
    const { data: itemsData } = usesBallqishSchema
      ? await supabase.from('product_sales_stats').select('product_id,total_sold')
      : await supabase.from('order_items').select('product_id,quantity');

    const soldMap: Record<string, number> = {};
    (itemsData || []).forEach((item: any) => {
      if (item.product_id) {
        soldMap[item.product_id] = (soldMap[item.product_id] || 0) +
          (usesBallqishSchema ? Number(item.total_sold) : Number(item.quantity) || 1);
      }
    });

    if (error) {
      console.error('Error fetching products:', error);
      void feedback.alert('Gagal mengambil data produk dari Supabase.');
    } else {
      const mapped = (prodData || []).map((p: any) => {
        const rawDesc = p.description || '';
        const totalSold = soldMap[p.id] || 0;

        // Sistem baru: jika kolom stock sudah ada di DB, gunakan langsung sebagai STOK TERKINI
        let currentStock: number;
        if (p.stock !== null && p.stock !== undefined) {
          currentStock = Number(p.stock);
        } else {
          // Fallback transisi jika kolom stock masih NULL sebelum backfill
          const stockMatch = rawDesc.match(/<!--STOCK:(\d+)-->/);
          const initialStk = stockMatch && stockMatch[1] ? parseInt(stockMatch[1], 10) : 50;
          currentStock = Math.max(0, initialStk - totalSold);
        }

        return {
          ...p,
          stock: currentStock,
          sold: totalSold
        };
      });
      setProducts(mapped);
    }
    setIsLoading(false);
  };

  const localPreview = (file: File) => {
    const url = URL.createObjectURL(file);
    previewURLs.current.add(url);
    return url;
  };

  useEffect(() => {
    if (!isModalOpen) {
      previewURLs.current.forEach(url => URL.revokeObjectURL(url));
      previewURLs.current.clear();
    }
  }, [isModalOpen]);

  useEffect(() => {
    const urls = previewURLs.current;
    return () => { urls.forEach(url => URL.revokeObjectURL(url)); urls.clear(); };
  }, []);

  useEffect(() => {
    let active = true;
    void supabase.auth.getSession().then(async ({ data }) => {
      const user = data.session?.user.id;
      if (!active || !user) return;
      setDraftUser(user);
      const saved = await readProductDraft<ProductDraft>(user);
      if (active) setDraftAvailable(Boolean(saved));
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  const draft = useMemo<ProductDraft>(() => ({
    category, modelNumber, displayName, description, isCustomNameEdited, price, initialStock, createStockMode, initialSizeStock, fillAllStock, sharedInitialStock, costPrice, weightGrams, productStatus, minStock, color, material, marketplaceUrl, seoTitle, seoDescription, selectedSizes, b2bEnabled, selectedInsoleIds, selectedOutsoleIds, newInsoleName, newInsoleFile, newOutsoleName, newOutsoleFile, imageFile, gallery: gallery.flatMap(photo => photo.file ? [photo.file] : []),
  }), [category, modelNumber, displayName, description, isCustomNameEdited, price, initialStock, createStockMode, initialSizeStock, fillAllStock, sharedInitialStock, costPrice, weightGrams, productStatus, minStock, color, material, marketplaceUrl, seoTitle, seoDescription, selectedSizes, b2bEnabled, selectedInsoleIds, selectedOutsoleIds, newInsoleName, newInsoleFile, newOutsoleName, newOutsoleFile, imageFile, gallery]);
  const draftChanged = JSON.stringify(draft) !== JSON.stringify(newProductDraft());

  useEffect(() => {
    if (!isModalOpen || editingProduct || !draftUser) return;
    if (!draftChanged) {
      if (draftWasEdited.current) {
        draftWasEdited.current = false;
        void removeProductDraft(draftUser).then(() => setDraftAvailable(false)).catch(() => {});
      }
      return;
    }
    draftWasEdited.current = true;
    void writeProductDraft(draftUser, draft).then(() => setDraftAvailable(true)).catch(() => {});
  }, [isModalOpen, editingProduct, draftUser, draftChanged, draft]);

  const handleOpenAdd = async () => {
    draftWasEdited.current = false;
    let draft = newProductDraft();
    if (draftUser) {
      draft = await readProductDraft<ProductDraft>(draftUser).then(saved => saved ?? draft).catch(() => draft);
    }
    setEditingProduct(null);
    setCategory(draft.category);
    setModelNumber(draft.modelNumber);
    setDisplayName(draft.displayName);
    setDescription(draft.description);
    setIsCustomNameEdited(draft.isCustomNameEdited);
    setPrice(draft.price);
    setInitialStock(draft.initialStock);
    setCreateStockMode(draft.createStockMode ?? 'aggregate');
    setInitialSizeStock(draft.initialSizeStock ?? {});
    setFillAllStock(draft.fillAllStock ?? false);
    setSharedInitialStock(draft.sharedInitialStock ?? '');
    setCostPrice(draft.costPrice);
    setWeightGrams(draft.weightGrams);
    setProductStatus(draft.productStatus);
    setMinStock(draft.minStock);
    setColor(draft.color);
    setMaterial(draft.material);
    setMarketplaceUrl(draft.marketplaceUrl ?? '');
    setSeoTitle(draft.seoTitle);
    setSeoDescription(draft.seoDescription);
    setSelectedSizes(draft.selectedSizes);
    setB2bEnabled(draft.b2bEnabled);
    setSelectedInsoleIds(draft.selectedInsoleIds);
    setSelectedOutsoleIds(draft.selectedOutsoleIds);
    setNewInsoleName(draft.newInsoleName);
    setNewInsoleFile(draft.newInsoleFile);
    setNewOutsoleName(draft.newOutsoleName);
    setNewOutsoleFile(draft.newOutsoleFile);
    setSoleForm({ insole: Boolean(draft.newInsoleName || draft.newInsoleFile), outsole: Boolean(draft.newOutsoleName || draft.newOutsoleFile) });
    setImageFile(draft.imageFile);
    setImagePreview(draft.imageFile ? localPreview(draft.imageFile) : "");
    setGallery(draft.gallery.map(file => ({ file, url: localPreview(file) })));
    setIsModalOpen(true);
  };

  const dismissForm = async (discard: boolean) => {
    if (isSubmitting || photoBusy.current || isAddingOption || closing) return;
    setClosing(true);
    try {
      if (!editingProduct && draftUser) {
        if (discard) { await removeProductDraft(draftUser); setDraftAvailable(false); }
        else if (draftChanged) { await writeProductDraft(draftUser, draft); setDraftAvailable(true); }
      } else if (!editingProduct && !discard && draftChanged) {
        throw new Error("Draf lokal tidak tersedia");
      }
      setIsModalOpen(false);
    } catch {
      void feedback.alert("Form tetap terbuka agar isian tidak hilang.", "Draf lokal tidak dapat diperbarui");
    } finally { setClosing(false); }
  };

  const handleOpenEdit = (product: Product) => {
    setEditingProduct(product);
    setCategory(categoryForProduct(product));
    setModelNumber(product.model ? product.model.replace(/[^0-9]/g, '') : '');
    setDisplayName(product.name || '');
    
    // Extract clean description and embedded metadata if present
    const rawDesc = product.description || '';
    const cleanDesc = rawDesc.replace(/<!--(GALLERY|STOCK):[\s\S]*?-->/g, '').trim();
    setDescription(cleanDesc);

    // Extract stock from product object or embedded description tag
    let stockVal = product.stock;
    const stockMatch = rawDesc.match(/<!--STOCK:(\d+)-->/);
    if (stockMatch && stockMatch[1]) {
      stockVal = parseInt(stockMatch[1]);
    }

    setIsCustomNameEdited(true);
    setPrice((product.price || 85000).toString());
    setInitialStock((stockVal ?? 50).toString());
    setCostPrice((product.cost_price || 0).toString());
    setWeightGrams((product.weight_grams || 800).toString());
    setProductStatus((product.status as any) || 'active');
    setMinStock((product.min_stock || 5).toString());
    setColor(product.color || 'Hitam');
    setMaterial(product.material || 'Kulit Sintetis Premium');
    setMarketplaceUrl(product.marketplace_url ?? '');
    setSeoTitle(product.seo_title || '');
    setSeoDescription(product.seo_description || '');
    setSelectedSizes(product.sizes && product.sizes.length > 0 ? product.sizes : [...availableSizes]);
    setImagePreview(product.image_url || '');
    setImageFile(null);

    // Extract promo gallery URLs from column OR embedded tag
    let existingGallery: string[] = [];
    if (product.gallery_urls && Array.isArray(product.gallery_urls)) {
      existingGallery = product.gallery_urls;
    } else if (rawDesc) {
      const match = rawDesc.match(/<!--GALLERY:(.*?)-->/);
      if (match && match[1]) {
        try {
          existingGallery = JSON.parse(match[1]);
        } catch (e) {
          console.error(e);
        }
      }
    }

    setGallery(existingGallery.map(url => ({ url })));
    setB2bEnabled(product.is_b2b !== false);
    setSelectedInsoleIds(Array.isArray(product.insole_option_ids) ? product.insole_option_ids : []);
    setSelectedOutsoleIds(Array.isArray(product.outsole_option_ids) ? product.outsole_option_ids : []);
    setNewInsoleName('');
    setNewInsoleFile(null);
    setNewOutsoleName('');
    setNewOutsoleFile(null);
    setSoleForm({ insole: false, outsole: false });
    setSoleNotice('');
    setIsModalOpen(true);
  };

  // Filtered & Sorted Products Calculation
  const matchingProducts = useMemo(() => {
    return products.filter(p => {
      // 1. Search Query (Filtered by Search Category: All / Name / Code)
      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase();
        const matchName = p.name?.toLowerCase().includes(q);
        const matchModel = p.model?.toLowerCase().includes(q);
        if (searchCategory === 'name' && !matchName) return false;
        if (searchCategory === 'code' && !matchModel) return false;
        if (searchCategory === 'all' && !matchName && !matchModel) return false;
      }

      if (filterCategory !== "all" && categoryForProduct(p) !== filterCategory) return false;

      // 3. 5-Tier Price Range Filter
      const prc = p.price ?? 0;
      if (priceRange === '0-50k' && prc > 50000) return false;
      if (priceRange === '50k-100k' && (prc < 50000 || prc > 100000)) return false;
      if (priceRange === '100k-150k' && (prc < 100000 || prc > 150000)) return false;
      if (priceRange === '150k-200k' && (prc < 150000 || prc > 200000)) return false;
      if (priceRange === '200k+' && prc < 200000) return false;

      return true;
    });
  }, [products, searchQuery, searchCategory, filterCategory, priceRange]);

  const filteredProducts = useMemo(() => {
    return matchingProducts.filter(product => stockFilter === "all" || stockGroup(product.stock ?? 0) === stockFilter).sort((a, b) => {
      if (sortBy === 'price_high') return (b.price || 0) - (a.price || 0);
      if (sortBy === 'price_low') return (a.price || 0) - (b.price || 0);
      if (sortBy === 'sold_high') return (b.sold || 0) - (a.sold || 0);
      if (sortBy === 'sold_low') return (a.sold || 0) - (b.sold || 0);
      if (sortBy === 'stock_low') return (a.stock || 0) - (b.stock || 0);
      return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
    });
  }, [matchingProducts, stockFilter, sortBy]);

  const resetFilters = () => {
    setSearchQuery('');
    setFilters(defaultFilters);
  };

  const handleSelectAllSizes = () => {
    if (isAllSizesSelected) {
      setSelectedSizes([]);
    } else {
      setSelectedSizes([...availableSizes]);
    }
  };

  const toggleSize = (size: string) => {
    if (selectedSizes.includes(size)) {
      setSelectedSizes(selectedSizes.filter(s => s !== size));
    } else {
      setSelectedSizes([...selectedSizes, size]);
    }
  };

  const toggleSoleOption = (type: 'insole' | 'outsole', id: string) => {
    if (type === 'insole') {
      setSelectedInsoleIds(prev =>
        prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
      );
    } else {
      setSelectedOutsoleIds(prev =>
        prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
      );
    }
  };

  const handleAddSoleOption = async (type: SoleOption['type'], pickedFile?: File) => {
    if (soleBusy.current || photoBusy.current) return;
    const name = (type === 'insole' ? newInsoleName : newOutsoleName).trim();
    const file = pickedFile ?? (type === 'insole' ? newInsoleFile : newOutsoleFile);

    if (!name) {
      void feedback.alert(`Nama ${type} harus diisi`);
      return;
    }
    if (!file) {
      void feedback.alert(`Gambar ${type} harus diisi`);
      return;
    }

    soleBusy.current = true;
    setSoleNotice('');
    setIsAddingOption(true);
    setPhotoProgress({ title: "Menyiapkan foto", detail: file.name });
    try {
      const webpFile = await convertToWebP(file);
      setPhotoProgress({ title: "Mengunggah foto", detail: file.name });
      const filePath = `soles/${type}-${crypto.randomUUID()}.webp`;

      const { error: uploadError } = await supabase.storage
        .from('product-image')
        .upload(filePath, webpFile, {
          contentType: 'image/webp',
          upsert: false,
        });

      if (uploadError) {
        void feedback.alert(`Gambar ${type} gagal diunggah. Periksa koneksi dan akses admin.`);
        return;
      }

      const { data: urlData } = supabase.storage
        .from('product-image')
        .getPublicUrl(filePath);

      const { data, error } = await supabase
        .from('sole_options')
        .insert({
          type,
          name,
          image_url: urlData.publicUrl,
          is_active: true,
        })
        .select('id, type, name, image_url, is_active, created_at')
        .single();

      if (error || !data) {
        if (error?.code === '23505' || error?.code === '42501') {
          await supabase.storage.from('product-image').remove([filePath]);
        }
        void feedback.alert(`Pilihan ${type} gagal disimpan. Periksa nama pilihan dan coba lagi.`);
        return;
      }

      setSoleOptions(current => [...current, data as SoleOption]);
      setSoleForm(current => ({ ...current, [type]: false }));
      setSoleNotice(`${data.name} tersimpan dan dipilih untuk produk ini.`);

      if (type === 'insole') {
        setSelectedInsoleIds(prev => [...prev, data.id]);
        setNewInsoleName('');
        setNewInsoleFile(null);
      } else {
        setSelectedOutsoleIds(prev => [...prev, data.id]);
        setNewOutsoleName('');
        setNewOutsoleFile(null);
      }
      return data.id;
    } catch {
      void feedback.alert(imageInputError);
    } finally {
      soleBusy.current = false;
      setIsAddingOption(false);
      setPhotoProgress(null);
    }
  };

  function chooseSolePhoto(type: SoleOption['type'], file?: File) {
    if (!file) return;
    const insole = type === 'insole';
    (insole ? setNewInsoleFile : setNewOutsoleFile)(file);
    const name = insole ? newInsoleName : newOutsoleName;
    if (name.trim()) void handleAddSoleOption(type, file);
    else setSoleNotice(`Isi nama ${type} untuk menyimpan gambar yang sudah dipilih.`);
  }

  async function removeGlobalSole(option: SoleOption) {
    if (soleBusy.current || !await feedback.confirm(
      `Hapus ${option.name} dari pilihan semua produk? Riwayat pesanan tetap tersimpan.`,
      `Hapus ${option.type} secara global?`, 'Hapus global',
    ) || soleBusy.current) return;
    soleBusy.current = true;
    setIsAddingOption(true);
    try {
      const { error } = await supabase.from('sole_options').update({ is_active: false }).eq('id', option.id).select('id').single();
      if (error) throw error;
      setSoleOptions(current => current.filter(item => item.id !== option.id));
      setSelectedInsoleIds(current => current.filter(id => id !== option.id));
      setSelectedOutsoleIds(current => current.filter(id => id !== option.id));
      setSoleNotice(`${option.name} dihapus dari pilihan semua produk.`);
    } catch {
      void feedback.alert('Pilihan sol belum bisa dihapus. Periksa koneksi dan akses admin.');
    } finally {
      soleBusy.current = false;
      setIsAddingOption(false);
    }
  }


  const handleArchive = async (id: string, name: string) => {
    if (!(await feedback.confirm(`Arsipkan ${name} dari katalog?`, 'Arsipkan produk?', 'Arsipkan'))) return;
    const { error } = await supabase.rpc('save_admin_product', { target: id, fields: { status: 'archived' } });
    if (error) void feedback.alert('Produk gagal diarsipkan.');
    else await fetchProducts();
  };

  const handleDelete = async (id: string, name: string) => {
    if (usesBallqishSchema) {
      if (!(await feedback.confirm(
        `${name} akan dihapus permanen dari katalog dan keranjang. Rincian pesanan lama tetap tersimpan.`,
        'Hapus produk permanen?', 'Hapus permanen',
      ))) return;

      const { data, error } = await supabase.rpc('delete_admin_product', { target: id });
      if (error?.code === '55000') {
        void feedback.alert('Produk masih terkait pesanan, pengembalian, atau pembayaran yang sedang berjalan. Selesaikan prosesnya terlebih dahulu.');
      } else if (error) {
        void feedback.alert('Produk gagal dihapus. Periksa koneksi dan akses admin.');
      } else {
        await fetchProducts();
        void feedback.alert(data ? `${name} sudah dihapus permanen.` : 'Produk sudah tidak ada di katalog.', 'Hapus produk');
      }
      return;
    }
    if (!usesBallqishSchema && import.meta.env.VITE_BALLQISH_LOCAL_STOCK === '1') {
      void feedback.alert('Hapus produk belum tersedia dalam mode uji stok lokal.');
      return;
    }
    if (await feedback.confirm(`Yakin ingin menghapus produk ${name}?`, "Hapus produk?", "Hapus produk")) {
      const { data, error } = await supabase
        .from('products')
        .delete()
        .eq('id', id)
        .select('id');

      if (error) {
        void feedback.alert('Produk gagal dihapus. Periksa apakah produk masih dirujuk oleh pesanan, lalu coba lagi.');
      } else if (!data || data.length === 0) {
        void feedback.alert('Produk tidak dihapus. Periksa hak akses admin dan muat ulang daftar produk.');
      } else {
        fetchProducts();
      }
    }
  };

  const preparePhotos = async (files: File[], apply: (converted: File[]) => void) => {
    if (photoBusy.current || isSubmitting || !files.length) return;
    photoBusy.current = true;
    setPhotoProgress({ title: "Menyiapkan foto", detail: "Memeriksa dan mengonversi gambar ke WebP", done: 0, total: files.length });
    try {
      const prepared: File[] = [];
      for (const file of files) {
        prepared.push(await convertToWebP(file));
        setPhotoProgress({ title: "Menyiapkan foto", detail: file.name, done: prepared.length, total: files.length });
      }
      apply(prepared);
    } catch { void feedback.alert(imageInputError, "Foto tidak dapat dipakai"); }
    finally { photoBusy.current = false; setPhotoProgress(null); }
  };

  const handleThumbnailSelect = (files: File[]) => preparePhotos(files.slice(0, 1), ([file]) => {
    setImageFile(file);
    setImagePreview(localPreview(file));
  });
  const handleGalleryAdd = (files: File[]) => preparePhotos(files.slice(0, 6 - gallery.length), prepared => {
    const photos = prepared.map(file => ({ file, url: localPreview(file) }));
    setGallery(current => [...current, ...photos].slice(0, 6));
  });
  const replaceGalleryImage = (index: number, files: File[]) => preparePhotos(files.slice(0, 1), ([file]) => {
    const photo = { file, url: localPreview(file) };
    setGallery(current => current.map((item, position) => position === index ? photo : item));
  });
  const removeGalleryImage = (index: number) => setGallery(current => current.filter((_, position) => position !== index));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!usesBallqishSchema && import.meta.env.VITE_BALLQISH_LOCAL_STOCK === '1') {
      void feedback.alert('Di mode uji lokal, simpan perubahan stok dari panel Alokasi stok.');
      return;
    }
    if (photoBusy.current || soleBusy.current || isSubmitting || isAddingOption || closing) return;
    for (const [type, name, file] of [
      ['insole', newInsoleName, newInsoleFile],
      ['outsole', newOutsoleName, newOutsoleFile],
    ] as const) {
      if (Boolean(name.trim()) !== Boolean(file)) {
        void feedback.alert(`Lengkapi nama dan gambar ${type}, atau tutup isian kosong sebelum menyimpan produk.`);
        return;
      }
    }
    if (!modelNumber) {
      void feedback.alert('Kode Model harus diisi!');
      return;
    }
    if (!editingProduct && !imageFile) {
      void feedback.alert('Foto Thumbnail Utama harus diisi untuk produk baru!');
      return;
    }
    if (!b2bEnabled && newInsoleFile) {
      void feedback.alert('Aktifkan dukungan B2B untuk menyimpan pilihan insole yang sudah dipilih.');
      return;
    }
    if (selectedSizes.length === 0) {
      void feedback.alert('Pilih minimal 1 ukuran!');
      return;
    }

    let marketplaceLink: string | null = null;
    if (marketplaceUrl.trim()) {
      try {
        const url = new URL(marketplaceUrl.trim());
        if (url.protocol !== 'https:' || url.username || url.password || url.href.length > 2048) throw new Error();
        marketplaceLink = url.href;
      } catch {
        void feedback.alert('Masukkan tautan produk marketplace yang diawali https:// (maksimal 2.048 karakter).');
        return;
      }
    }

    setIsSubmitting(true);
    
    const { prefix } = shoeCategories[category];
    const modelCode = `${prefix}${modelNumber}`;
    const finalName = displayName.trim() || `${modelCode} Hitam`;
    
    // Validasi ketat form produk
    const parsedPrice = parseInt(price, 10);
    const creatingPerSize = usesBallqishSchema && !editingProduct && createStockMode === 'per_size';
    const sizeStock = (size: string) => fillAllStock ? sharedInitialStock : initialSizeStock[size] ?? '';
    const parsedStock = creatingPerSize ? 0 : parseInt(initialStock, 10);
    const parsedCost = parseInt(costPrice, 10) || 0;
    const parsedWeight = parseInt(weightGrams, 10) || null;
    const parsedMinStock = parseInt(minStock, 10) || 0;

    if (isNaN(parsedPrice) || parsedPrice < 0) {
      void feedback.alert('Harga produk tidak boleh kosong atau negatif.');
      setIsSubmitting(false);
      return;
    }

    if (isNaN(parsedStock) || parsedStock < 0) {
      void feedback.alert('Stok produk tidak boleh negatif.');
      setIsSubmitting(false);
      return;
    }

    if (parsedCost < 0) {
      void feedback.alert('Harga pokok (HPP) tidak boleh negatif.');
      setIsSubmitting(false);
      return;
    }

    if (selectedSizes.length === 0) {
      void feedback.alert('Pilih minimal satu ukuran sepatu.');
      setIsSubmitting(false);
      return;
    }

    if (!finalName.trim()) {
      void feedback.alert('Nama produk tidak boleh kosong.');
      setIsSubmitting(false);
      return;
    }
    if (creatingPerSize && selectedSizes.some(size => !/^\d+$/.test(sizeStock(size)) || Number(sizeStock(size)) > 2147483647)) {
      void feedback.alert('Isi stok untuk setiap ukuran yang dipilih, termasuk ukuran dengan stok nol.');
      setIsSubmitting(false);
      return;
    }

    const insoleIds = [...selectedInsoleIds];
    const outsoleIds = [...selectedOutsoleIds];
    if (b2bEnabled && newInsoleFile) {
      const id = await handleAddSoleOption('insole');
      if (!id) { setIsSubmitting(false); return; }
      insoleIds.push(id);
    }
    if (newOutsoleFile) {
      const id = await handleAddSoleOption('outsole');
      if (!id) { setIsSubmitting(false); return; }
      outsoleIds.push(id);
    }

    let finalImageUrl = editingProduct?.image_url ?? "";
    const finalGalleryUrls: string[] = [];
    const totalPhotos = Number(Boolean(imageFile)) + gallery.filter(photo => photo.file).length;
    let uploaded = 0;
    const storage = supabase.storage.from("product-image");
    const uploadPhoto = async (file: File, kind: string) => {
      setPhotoProgress({ title: "Mengunggah foto", detail: "Foto " + (uploaded + 1) + " dari " + totalPhotos, done: totalPhotos > 1 ? uploaded : undefined, total: totalPhotos });
      const path = "products/" + modelCode + "-" + kind + "-" + crypto.randomUUID() + ".webp";
      const webpFile = await ensureWebPForUpload(file);
      const { error } = await storage.upload(path, webpFile, { contentType: "image/webp", upsert: false });
      if (error) throw error;
      uploaded++;
      return storage.getPublicUrl(path).data.publicUrl;
    };
    try {
      if (imageFile) finalImageUrl = await uploadPhoto(imageFile, "thumb");
      for (const photo of gallery) finalGalleryUrls.push(photo.file ? await uploadPhoto(photo.file, "promo") : photo.url);
    } catch {
      void feedback.alert("Periksa koneksi lalu coba simpan lagi. Isian produk tetap tersedia.", "Foto gagal diunggah");
      setIsSubmitting(false);
      return;
    } finally { setPhotoProgress(null); }

    // Bersihkan tag komentar HTML lama (jangan menulis tag STOCK baru ke description)
    const cleanDesc = description.replace(/<!--(GALLERY|STOCK):[\s\S]*?-->/g, '').trim();
    const galleryTag = finalGalleryUrls.length > 0 ? `\n<!--GALLERY:${JSON.stringify(finalGalleryUrls)}-->` : '';
    const finalDescription = usesBallqishSchema ? cleanDesc : `${cleanDesc}${galleryTag}`;

    // Payload lengkap (kolom existing + proposal phase 1)
    const suggestedSeo = productSeo({ name: finalName, model: modelCode, description: cleanDesc, material });
    const payload: any = {
      name: finalName,
      description: finalDescription,
      price: parsedPrice,
      cost_price: parsedCost,
      stock: parsedStock,
      min_stock: parsedMinStock,
      weight_grams: parsedWeight,
      status: productStatus,
      color: color.trim() || null,
      material: material.trim() || null,
      seo_title: seoTitle.trim() || suggestedSeo.title,
      seo_description: seoDescription.trim() || suggestedSeo.description,
      category,
      model: modelCode,
      model_type: prefix,
      sizes: selectedSizes,
      image_url: finalImageUrl,
      gallery_urls: finalGalleryUrls,
      is_b2b: b2bEnabled,
      insole_option_ids: b2bEnabled ? insoleIds : [],
      outsole_option_ids: outsoleIds,
      ...(!usesBallqishSchema && (marketplaceLink || editingProduct?.marketplace_url) ? { marketplace_url: marketplaceLink } : {}),
    };

    let error = null;
    let schemaWarning = '';
    if (usesBallqishSchema) {
      if (editingProduct) {
        delete payload.stock;
        if (editingProduct.stock_mode === 'per_size') delete payload.sizes;
      } else {
        payload.stock_mode = createStockMode;
        if (creatingPerSize) delete payload.stock;
      }
      const sizeBalances = creatingPerSize
        ? Object.fromEntries(selectedSizes.map(size => [size, Number(sizeStock(size))])) : null;
      const args = { target: editingProduct?.id ?? null, fields: payload, size_balances: sizeBalances };
      const needsMarketplaceSave = marketplaceLink !== null || Boolean(editingProduct?.marketplace_url);
      const res = needsMarketplaceSave
        ? await supabase.rpc('save_admin_product_with_marketplace', { ...args, marketplace_link: marketplaceLink })
        : await supabase.rpc('save_admin_product', args);
      error = res.error;
      if (needsMarketplaceSave && error?.code === 'PGRST202') {
        void feedback.alert('Tautan marketplace belum dapat disimpan. Migrasi tautan produk perlu diterapkan di Supabase.');
        setIsSubmitting(false);
        return;
      }
    } else if (editingProduct) {
      const res = await supabase.from('products').update(payload).eq('id', editingProduct.id);
      error = res.error;
    } else {
      const res = await supabase.from('products').insert([payload]);
      error = res.error;
    }

    // Fallback jika kolom phase 1 (HPP, berat, stok, status, SEO) belum dibuat di Supabase
    if (!usesBallqishSchema && error?.message && /cost_price|weight_grams|min_stock|color|material|seo_title|seo_description|stock|status/i.test(error.message)) {
      delete payload.cost_price;
      delete payload.weight_grams;
      delete payload.min_stock;
      delete payload.color;
      delete payload.material;
      delete payload.seo_title;
      delete payload.seo_description;
      delete payload.stock;
      delete payload.status;
      schemaWarning = 'Produk disimpan (kolom HPP/stok baru akan aktif setelah admin-data-phase1.sql dijalankan).';
      if (editingProduct) {
        const res = await supabase.from('products').update(payload).eq('id', editingProduct.id);
        error = res.error;
      } else {
        const res = await supabase.from('products').insert([payload]);
        error = res.error;
      }
    }

    // Jika kolom B2B/gallery belum dibuat, coba simpan tanpa kolom tersebut.
    if (!usesBallqishSchema && error?.message && /gallery_urls|is_b2b|insole_option_ids|outsole_option_ids/i.test(error.message)) {
      delete payload.gallery_urls;
      delete payload.is_b2b;
      delete payload.insole_option_ids;
      delete payload.outsole_option_ids;
      schemaWarning = 'Produk disimpan, tetapi kolom B2B belum aktif. Jalankan SQL setup di Supabase.';
      if (editingProduct) {
        const res = await supabase.from('products').update(payload).eq('id', editingProduct.id);
        error = res.error;
      } else {
        const res = await supabase.from('products').insert([payload]);
        error = res.error;
      }
    }

    setIsSubmitting(false);

    if (error) {
      void feedback.alert('Produk gagal disimpan. Periksa data produk dan coba lagi.');
    } else {
      if (!editingProduct && draftUser) {
        await removeProductDraft(draftUser).then(() => setDraftAvailable(false)).catch(() => {
          void feedback.alert("Produk tersimpan. Salinan draf lokal tidak dapat dihapus.", "Draf lokal");
        });
      }
      setIsModalOpen(false);
      setEditingProduct(null);
      setCreateStockMode('aggregate');
      setInitialSizeStock({});
      setFillAllStock(false);
      setSharedInitialStock('');
      fetchProducts();
      if (schemaWarning) void feedback.alert(schemaWarning);
    }
  };

  return (
    <div className="owner-page owner-catalog space-y-4 pb-12">
      <header className="owner-list-heading">
        <div><h1>Produk &amp; Stok</h1><p className="owner-subtitle">Kelola katalog, harga jual, dan ketersediaan stok.</p></div>
        <div className="owner-list-actions">
          <button type="button" className="owner-control owner-control-primary" onClick={handleOpenAdd}><Plus size={16} />{draftAvailable ? "Lanjutkan draf" : "Tambah produk"}</button>
          <button type="button" className="owner-control catalog-filter-mobile" onClick={() => setFilterDraft(filters)}><SlidersHorizontal size={16} />Filter</button>
        </div>
      </header>
      <div className="owner-list-toolbar catalog-toolbar">
        <div className="owner-list-tabs" role="group" aria-label="Filter stok">
          {stockTabs.map(([value, label]) => <button key={value} type="button" aria-pressed={stockFilter === value}
            onClick={() => setFilters(current => ({ ...current, stock: value }))}>
            {label}<span>{value === "all" ? matchingProducts.length : matchingProducts.filter(product => stockGroup(product.stock ?? 0) === value).length}</span>
          </button>)}
        </div>
        <div className="owner-list-filter-row">
          <label className="owner-search"><Search size={16} /><input type="search" value={searchQuery} onChange={event => setSearchQuery(event.target.value)}
            aria-label="Cari nama atau kode model" placeholder="Cari nama atau kode model" /></label>
          <div className="catalog-filter-wide owner-list-actions">
            <OwnerSelect className="owner-control" aria-label="Kategori produk" value={filterCategory} onChange={e => setFilters({ ...filters, category: e.target.value })}>
              <option value="all">Semua kategori</option>
              {shoeCategoryOptions.map(([value, info]) => <option key={value} value={value}>{info.label}</option>)}
            </OwnerSelect>
            <OwnerSelect className="owner-control" aria-label="Urutkan produk" value={sortBy} onChange={e => setFilters({ ...filters, sort: e.target.value as SortOrder })}>
              {Object.entries(sortLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </OwnerSelect>
            <button type="button" className="owner-control" onClick={() => setFilterDraft(filters)}><SlidersHorizontal size={16} />Filter lanjutan</button>
          </div>
        </div>
      </div>
      {!isLoading && filteredProducts.length > 0 && <div className="owner-list-meta"><span>{filteredProducts.length} produk</span><span>{sortLabels[sortBy]}</span></div>}
      <div className="owner-catalog-results">
        <div className="overflow-x-auto">
          {isLoading ? (
            <div className="flex justify-center items-center h-48">
              <Loader2 className="w-8 h-8 text-[#2850BF] animate-spin" />
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="owner-empty">
              <span className="owner-empty-icon">{products.length ? <Search size={19} /> : <Box size={19} />}</span>
              <h2>{products.length ? "Produk tidak ditemukan" : "Katalog masih kosong"}</h2>
              <p>{products.length ? "Coba kata kunci lain atau reset filter." : "Tambahkan produk pertama untuk mulai."}</p>
              <button type="button" className="owner-control owner-control-primary" onClick={products.length ? resetFilters : handleOpenAdd}>
                {products.length ? "Reset filter" : "Tambah produk"}
              </button>
            </div>
          ) : (
            <table className="owner-catalog-table w-full text-left" role="table">
              <thead role="rowgroup" className="bg-slate-50 text-[#333333] text-[13px] sm:text-[14px] font-semibold border-b border-[#E2E8F0]">
                <tr role="row">
                  <th className="px-4 sm:px-6 md:px-8 py-3.5">Produk</th>
                  <th className="px-3 sm:px-5 md:px-8 py-3.5">Harga</th>
                  <th className="px-3 sm:px-5 md:px-8 py-3.5">Stok</th>
                  <th className="px-3 sm:px-5 md:px-8 py-3.5">Penjualan</th>
                  <th className="px-4 sm:px-6 md:px-8 py-3.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody role="rowgroup" className="divide-y divide-[#E2E8F0]">
                {filteredProducts.map(product => {
                  const stk = product.stock ?? 0;
                  const isLow = stk > 0 && stk <= 5;
                  const isOut = stk === 0;
                  return (
                    <tr key={product.id} className="hover:bg-slate-50/80 transition-colors" role="row">
                      <td role="cell" className="px-4 sm:px-6 md:px-8 py-3.5 sm:py-4">
                        <div className="flex items-center gap-3">
                          <div className="w-11 h-11 sm:w-12 sm:h-12 bg-slate-100 rounded-lg overflow-hidden border border-[#E2E8F0] flex-shrink-0">
                            {product.image_url ? <img src={product.image_url} alt="" className="w-full h-full object-cover" /> : <Box aria-hidden="true" size={18} className="m-auto h-full text-slate-500" />}
                          </div>
                          <div className="min-w-0">
                            <p className="text-[13px] sm:text-[14px] font-medium text-[#1A1A1A] line-clamp-1">{product.name}</p>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span className="text-[11px] font-normal text-[#71717A] bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                                {product.model || product.name.split(' ')[0]}
                              </span>
                              <span className="text-[11px] font-normal text-[#71717A]">
                                {shoeCategories[categoryForProduct(product)].label} · {product.status === 'archived' ? 'Diarsipkan' : product.status === 'draft' ? 'Draf' : 'Aktif'}
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td role="cell" data-label="Harga" className="px-3 sm:px-5 md:px-8 py-3.5 sm:py-4 text-[13px] sm:text-[14px] font-medium text-[#1A1A1A] whitespace-nowrap">
                        Rp {product.price?.toLocaleString('id-ID')}
                      </td>
                      <td role="cell" data-label="Stok" className="px-3 sm:px-5 md:px-8 py-3.5 sm:py-4 whitespace-nowrap">
                        <span className={`text-[13px] sm:text-[14px] font-semibold ${isOut ? 'text-rose-600' : isLow ? 'text-amber-600' : 'text-[#16A34A]'}`}>
                          {stk} pcs <span className="owner-stock-tag" data-stock={stockGroup(stk)}>{isOut ? "Habis" : isLow ? "Menipis" : "Tersedia"}</span>
                        </span>
                      </td>
                      <td role="cell" data-label="Terjual" className="px-3 sm:px-5 md:px-8 py-3.5 sm:py-4 text-[13px] sm:text-[14px] font-normal text-[#71717A] whitespace-nowrap">
                        {product.sold || 0} pcs
                      </td>
                      <td role="cell" className="px-4 sm:px-6 md:px-8 py-3.5 sm:py-4 text-right">
                        <button type="button" className="owner-control owner-icon-control catalog-mobile-more" aria-label={"Aksi " + product.name} onClick={() => setActionProduct(product)}><MoreHorizontal size={18} /></button>
                        <div className="catalog-wide-actions flex items-center justify-end gap-1.5">
                          <button onClick={() => handleOpenEdit(product)} className="w-9 h-9 flex items-center justify-center text-[#71717A] hover:text-[#2850BF] hover:bg-slate-100 rounded-lg transition-colors cursor-pointer" title="Edit Produk"><Edit size={16} /></button>
                          <button type="button" onClick={() => setActionProduct(product)} className="w-9 h-9 flex items-center justify-center text-[#71717A] hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer" title="Opsi arsip dan hapus" aria-label={`Opsi arsip dan hapus ${product.name}`}><Trash2 size={16} /></button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {filterDraft && <OwnerDialog title="Filter lanjutan" onClose={() => setFilterDraft(null)}>
        <div className="owner-filter-fields"><CatalogFilterFields values={filterDraft} onChange={setFilterDraft} /></div>
        <footer className="owner-dialog-actions">
          <button type="button" className="owner-control" onClick={() => setFilterDraft(defaultFilters)}>Reset</button>
          <button type="button" className="owner-control owner-control-primary" onClick={() => { setFilters(filterDraft); setFilterDraft(null); }}>Terapkan</button>
        </footer>
      </OwnerDialog>}
      {actionProduct && <OwnerDialog title={actionProduct.name} onClose={() => setActionProduct(null)}>
        <div className="owner-dialog-menu">
          <button type="button" className="owner-control" onClick={() => { handleOpenEdit(actionProduct); setActionProduct(null); }}><Edit size={16} />Edit produk</button>
          {usesBallqishSchema && actionProduct.status !== 'archived' && (
            <button type="button" className="owner-control" onClick={() => { setActionProduct(null); void handleArchive(actionProduct.id, actionProduct.name); }}>Arsipkan produk</button>
          )}
          <button type="button" className="owner-control text-rose-700" onClick={() => { setActionProduct(null); void handleDelete(actionProduct.id, actionProduct.name); }}><Trash2 size={16} />Hapus permanen</button>
        </div>
      </OwnerDialog>}
      {feedback.dialog}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex"
          onKeyDown={event => {
            if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open], :popover-open')) {
              event.preventDefault();
              void dismissForm(false);
            }
          }}>
          <div className="absolute inset-0 bg-gray-900/40 backdrop-blur-xs" onClick={() => void dismissForm(false)}></div>
          <div role="dialog" aria-modal="true" aria-labelledby="product-form-title" className="product-form-shell">
            <header className="product-form-header">
              <button type="button" className="product-form-back" aria-label="Tutup"
                disabled={isSubmitting || closing || Boolean(photoProgress) || isAddingOption}
                onClick={() => void dismissForm(true)}>&lsaquo; Produk &amp; Stok</button>
              <h2 id="product-form-title">{editingProduct ? 'Edit produk' : 'Tambah produk'}</h2>
              <p>{editingProduct ? editingProduct.name : 'Siapkan produk untuk katalog.'}</p>
            </header>
            <div className="product-form-scroll">
              <div className="product-form-layout">
                <nav aria-label="Bagian produk" className="product-form-nav">
                  <strong>Bagian produk</strong>
                  <a href="#product-information" aria-current={formSection === "product-information" ? "location" : undefined} onClick={() => setFormSection("product-information")}>Informasi produk</a>
                  <a href="#product-pricing" aria-current={formSection === "product-pricing" ? "location" : undefined} onClick={() => setFormSection("product-pricing")}>Harga dan stok</a>
                  <a href="#product-photos" aria-current={formSection === "product-photos" ? "location" : undefined} onClick={() => setFormSection("product-photos")}>Foto produk</a>
                  <a href="#product-details" aria-current={formSection === "product-details" ? "location" : undefined} onClick={() => setFormSection("product-details")}>Detail produk</a>
                  <a href="#product-soles" aria-current={formSection === "product-soles" ? "location" : undefined} onClick={() => setFormSection("product-soles")}>Opsi sol dan B2B</a>
                  <a href="#product-extra" aria-current={formSection === "product-extra" ? "location" : undefined} onClick={() => setFormSection("product-extra")}>Pengaturan tambahan</a>
                </nav>
              <form id="addProductForm" onSubmit={handleSubmit} className="product-form-sections">
                <section id="product-information" className="product-form-section"><h3>Informasi produk</h3>
                <div>
                  <div className="flex justify-between items-center mb-2">
                    <label className="block text-[14px] font-semibold text-[#333333]">Nama produk</label>
                  </div>

                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => {
                      setDisplayName(e.target.value);
                      setIsCustomNameEdited(true);
                    }}
                    placeholder="Contoh: Pantofel Aruna Hitam"
                    className="w-full border border-[#E2E8F0] rounded-lg px-4 py-2.5 text-[14px] font-medium text-[#1A1A1A] focus:border-[#2850BF] outline-none transition-colors"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[14px] font-semibold text-[#333333] mb-2">Kategori</label>
                    <OwnerSelect
                      value={category}
                      aria-label="Kategori Sepatu"
                      onChange={(e) => {
                        setCategory(e.target.value as ShoeCategory);
                        if (!editingProduct) setModelNumber('');
                      }}
                      className="w-full border border-[#E2E8F0] rounded-lg px-4 py-2.5 text-[14px] font-medium text-[#1A1A1A] focus:border-[#2850BF] outline-none transition-colors cursor-pointer"
                    >
                      {shoeCategoryOptions.map(([value, info]) => <option key={value} value={value}>{info.formLabel} ({info.prefix})</option>)}
                    </OwnerSelect>
                  </div>
                  <div>
                    <label className="block text-[14px] font-semibold text-[#333333] mb-2">Kode model</label>
                    <div className="relative flex items-center">
                      <div className="absolute left-0 inset-y-0 flex items-center justify-center pl-4 w-10 border-r border-[#E2E8F0] bg-slate-50 rounded-l-lg font-bold text-[#333333]">
                        {shoeCategories[category].prefix}
                      </div>
                      <input
                        type="text"
                        maxLength={2}
                        placeholder="Contoh: 21"
                        value={modelNumber}
                        onChange={(e) => setModelNumber(e.target.value.replace(/[^0-9]/g, ''))}
                        className="w-full border border-[#E2E8F0] rounded-lg pl-14 pr-4 py-2.5 text-[14px] font-medium text-[#1A1A1A] focus:border-[#2850BF] outline-none transition-colors"
                      />
                    </div>
                  </div>
                </div>

                  <div>
                    <label className="block text-[14px] font-semibold text-[#333333] mb-2">Status visibilitas</label>
                    <OwnerSelect
                      value={productStatus}
                      onChange={(e) => setProductStatus(e.target.value as any)}
                      className="w-full border border-[#E2E8F0] rounded-lg px-4 py-2.5 text-[14px] font-medium text-[#1A1A1A] focus:border-[#2850BF] outline-none transition-colors bg-white cursor-pointer"
                    >
                      <option value="active">Aktif (Tampil di Toko)</option>
                      <option value="draft">Draf (Hanya Admin)</option>
                      <option value="archived">Diarsipkan (Katalog Lama)</option>
                    </OwnerSelect>
                  </div>
                  <div>
                    <label htmlFor="product-marketplace-url" className="block text-[14px] font-semibold text-[#333333] mb-2">URL marketplace (opsional)</label>
                    <input id="product-marketplace-url" type="url" maxLength={2048}
                      value={marketplaceUrl} onChange={event => setMarketplaceUrl(event.target.value)}
                      placeholder="https://shopee.co.id/..."
                      className="w-full border border-[#E2E8F0] rounded-lg px-4 py-2.5 text-[14px] text-[#1A1A1A] focus:border-[#2850BF] outline-none"
                      aria-describedby="product-marketplace-url-hint" />
                    <p id="product-marketplace-url-hint" className="mt-1 text-[12px] text-[#71717A]">Tempel tautan langsung ke produk di marketplace. Jika kosong, pembeli tetap bisa checkout di Ballqish.</p>
                  </div>
                </section>
                <section id="product-pricing" className="product-form-section">
                  <h3>Harga dan stok</h3>
                  <label className="product-form-field" htmlFor="product-sale-price">Harga jual
                    <input id="product-sale-price" type="text" inputMode="numeric"
                      value={editingPrice ? price : `Rp ${Number(price || 0).toLocaleString('id-ID')}`}
                      onFocus={() => setEditingPrice(true)} onBlur={() => setEditingPrice(false)}
                      onChange={event => setPrice(event.target.value.replace(/[^0-9]/g, ''))} />
                  </label>
                  {(usesBallqishSchema || import.meta.env.VITE_BALLQISH_LOCAL_STOCK === '1') && editingProduct
                    ? <StockAllocationEditor key={editingProduct.id} productId={editingProduct.id} sizes={editingProduct.sizes ?? []}
                      onModeChange={mode => setEditingProduct(current => current ? { ...current, stock_mode: mode } : current)} />
                    : <section aria-label="Alokasi stok">
                      {usesBallqishSchema && <StockModeChoices mode={createStockMode} onChange={mode => {
                        if (mode === createStockMode) return;
                        setCreateStockMode(mode);
                        setInitialSizeStock({});
                        setSharedInitialStock('');
                        setFillAllStock(false);
                      }} />}
                      {usesBallqishSchema && createStockMode === 'per_size' ? <>
                        <label className="product-stock-check">
                          <input type="checkbox" checked={fillAllStock} onChange={event => {
                            if (event.target.checked) setSharedInitialStock(initialSizeStock[selectedSizes[0]] ?? '');
                            setFillAllStock(event.target.checked);
                          }} /> Isi semua ukuran dengan stok yang sama
                        </label>
                        <StockSizeFields sizes={selectedSizes} required value={size => fillAllStock ? sharedInitialStock : initialSizeStock[size] ?? ''}
                          onChange={(size, value) => {
                            if (fillAllStock) setSharedInitialStock(value);
                            else setInitialSizeStock(current => ({ ...current, [size]: value }));
                          }} />
                      </> : <label className="product-stock-aggregate">Stok seluruh ukuran
                        <input type="text" inputMode="numeric" value={initialStock} placeholder="Contoh: 50"
                          onChange={event => setInitialStock(event.target.value.replace(/[^0-9]/g, ''))} />
                      </label>}
                    </section>}
                </section>
                <section id="product-photos" className="product-form-section"><h3>Foto produk</h3>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                  {imagePreview && <div className="owner-photo-preview">
                    <img src={imagePreview} alt="Pratinjau thumbnail utama" />
                    <button type="button" className="owner-control" onClick={() => { setImageFile(null); setImagePreview(""); }}>Hapus foto</button>
                  </div>}
                  <PhotoDrop icon={Upload} title={imagePreview ? "Ganti foto utama" : "Pilih atau tarik foto utama"}
                    detail="JPG, PNG, WebP &middot; maks. 10 MB" busy={Boolean(photoProgress)} onFiles={handleThumbnailSelect} />
                </div>

                <div>
                  {gallery.length > 0 ? (
                    <div className="space-y-2 mb-3">
                      {gallery.map(({ url: src }, idx) => (
                        <div key={idx} className="flex items-center justify-between gap-3 p-2.5 bg-slate-50 border border-[#E2E8F0] rounded-xl">
                          <div className="flex items-center gap-3">
                            <div className="w-12 h-12 bg-white rounded-lg border border-[#E2E8F0] overflow-hidden flex-shrink-0">
                              <img src={src} alt={`Promosi ${idx+1}`} className="w-full h-full object-cover" />
                            </div>
                            <div>
                              <span className="text-[13px] font-medium text-[#1A1A1A] block">Foto Promosi #{idx+1}</span>
                              <span className="text-[11px] text-[#71717A]">Mockup tampilan produk</span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <PhotoDrop title="Ganti foto" busy={Boolean(photoProgress)} onFiles={files => replaceGalleryImage(idx, files)} />
                            <button
                              type="button"
                              onClick={() => removeGalleryImage(idx)}
                              className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 text-[12px] font-medium rounded-lg flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <Trash2 size={12} />
                              <span>Hapus</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {gallery.length < 6 && <PhotoDrop icon={Upload} title="Tambah foto pendukung" detail={gallery.length ? `${gallery.length} dari 6 foto` : "Maksimal 6 foto"} multiple busy={Boolean(photoProgress)} onFiles={handleGalleryAdd} />}

                </div>

                  </div>
                </section>
                <section id="product-details" className="product-form-section"><h3>Detail produk</h3>
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-semibold">Ukuran dijual</span>
                    <button type="button" className="product-form-text-action"
                      disabled={usesBallqishSchema && editingProduct?.stock_mode === 'per_size'}
                      onClick={handleSelectAllSizes}>{isAllSizesSelected ? 'Hapus pilihan' : 'Pilih semua'}</button>
                  </div>
                  <div className="product-form-size-list">
                    {availableSizes.map(size => (
                      <label key={size}>
                        <input type="checkbox" checked={selectedSizes.includes(size)}
                          disabled={usesBallqishSchema && editingProduct?.stock_mode === 'per_size'}
                          onChange={() => toggleSize(size)} />
                        <span>{size}</span>
                      </label>
                    ))}
                  </div>
                </div>
                {/* Varian Warna & Bahan */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[14px] font-semibold text-[#333333] mb-2">Warna Utama</label>
                    <input
                      type="text"
                      value={color}
                      onChange={(e) => setColor(e.target.value)}
                      className="w-full border border-[#E2E8F0] rounded-lg px-4 py-2.5 text-[14px] font-medium text-[#1A1A1A] focus:border-[#2850BF] outline-none transition-colors"
                      placeholder="Contoh: Hitam, Cokelat Tua"
                    />
                  </div>
                  <div>
                    <label className="block text-[14px] font-semibold text-[#333333] mb-2">Material / Bahan</label>
                    <input
                      type="text"
                      value={material}
                      onChange={(e) => setMaterial(e.target.value)}
                      className="w-full border border-[#E2E8F0] rounded-lg px-4 py-2.5 text-[14px] font-medium text-[#1A1A1A] focus:border-[#2850BF] outline-none transition-colors"
                      placeholder="Contoh: Kulit Sintetis Premium"
                    />
                  </div>
                </div>

                {/* Deskripsi Produk with Previous Description Hint */}
                <div>
                  <label className="block text-[14px] font-semibold text-[#333333] mb-2">Deskripsi Produk</label>
                  <textarea
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Tulis detail produk untuk pelanggan."
                    className="w-full border border-[#E2E8F0] rounded-lg px-4 py-2.5 text-[14px] font-medium text-[#1A1A1A] focus:border-[#2850BF] outline-none transition-colors resize-y min-h-[80px]"
                  />
                </div>

                </section>
                <section id="product-soles" className="product-form-section">
                  <h3>Opsi sol dan grosir</h3>
                  <div>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" checked={b2bEnabled} onChange={event => setB2bEnabled(event.target.checked)}
                        className="w-4 h-4 accent-[#2850BF]" />
                      <span className="text-sm">Aktifkan pembelian grosir (B2B)</span>
                    </label>
                    <p className="product-stock-caption mt-1">
                      Pembeli eceran (B2C) dapat memilih outsole. Aktifkan grosir agar pembeli juga dapat memilih insole.
                    </p>
                  </div>
                  {soleOptionsError && <p className="product-stock-notice">{soleOptionsError}</p>}
                  <p className="product-stock-notice" role="status" data-success="true">{soleNotice}</p>
                  {(['outsole', 'insole'] as const).filter(type => type === 'outsole' || b2bEnabled).map(type => {
                    const insole = type === 'insole';
                    const options = insole ? insoleOptions : outsoleOptions;
                    const selected = insole ? selectedInsoleIds : selectedOutsoleIds;
                    const name = insole ? newInsoleName : newOutsoleName;
                    const file = insole ? newInsoleFile : newOutsoleFile;
                    const setName = insole ? setNewInsoleName : setNewOutsoleName;
                    const setFile = insole ? setNewInsoleFile : setNewOutsoleFile;
                    return <div key={type} className="space-y-2">
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-semibold">{insole ? 'Insole grosir' : 'Outsole'}</h4>
                        <span className="product-stock-caption">{options.filter(option => selected.includes(option.id)).length} dipilih</span>
                      </div>
                      <p className="product-stock-caption">Centang pilihan yang ingin dipakai untuk produk ini.</p>
                      {options.length > 0 && <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {options.map(option => (
                          <div key={option.id} className="product-sole-option">
                            <label>
                              <input type="checkbox" checked={selected.includes(option.id)} onChange={() => toggleSoleOption(type, option.id)} />
                              <img src={option.image_url} alt="" />
                              <span>{option.name}</span>
                            </label>
                            <button type="button" disabled={isAddingOption} className="owner-control owner-icon-control"
                              aria-label={`Hapus ${option.name} secara global`} title="Hapus global"
                              onClick={() => void removeGlobalSole(option)}>
                              <Trash2 size={16} aria-hidden="true" />
                            </button>
                          </div>
                        ))}
                      </div>}
                      {soleForm[type] ? <div className="product-form-sole-fields">
                        <label className="product-form-field">Nama {type}
                          <input type="text" disabled={isAddingOption} value={name} onChange={event => setName(event.target.value)}
                            placeholder={insole ? 'Contoh: Insole busa' : 'Contoh: Outsole karet'} />
                        </label>
                        <PhotoDrop icon={Upload} title={file?.name ?? `Tarik atau pilih gambar ${type}`} detail="JPG, PNG, atau WebP"
                          busy={isAddingOption} onFiles={files => chooseSolePhoto(type, files[0])} />
                        <div className="flex flex-wrap gap-2">
                          {file && name.trim() && <button type="button" className="owner-control" disabled={isAddingOption}
                            onClick={() => void handleAddSoleOption(type)}>Simpan pilihan</button>}
                          <button type="button" className="owner-control" disabled={isAddingOption} onClick={() => {
                            setFile(null);
                            setName('');
                            setSoleNotice('');
                            setSoleForm(current => ({ ...current, [type]: false }));
                          }}>Tutup isian</button>
                        </div>
                      </div> : <button type="button" className="owner-control inline-flex min-h-11 items-center gap-2"
                        disabled={isAddingOption} onClick={() => {
                          setSoleNotice('');
                          setSoleForm(current => ({ ...current, [type]: true }));
                        }}><Plus size={16} aria-hidden="true" /> Tambah {type}</button>}
                    </div>;
                  })}
                </section>
                <section id="product-extra" className="product-form-section"><h3>HPP, berat, dan stok minimum</h3>
                {/* HPP & Stok Minimum Alert */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[14px] font-semibold text-[#333333] mb-2">HPP / Biaya Pokok (Rp)</label>
                    <input
                      type="text"
                      value={costPrice}
                      onChange={(e) => setCostPrice(e.target.value.replace(/[^0-9]/g, ''))}
                      className="w-full border border-[#E2E8F0] rounded-lg px-4 py-2.5 text-[14px] font-medium text-[#1A1A1A] focus:border-[#2850BF] outline-none transition-colors"
                      placeholder="Contoh: 45000"
                    />
                    <p className="text-[11px] text-[#71717A] mt-1">Digunakan untuk menghitung laba kotor riil toko.</p>
                  </div>
                  <div>
                    <label className="block text-[14px] font-semibold text-[#333333] mb-2">Batas Minimum Stok (Alert)</label>
                    <input
                      type="text"
                      value={minStock}
                      onChange={(e) => setMinStock(e.target.value.replace(/[^0-9]/g, ''))}
                      className="w-full border border-[#E2E8F0] rounded-lg px-4 py-2.5 text-[14px] font-medium text-[#1A1A1A] focus:border-[#2850BF] outline-none transition-colors"
                      placeholder="Contoh: 5"
                    />
                    <p className="text-[11px] text-[#71717A] mt-1">Peringatan stok menipis otomatis saat sisa &le; batas ini.</p>
                  </div>
                </div>

                {/* Berat & Status Produk */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[14px] font-semibold text-[#333333] mb-2">Estimasi Berat (gram)</label>
                    <input
                      type="text"
                      value={weightGrams}
                      onChange={(e) => setWeightGrams(e.target.value.replace(/[^0-9]/g, ''))}
                      className="w-full border border-[#E2E8F0] rounded-lg px-4 py-2.5 text-[14px] font-medium text-[#1A1A1A] focus:border-[#2850BF] outline-none transition-colors"
                      placeholder="Contoh: 800"
                    />
                  </div>
                </div>

                </section>
                {/* SEO — requires admin-data-phase1.sql */}
                <section id="product-seo" className="product-form-section">
                  <div>
                    <h3 className="font-semibold">SEO <span className="font-normal text-slate-500">· Opsional</span></h3>
                    <p className="ledger-note mt-1">Kosongkan untuk memakai judul dan deskripsi SEO otomatis berdasarkan data produk.</p>
                  </div>
                  <div>
                    <label className="block text-[14px] font-semibold text-[#333333] mb-2">Judul SEO</label>
                    <input
                      type="text"
                      value={seoTitle}
                      onChange={(e) => setSeoTitle(e.target.value)}
                      maxLength={60}
                      className="w-full border border-[#E2E8F0] rounded-lg px-4 py-2.5 text-[14px] font-medium text-[#1A1A1A] focus:border-[#2850BF] outline-none transition-colors"
                      placeholder="Judul untuk mesin pencari (maks. 60 karakter)"
                    />
                    <p className="text-[12px] font-normal text-[#71717A] mt-1">{seoTitle.length}/60 karakter</p>
                  </div>
                  <div>
                    <label className="block text-[14px] font-semibold text-[#333333] mb-2">Deskripsi SEO</label>
                    <textarea
                      rows={3}
                      value={seoDescription}
                      onChange={(e) => setSeoDescription(e.target.value)}
                      maxLength={160}
                      className="w-full border border-[#E2E8F0] rounded-lg px-4 py-2.5 text-[14px] font-medium text-[#1A1A1A] focus:border-[#2850BF] outline-none transition-colors resize-y min-h-[72px]"
                      placeholder="Deskripsi singkat untuk mesin pencari (maks. 160 karakter)"
                    />
                    <p className="text-[12px] font-normal text-[#71717A] mt-1">{seoDescription.length}/160 karakter</p>
                  </div>
                </section>
              </form>
              </div>
            </div>
            {photoProgress && <PhotoProgressCard progress={photoProgress} />}
            <div className="product-form-footer">
              <button
                type="button"
                disabled={isSubmitting || closing || Boolean(photoProgress) || isAddingOption}
                onClick={() => void dismissForm(true)}
                className="product-form-cancel"
              >
                Batal
              </button>
              <button
                type="submit"
                form="addProductForm"
                disabled={isSubmitting || closing || Boolean(photoProgress) || isAddingOption}
                className="product-form-save"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>Menyimpan...</span>
                  </>
                ) : (
                  <span>{editingProduct ? 'Simpan perubahan' : 'Simpan produk'}</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
