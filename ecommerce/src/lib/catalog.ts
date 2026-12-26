import { catalogFields, supabase, usesBallqishSchema } from './supabase';

export const collections = {
  'tanpa-tali': {
    name: 'Pantofel Tanpa Tali',
    title: 'Sepatu Pantofel Pria Tanpa Tali (Slip-On) | Ballqish',
    description: 'Sepatu pantofel pria tanpa tali dari pengrajin Sidoarjo. Bahan kulit sintetis PU, sol empuk anti-licin, ukuran 39–43. Eceran dan grosir mulai 12 pasang.',
    heading: 'Sepatu Pantofel Pria Tanpa Tali',
    intro: [
      'Pantofel tanpa tali atau slip-on tinggal dimasukkan tanpa mengikat tali. Model ini praktis untuk guru, pegawai, dan siapa pun yang sering melepas sepatu, misalnya saat masuk masjid atau ruang kelas.',
      'Bagian atasnya memakai kulit sintetis PU yang ringan dan cukup dilap dengan kain lembap. Solnya empuk dan anti-licin untuk dipakai berdiri lama.',
    ],
  },
  bertali: {
    name: 'Pantofel Bertali',
    title: 'Sepatu Pantofel Pria Bertali untuk Kerja dan Acara Formal | Ballqish',
    description: 'Sepatu pantofel pria bertali dari pengrajin Sidoarjo untuk kerja, wisuda, dan acara formal. Kulit sintetis PU, ukuran 39–43, eceran dan grosir.',
    heading: 'Sepatu Pantofel Pria Bertali',
    intro: [
      'Pantofel bertali terlihat lebih resmi dan bisa dikencangkan mengikuti bentuk kaki. Model ini cocok untuk wisuda, sidang skripsi, wawancara kerja, dan acara instansi.',
      'Sepatu dibuat pengrajin Desa Sruni, Sidoarjo, dengan bahan kulit sintetis PU dan sol empuk anti-licin.',
    ],
  },
} as const;
export type CollectionSlug = keyof typeof collections;

type ProductLike = { name: string; model?: string | null; model_type?: string | null };

export function collectionOf(product: ProductLike): CollectionSlug {
  return (product.model_type || product.model?.[0]?.toUpperCase()) === 'T' ? 'bertali' : 'tanpa-tali';
}

/** Nama produk di katalog hanya kode model, mis. "G21", jadi dilengkapi untuk judul dan teks alternatif. */
export function productHeading(product: ProductLike): string {
  return /pantofel/i.test(product.name) ? product.name : `Sepatu Pantofel Pria ${product.name}`;
}

export async function loadCatalog(): Promise<any[]> {
  const { data, error } = await supabase.from('products').select(usesBallqishSchema ? catalogFields : '*')
    .order('created_at', { ascending: false });
  if (error) {
    console.error('Error fetching catalog:', error);
    return [];
  }
  return (data as any[]).map(product => ({ ...product, image: product.image_url || product.image }));
}

export function breadcrumbs(origin: string, trail: { name: string; path: string }[]) {
  return {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: [{ name: 'Beranda', path: '/' }, ...trail].map(({ name, path }, index) => (
      { '@type': 'ListItem', position: index + 1, name, item: origin + path })),
  };
}
