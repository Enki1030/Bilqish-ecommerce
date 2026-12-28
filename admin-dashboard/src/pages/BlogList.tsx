import { useOwnerFeedback } from '../components/OwnerFeedback';
import { OwnerSelect } from '../components/OwnerSelect';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Edit3, ExternalLink, Eye, FileText, MoreHorizontal, Plus, Search, SlidersHorizontal, Trash2 } from 'lucide-react';
import { OwnerDialog } from '../components/OwnerDialog';
import { supabase } from '../lib/supabase';
import { articleUrl } from '../lib/storefront';
import { previewBlogMedia, usePrivateBlogMedia } from '../lib/stagingBlogMedia';

interface Article {
  id: string;
  title: string;
  slug: string;
  category: string;
  author_name: string;
  status: 'Draft' | 'Published';
  read_time_minutes: number;
  views: number;
  cover_image: string;
  published_at: string | null;
  created_at: string;
}

const statuses = [
  { value: 'all', title: 'Semua' },
  { value: 'Published', title: 'Terbit' },
  { value: 'Draft', title: 'Draf' },
] as const;
const categories = ['Tips & Perawatan', 'Kisah Pengrajin', 'Gaya & Tren', 'Grosir & Usaha', 'Behind the Scenes'];
const sortLabels = { newest: 'Terbaru', oldest: 'Terlama', views: 'Paling banyak dibaca' };
const defaultFilters = { category: 'all', sort: 'newest' as keyof typeof sortLabels };
const dateFormatter = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'Asia/Jakarta' });
const number = new Intl.NumberFormat('id-ID');

function displayDate(value: string | null) {
  const date = new Date(value ?? '');
  return value && Number.isFinite(date.getTime()) ? dateFormatter.format(date) : '—';
}

function ArticleCover({ url, status }: { url: string; status: Article['status'] }) {
  const [preview, setPreview] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setPreview('');
    setFailed(false);
    if (url && status === 'Draft' && usePrivateBlogMedia) {
      void previewBlogMedia(url, new Map()).then(result => {
        if (active) setPreview(result);
      }).catch(() => { if (active) setFailed(true); });
    }
    return () => { active = false; };
  }, [url, status]);
  const source = status === 'Draft' && usePrivateBlogMedia ? preview : url;
  return <span className="blog-cover">{source && !failed
    ? <img src={source} alt="" loading="lazy" onError={() => setFailed(true)} />
    : <FileText size={18} />}</span>;
}

export default function BlogList() {
  const navigate = useNavigate();
  const feedback = useOwnerFeedback();
  const [articles, setArticles] = useState<Article[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [actionError, setActionError] = useState('');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState(defaultFilters);
  const [filterDraft, setFilterDraft] = useState<typeof defaultFilters | null>(null);
  const [selectedStatus, setSelectedStatus] = useState<(typeof statuses)[number]['value']>('all');
  const [actionArticle, setActionArticle] = useState<Article | null>(null);
  const [pending, setPending] = useState(false);

  const fetchArticles = async () => {
    setLoading(true);
    setFailed(false);
    const [articleResult, viewResult] = await Promise.all([
      supabase.from('articles').select('id,title,slug,category,author_name,status,read_time_minutes,cover_image,published_at,created_at'),
      supabase.from('article_view_totals').select('article_id,total'),
    ]);
    if (articleResult.error) setFailed(true);
    else {
      // Jumlah pembaca bersifat tambahan. Daftar artikel tetap tampil walau angkanya gagal dimuat.
      const views = new Map((viewResult.data ?? []).map(row => [row.article_id, Number(row.total)]));
      const date = (article: Article) => Date.parse(article.published_at ?? article.created_at);
      setArticles((articleResult.data as Article[]).map(article => ({ ...article, views: views.get(article.id) ?? 0 }))
        .sort((a, b) => date(b) - date(a) || a.title.localeCompare(b.title, 'id')));
    }
    setLoading(false);
  };

  useEffect(() => { void fetchArticles(); }, []);

  const deleteArticle = async (article: Article) => {
    if (!(await feedback.confirm('Hapus artikel "' + article.title + '"?', 'Hapus artikel?', 'Hapus artikel'))) return;
    setPending(true);
    setActionError('');
    const { error } = await supabase.from('articles').delete().eq('id', article.id);
    if (error) setActionError('Artikel gagal dihapus. Coba lagi.');
    else setArticles(previous => previous.filter(item => item.id !== article.id));
    setActionArticle(null);
    setPending(false);
  };

  const toggleStatus = async (article: Article) => {
    const nextStatus = article.status === 'Published' ? 'Draft' : 'Published';
    if (!(await feedback.confirm(nextStatus === 'Published' ? 'Artikel akan tampil di toko.' : 'Artikel akan kembali ke daftar draf.', 'Ubah status artikel?', 'Lanjutkan'))) return;
    setPending(true);
    setActionError('');
    const { error } = await supabase.from('articles').update({ status: nextStatus, updated_at: new Date().toISOString() }).eq('id', article.id);
    if (error) setActionError('Status artikel gagal diubah. Coba lagi.');
    else await fetchArticles();
    setActionArticle(null);
    setPending(false);
  };

  const query = search.trim().toLowerCase();
  const matches = articles.filter(article =>
    (article.title.toLowerCase().includes(query) || (article.slug ?? '').toLowerCase().includes(query))
    && (filters.category === 'all' || filters.category === article.category));
  const filtered = matches.filter(article => selectedStatus === 'all' || selectedStatus === article.status);
  if (filters.sort === 'oldest') filtered.reverse();
  if (filters.sort === 'views') filtered.sort((a, b) => b.views - a.views);
  const categoryOptions = [...new Set([...categories, ...articles.map(article => article.category).filter(Boolean)])];
  const resetFilters = () => { setSearch(''); setFilters(defaultFilters); setSelectedStatus('all'); };
  const categorySelect = (values: typeof defaultFilters, update: (values: typeof defaultFilters) => void) =>
    <OwnerSelect className="owner-control" aria-label="Kategori artikel" value={values.category} onChange={e => update({ ...values, category: e.target.value })}>
      <option value="all">Semua kategori</option>{categoryOptions.map(category => <option key={category}>{category}</option>)}
    </OwnerSelect>;
  const sortSelect = (values: typeof defaultFilters, update: (values: typeof defaultFilters) => void) =>
    <OwnerSelect className="owner-control" aria-label="Urutkan artikel" value={values.sort} onChange={e => update({ ...values, sort: e.target.value as keyof typeof sortLabels })}>
      {Object.entries(sortLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </OwnerSelect>;

  return (
    <div className="owner-page owner-blog space-y-4">
      <header className="owner-list-heading">
        <div>{import.meta.env.VITE_DATA_SIMULATION === "1" && <p className="ledger-note mb-1">Data contoh</p>}<h1>Blog &amp; Artikel</h1><p className="owner-subtitle">Kelola artikel dan cerita pengrajin Ballqish.</p></div>
        <div className="owner-list-actions">
          <Link to="/blog/new" className="owner-control owner-control-primary"><Plus size={16} />Tulis artikel</Link>
        </div>
      </header>

      <div className="owner-list-toolbar">
        <div className="owner-list-tabs" role="group" aria-label="Status artikel">
          {statuses.map(status => <button type="button" key={status.value} aria-pressed={selectedStatus === status.value}
            onClick={() => setSelectedStatus(status.value)}>
            {status.title}<span>{matches.filter(article => status.value === 'all' || status.value === article.status).length}</span>
          </button>)}
        </div>
        <div className="owner-list-filter-row">
          <label className="owner-search"><Search size={16} /><input type="search" value={search} onChange={event => setSearch(event.target.value)}
            aria-label="Cari judul atau slug" placeholder="Cari judul atau slug" /></label>
          <div className="catalog-filter-wide owner-list-actions">{categorySelect(filters, setFilters)}{sortSelect(filters, setFilters)}</div>
          <button type="button" className="owner-control catalog-filter-mobile" onClick={() => setFilterDraft(filters)}><SlidersHorizontal size={16} />Filter</button>
        </div>
      </div>

      {actionError && <p role="alert" className="text-sm text-rose-700">{actionError}</p>}
      {loading ? <p className="owner-empty" role="status">Memuat artikel…</p> : failed ? (
        <div className="owner-empty"><h2>Artikel gagal dimuat</h2><button type="button" className="owner-control" onClick={() => void fetchArticles()}>Muat ulang</button></div>
      ) : filtered.length === 0 ? (
        <div className="owner-empty">
          <span className="owner-empty-icon">{articles.length ? <Search size={19} /> : <FileText size={19} />}</span>
          <h2>{articles.length ? 'Artikel tidak ditemukan' : 'Belum ada artikel'}</h2>
          <p>{articles.length ? 'Coba kata kunci lain, ubah status, atau reset filter.' : 'Tulis artikel pertama untuk mulai.'}</p>
          {articles.length ? <button type="button" className="owner-control owner-control-primary" onClick={resetFilters}>Reset filter</button>
            : <Link to="/blog/new" className="owner-control owner-control-primary"><Plus size={16} />Tulis artikel</Link>}
        </div>
      ) : (
        <div className="owner-blog-results">
          <table className="owner-blog-index" aria-label="Daftar artikel" role="table">
            <thead><tr><th scope="col">Artikel</th><th scope="col">Kategori</th><th scope="col">Penulis</th><th scope="col">Status</th><th scope="col">Pembaca</th><th scope="col">Terbit</th><th scope="col">Aksi</th></tr></thead>
            <tbody>{filtered.map(article => (
              <tr key={article.id}>
                <td className="blog-index-title"><Link className="blog-title-link" to={'/blog/edit/' + article.id}>
                  <ArticleCover key={`${article.status}:${article.cover_image}`} url={article.cover_image} status={article.status} />
                  <span className="min-w-0"><strong>{article.title}</strong><span className="blog-timing">{number.format(article.read_time_minutes || 3)} menit baca</span></span>
                </Link></td>
                <td className="blog-index-category">{article.category || '—'}<span className="blog-tablet-author">{article.author_name || 'Tim Ballqish'}</span></td>
                <td className="blog-index-author">{article.author_name || 'Tim Ballqish'}</td>
                <td className="blog-index-status"><span className="owner-status" data-tone={article.status === 'Published' ? 'green' : 'amber'}>{article.status === 'Published' ? 'Terbit' : 'Draf'}</span>
                  <span className="blog-mobile-timing">{article.published_at && displayDate(article.published_at) + " · "}{number.format(article.read_time_minutes || 3)} menit baca</span>
                </td>
                <td className="blog-index-views">{number.format(article.views)}<span className="blog-mobile-meta"> pembaca</span></td>
                <td className="blog-index-date">{displayDate(article.published_at)}</td>
                <td className="blog-index-actions"><div className="owner-list-actions">
                  {article.status === "Published" && <a className="owner-control owner-icon-control blog-wide-action" aria-label={"Lihat " + article.title + " di toko"}
                    href={articleUrl(article.slug)} target="_blank" rel="noopener noreferrer"><Eye size={15} /></a>}
                  <Link className="owner-control owner-icon-control blog-wide-action" to={'/blog/edit/' + article.id} aria-label={'Edit ' + article.title}><Edit3 size={15} /></Link>
                  <button type="button" className="owner-control owner-icon-control" aria-label={'Aksi ' + article.title} onClick={() => setActionArticle(article)}><MoreHorizontal size={18} /></button>
                </div></td>
              </tr>
            ))}</tbody>
          </table>
          <div className="owner-list-meta">{filtered.length} artikel ditampilkan</div>
        </div>
      )}

      {feedback.dialog}
      {filterDraft && <OwnerDialog title="Filter artikel" onClose={() => setFilterDraft(null)}>
        <div className="owner-filter-fields">
          <label>Kategori{categorySelect(filterDraft, setFilterDraft)}</label>
          <label>Urutkan{sortSelect(filterDraft, setFilterDraft)}</label>
        </div>
        <footer className="owner-dialog-actions">
          <button type="button" className="owner-control" onClick={() => setFilterDraft(defaultFilters)}>Reset</button>
          <button type="button" className="owner-control owner-control-primary" onClick={() => { setFilters(filterDraft); setFilterDraft(null); }}>Terapkan</button>
        </footer>
      </OwnerDialog>}
      {actionArticle && <OwnerDialog title="Aksi artikel" onClose={() => setActionArticle(null)}>
        <div className="owner-dialog-menu">
          <button type="button" className="owner-control" onClick={() => navigate('/blog/edit/' + actionArticle.id)}><Edit3 size={16} />Edit artikel</button>
          {actionArticle.status === 'Published' && <a className="owner-control" target="_blank" rel="noopener noreferrer" href={articleUrl(actionArticle.slug)}><ExternalLink size={16} />Lihat di toko</a>}
          <button type="button" className="owner-control" disabled={pending} onClick={() => void toggleStatus(actionArticle)}>
            {actionArticle.status === 'Published' ? 'Jadikan draf' : 'Terbitkan artikel'}
          </button>
          <button type="button" className="owner-control text-rose-700" disabled={pending} onClick={() => void deleteArticle(actionArticle)}><Trash2 size={16} />Hapus artikel</button>
        </div>
      </OwnerDialog>}
    </div>
  );
}
