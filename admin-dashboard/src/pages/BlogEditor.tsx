import { PhotoDrop, PhotoProgressCard } from '../components/OwnerPhoto';
import type { PhotoProgress } from '../components/OwnerPhoto';
import { useOwnerFeedback } from '../components/OwnerFeedback';
import { OwnerSelect } from '../components/OwnerSelect';
import { useEffect, useState, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { 
  ArrowLeft, Save, Upload, Image as ImageIcon, Sparkles, 
  Eye, Check, Link as LinkIcon, Bold, Italic, Underline as UnderlineIcon, 
  Heading1, Heading2, Heading3, List, ListOrdered, Quote, Minus, Undo, Redo
} from 'lucide-react';
import { useEditor, EditorContent } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import StarterKit from '@tiptap/starter-kit';
import ImageExtension from '@tiptap/extension-image';
import LinkExtension from '@tiptap/extension-link';
import UnderlineExtension from '@tiptap/extension-underline';
import Placeholder from '@tiptap/extension-placeholder';
import { OwnerDialog } from '../components/OwnerDialog';
import { supabase } from '../lib/supabase';
import { convertToWebP, imageInputError } from '../lib/productImage';
import { canonicalBlogMedia, previewBlogMedia, uploadBlogMedia, usePrivateBlogMedia } from '../lib/stagingBlogMedia';


export default function BlogEditor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const feedback = useOwnerFeedback();
  const uploadBusy = useRef(false);
  const mediaPreviews = useRef(new Map<string,string>());
  const [photoProgress, setPhotoProgress] = useState<PhotoProgress | null>(null);
  const inlineImageInputRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [products, setProducts] = useState<any[]>([]);

  // Form States
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [excerpt, setExcerpt] = useState('');
  const [metaTitle, setMetaTitle] = useState('');
  const [metaDescription, setMetaDescription] = useState('');
  const [coverImage, setCoverImage] = useState('');
  const [category, setCategory] = useState('Tips & Perawatan');
  const [authorName, setAuthorName] = useState('Tim Pengrajin Ballqish');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [status, setStatus] = useState<'Draft' | 'Published'>('Published');
  const [readTimeMinutes, setReadTimeMinutes] = useState(3);
  const [featuredProductIds, setFeaturedProductIds] = useState<string[]>([]);

  // TipTap Editor Setup
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        bulletList: {
          HTMLAttributes: {
            class: 'list-disc pl-6 my-3 space-y-1'
          }
        },
        orderedList: {
          HTMLAttributes: {
            class: 'list-decimal pl-6 my-3 space-y-1'
          }
        },
        blockquote: {
          HTMLAttributes: {
            class: 'border-l-4 border-[#2850BF] pl-4 py-2 my-4 italic bg-[#faf9f6] text-gray-700 rounded-r-lg'
          }
        }
      }),
      UnderlineExtension,
      ImageExtension.configure({
        HTMLAttributes: {
          class: 'rounded-xl shadow-md my-4 max-h-[450px] w-full object-cover'
        }
      }),
      LinkExtension.configure({
        openOnClick: false,
        HTMLAttributes: {
          class: 'text-[#2850BF] underline font-semibold cursor-pointer'
        }
      }),
      Placeholder.configure({
        placeholder: 'Mulai ketik artikel Anda di sini... Sorot teks untuk memunculkan menu format atau drag & drop gambar ke sini.'
      })
    ],
    content: '<p></p>',
    onUpdate: ({ editor }) => {
      // Calculate reading time based on word count
      const text = editor.getText();
      const words = text.trim().split(/\s+/).filter(Boolean).length;
      const readTime = Math.max(1, Math.ceil(words / 180));
      setReadTimeMinutes(readTime);
    }
  });

  useEffect(() => {
    fetchProducts();
    if (id) {
      fetchArticle(id);
    }
  }, [id]);

  const fetchProducts = async () => {
    const { data } = await supabase.from('products').select('id, name, price, image_url');
    if (data) setProducts(data);
  };

  const fetchArticle = async (articleId: string) => {
    setLoading(true);
    const { data, error } = await supabase
      .from('articles')
      .select('*')
      .eq('id', articleId)
      .single();

    if (!error && data) {
      setTitle(data.title || '');
      setSlug(data.slug || '');
      setExcerpt(data.excerpt || '');
      setMetaTitle(data.meta_title || '');
      setMetaDescription(data.meta_description || '');
      let cover = data.cover_image || '';
      let body = data.content || '';
      if (usePrivateBlogMedia) {
        try {
          [cover,body] = await Promise.all([
            previewBlogMedia(cover,mediaPreviews.current),
            previewBlogMedia(body,mediaPreviews.current),
          ]);
        } catch {
          void feedback.alert('Sebagian pratinjau gambar privat tidak dapat dimuat.');
        }
      }
      setCoverImage(cover);
      setCategory(data.category || 'Tips & Perawatan');
      setAuthorName(data.author_name || 'Tim Pengrajin Ballqish');
      setStatus(data.status || 'Published');
      setReadTimeMinutes(data.read_time_minutes || 3);
      setFeaturedProductIds(data.featured_product_ids || []);
      
      if (editor) {
        editor.commands.setContent(body);
      }
    }
    setLoading(false);
  };

  // Auto-slugifier
  const handleTitleChange = (val: string) => {
    setTitle(val);
    if (!id) {
      const generatedSlug = val
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)+/g, '');
      setSlug(generatedSlug);
    }
  };

  // Upload Image to Supabase Storage ('product-image') as WebP
  const handleUploadImage = async (file: File): Promise<string | null> => {
    if (uploadBusy.current) return null;
    uploadBusy.current = true;
    setPhotoProgress({ title: "Menyiapkan foto", detail: file.name });
    try {
      const webpFile = await convertToWebP(file).catch(() => null);
      if (!webpFile) { void feedback.alert(imageInputError, "Foto tidak dapat dipakai"); return null; }
      setPhotoProgress({ title: "Mengunggah foto", detail: file.name });
      if (usePrivateBlogMedia) return await uploadBlogMedia(webpFile,mediaPreviews.current);
      const storage = supabase.storage.from("product-image");
      const filePath = "blog/blog-" + crypto.randomUUID() + ".webp";
      const { error } = await storage.upload(filePath, webpFile, { contentType: "image/webp", cacheControl: "3600", upsert: true });
      if (error) throw error;
      return storage.getPublicUrl(filePath).data.publicUrl;
    } catch {
      void feedback.alert("Periksa koneksi dan akses admin.", "Foto gagal diunggah");
      return null;
    } finally {
      uploadBusy.current = false;
      setPhotoProgress(null);
    }
  };

  const handleCoverUpload = async ([file]: File[]) => {
    if (!file) return;
    const url = await handleUploadImage(file);
    if (url) setCoverImage(url);
  };

  const handleInlineImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editor) return;
    const url = await handleUploadImage(file);
    if (url) {
      editor.chain().focus().setImage({ src: url }).run();
    }
  };

  // Drag and Drop Images onto Editor Canvas
  const handleEditorDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      e.preventDefault();
      const file = e.dataTransfer.files[0];
      if (file.type.startsWith('image/')) {
        const url = await handleUploadImage(file);
        if (url && editor) {
          editor.chain().focus().setImage({ src: url }).run();
        }
      }
    }
  };

  // Helper to ensure unique slug in Supabase
  const resolveUniqueSlug = async (rawSlug: string, currentId?: string): Promise<string> => {
    let cleanSlug = rawSlug
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)+/g, '');

    if (!cleanSlug) {
      cleanSlug = `artikel-${Date.now()}`;
    }

    let candidateSlug = cleanSlug;
    let counter = 1;

    while (true) {
      let query = supabase
        .from('articles')
        .select('id')
        .eq('slug', candidateSlug);

      if (currentId) {
        query = query.neq('id', currentId);
      }

      const { data, error } = await query.maybeSingle();

      // If no other article has this slug, it's safe and unique!
      if (!data || error) {
        return candidateSlug;
      }

      // Suffix with incrementing counter
      counter++;
      candidateSlug = `${cleanSlug}-${counter}`;
    }
  };

  // Save Article
  const handleSave = async (publishStatus: 'Draft' | 'Published') => {
    if (!title.trim()) {
      void feedback.alert('Isi judul sebelum menyimpan artikel.');
      return;
    }
    if (!editor || uploadBusy.current || saving) return;

    setSaving(true);

    try {
      // Resolve unique slug automatically
      const uniqueSlug = await resolveUniqueSlug(slug || title, id);
      setSlug(uniqueSlug);

      const contentHtml = usePrivateBlogMedia ? canonicalBlogMedia(editor.getHTML(),mediaPreviews.current) : editor.getHTML();
      const cover = usePrivateBlogMedia ? canonicalBlogMedia(coverImage,mediaPreviews.current) : coverImage;
      if (usePrivateBlogMedia && [contentHtml,cover].some(value=>value.includes('/storage/v1/object/sign/article-drafts/'))) {
        void feedback.alert('Unggah ulang media privat dari editor agar tautan pratinjau tidak disimpan.');
        setSaving(false);
        return;
      }

      const payload: any = {
        title: title.trim(),
        slug: uniqueSlug,
        excerpt: excerpt.trim(),
        content: contentHtml,
        cover_image: cover,
        category,
        author_name: authorName,
        status: publishStatus,
        ...(usePrivateBlogMedia && {meta_title:metaTitle.trim() || null,meta_description:metaDescription.trim() || null}),
        read_time_minutes: readTimeMinutes,
        featured_product_ids: featuredProductIds,
        updated_at: new Date().toISOString()
      };

      if (!id) {
        payload.published_at = new Date().toISOString();
        const { data, error } = await supabase.from('articles').insert([payload]).select().single();
        if (error) {
          throw error;
        }
      } else {
        const { error } = await supabase.from('articles').update(payload).eq('id', id);
        if (error) {
          throw error;
        }
      }

      setSaving(false);
      await feedback.alert(publishStatus === 'Published' ? 'Artikel berhasil diterbitkan.' : 'Draf artikel berhasil disimpan.', 'Artikel tersimpan');
      navigate('/blog');
    } catch {
      void feedback.alert('Periksa isian artikel dan coba lagi.', 'Artikel gagal disimpan');
      setSaving(false);
    }
  };

  const toggleProductSelect = (pId: string) => {
    setFeaturedProductIds(prev => 
      prev.includes(pId) ? prev.filter(x => x !== pId) : [...prev, pId]
    );
  };

  const categories = ['Tips & Perawatan', 'Kisah Pengrajin', 'Gaya & Tren', 'Grosir & Usaha', 'Behind the Scenes'];

  if (loading) {
    return (
      <div className="text-center py-24 text-gray-400 space-y-2">
        <div className="w-8 h-8 border-2 border-[#2850BF] border-t-transparent rounded-full animate-spin mx-auto"></div>
        <p className="text-xs">Memuat editor...</p>
      </div>
    );
  }

  const settingsPanel = <>

          {/* Cover Image Upload Box */}
          <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-xs space-y-3">
            <label className="block text-xs font-semibold text-gray-800">
              Gambar Cover Utama (WebP)
            </label>

            {coverImage && <div className="owner-photo-preview">
              <img src={coverImage} alt="Pratinjau cover artikel" />
              <button type="button" className="owner-control" onClick={() => setCoverImage("")}>Hapus cover</button>
            </div>}
            <PhotoDrop title="Tarik atau pilih foto cover" detail="JPG, PNG, atau WebP. Maksimal 10 MB."
              busy={Boolean(photoProgress)} onFiles={files => void handleCoverUpload(files)} />
            {settingsOpen && photoProgress && <PhotoProgressCard progress={photoProgress} />}
            <input
              type="url"
              value={coverImage}
              onChange={e => setCoverImage(e.target.value)}
              placeholder="Atau tempel URL gambar..."
              className="w-full text-xs border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none"
            />
          </div>

          {/* Publishing Meta Settings */}
          <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-xs space-y-4">
            <h3 className="text-xs font-semibold text-gray-900 border-b border-gray-100 pb-2">
              Pengaturan Publikasi
            </h3>

            <div>
              <label className="block text-[11px] font-semibold text-gray-700 mb-1">Kategori</label>
              <OwnerSelect aria-label="Kategori artikel"
                value={category}
                onChange={e => setCategory(e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-[#2850BF] bg-white cursor-pointer"
              >
                {categories.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </OwnerSelect>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-gray-700 mb-1">Nama Penulis</label>
              <input
                type="text"
                value={authorName}
                onChange={e => setAuthorName(e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-[#2850BF]"
                placeholder="Contoh: Master Pengrajin Ballqish"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-gray-700 mb-1">Estimasi Waktu Baca</label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="1"
                  max="60"
                  value={readTimeMinutes}
                  onChange={e => setReadTimeMinutes(parseInt(e.target.value) || 1)}
                  className="w-20 border border-gray-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-[#2850BF]"
                />
                <span className="text-xs text-gray-500">Menit</span>
              </div>
            </div>
            {usePrivateBlogMedia && (
              <fieldset className="space-y-3 border-t border-gray-100 pt-3">
                <legend className="text-xs font-semibold">SEO</legend>
                <label className="block text-xs">Judul SEO
                  <input className="owner-control mt-1 w-full" value={metaTitle} maxLength={60}
                    onChange={event=>setMetaTitle(event.target.value)} placeholder="Gunakan judul artikel" />
                </label>
                <label className="block text-xs">Deskripsi SEO
                  <textarea className="owner-control mt-1 w-full" value={metaDescription} maxLength={160} rows={3}
                    onChange={event=>setMetaDescription(event.target.value)} placeholder="Gunakan ringkasan artikel" />
                </label>
              </fieldset>
            )}
          </div>

          {/* Content-to-Commerce: Featured Products */}
          <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-xs space-y-3">
            <div className="flex items-center justify-between border-b border-gray-100 pb-2">
              <div>
                <span className="text-[10px] font-bold text-[#2850BF]">Produk terkait</span>
                <h3 className="text-xs font-semibold text-gray-900">Sepatu yang tampil di artikel</h3>
              </div>
              <Sparkles size={16} className="text-[#2850BF]" />
            </div>

            <div className="space-y-2 max-h-60 overflow-y-auto no-scrollbar pt-1">
              {products.map(prod => {
                const isSelected = featuredProductIds.includes(prod.id);
  return (
                  <div
                    key={prod.id}
                    onClick={() => toggleProductSelect(prod.id)}
                    className={`flex items-center gap-2.5 p-2 rounded-xl border transition-all cursor-pointer ${
                      isSelected ? 'border-[#2850BF] bg-rose-50/50' : 'border-gray-200 hover:border-gray-300 bg-white'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => {}}
                      className="rounded border-gray-300 text-[#2850BF] focus:ring-[#2850BF] w-4 h-4 cursor-pointer"
                    />
                    {prod.image_url
                      ? <img src={prod.image_url} alt="" className="w-9 h-9 object-contain bg-gray-50 rounded" />
                      : <span aria-hidden="true" className="w-9 h-9 shrink-0 bg-gray-50 rounded" />}
                    <div className="min-w-0 flex-1 text-xs">
                      <p className="font-semibold text-gray-900 truncate">{prod.name}</p>
                      <p className="text-[10px] text-gray-500 font-bold">Rp {prod.price?.toLocaleString('id-ID')}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

  </>;

  return (
    <div className="owner-page space-y-6 pb-20 w-full">
      
      <div className="blog-editor-toolbar">
        <div className="owner-list-actions">
          <button type="button" className="owner-control" onClick={() => navigate("/blog")}><ArrowLeft size={16} />Kembali</button>
          <span className="owner-status" data-tone={id && status === "Published" ? "green" : "amber"}>{id && status === "Published" ? "Terbit" : "Draf"}</span>
        </div>
        <div className="owner-list-actions">
          <button type="button" className="owner-control" onClick={() => void handleSave("Draft")} disabled={saving || Boolean(photoProgress)}>Simpan draf</button>
          <button type="button" className="owner-control owner-control-primary" onClick={() => void handleSave("Published")} disabled={saving}>{saving ? "Menyimpan…" : "Terbitkan"}</button>
        </div>
      </div>
      <div className="blog-editor-settings-trigger owner-list-actions">
        <button type="button" className="owner-control" onClick={() => setSettingsOpen(true)}>Pengaturan artikel</button>
        <span className="ledger-note">{featuredProductIds.length} produk terkait</span>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 w-full">
        
        {/* LEFT / MAIN COLUMN: Expansive Document Canvas */}
        <div className="lg:col-span-8 xl:col-span-9 space-y-6">
          
          <div className="blog-editor-paper bg-white p-6 sm:p-10 rounded-2xl border border-gray-200 shadow-xs space-y-6">
            
            {/* Title Input (Medium/Notion Style) */}
            <div>
              <input
                type="text"
                value={title}
                onChange={e => handleTitleChange(e.target.value)}
                placeholder="Judul artikel"
                className="w-full text-2xl sm:text-3xl font-semibold text-gray-900 placeholder-gray-300 focus:outline-none border-b border-transparent focus:border-gray-200 pb-2"
              />
              <div className="flex items-center gap-2 mt-2 text-xs text-gray-500">
                <span>Slug URL:</span>
                <input
                  type="text"
                  value={slug}
                  onChange={e => setSlug(e.target.value)}
                  className="flex-1 bg-gray-50 border border-gray-200 px-2 py-0.5 rounded text-xs text-gray-700 focus:outline-none"
                  placeholder="judul-artikel-anda"
                />
              </div>
            </div>

            {/* Excerpt / Summary Textarea */}
            <div>
              <label className="block text-[11px] font-medium text-gray-700 mb-1">
                Ringkasan artikel
              </label>
              <textarea
                value={excerpt}
                onChange={e => setExcerpt(e.target.value)}
                rows={2}
                placeholder="Tulis ringkasan singkat 1-2 kalimat untuk preview di Google dan kartu blog..."
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-[#2850BF]"
              />
            </div>

            {/* TIPTAP WYSIWYG TOOLBAR */}
            {editor && (
              <div className="border border-gray-200 rounded-xl p-1.5 bg-gray-50/90 flex flex-wrap items-center gap-1">
                
                {/* Heading Options */}
                <button
                  type="button"
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
                  className={`px-2.5 py-1 rounded text-xs font-bold transition-colors cursor-pointer ${
                    editor.isActive('heading', { level: 2 }) ? 'bg-gray-900 text-white' : 'text-gray-700 hover:bg-gray-200'
                  }`}
                  title="Heading 2 (H2)"
                >
                  H2
                </button>
                <button
                  type="button"
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
                  className={`px-2.5 py-1 rounded text-xs font-bold transition-colors cursor-pointer ${
                    editor.isActive('heading', { level: 3 }) ? 'bg-gray-900 text-white' : 'text-gray-700 hover:bg-gray-200'
                  }`}
                  title="Heading 3 (H3)"
                >
                  H3
                </button>

                <span className="h-4 w-px bg-gray-300 mx-1" />

                {/* Formats */}
                <button
                  type="button"
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => editor.chain().focus().toggleBold().run()}
                  className={`p-1.5 rounded transition-colors cursor-pointer ${
                    editor.isActive('bold') ? 'bg-gray-900 text-white' : 'text-gray-700 hover:bg-gray-200'
                  }`}
                  title="Tebal (Ctrl+B)"
                >
                  <Bold size={15} />
                </button>
                <button
                  type="button"
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => editor.chain().focus().toggleItalic().run()}
                  className={`p-1.5 rounded transition-colors cursor-pointer ${
                    editor.isActive('italic') ? 'bg-gray-900 text-white' : 'text-gray-700 hover:bg-gray-200'
                  }`}
                  title="Miring (Ctrl+I)"
                >
                  <Italic size={15} />
                </button>
                <button
                  type="button"
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => editor.chain().focus().toggleUnderline().run()}
                  className={`p-1.5 rounded transition-colors cursor-pointer ${
                    editor.isActive('underline') ? 'bg-gray-900 text-white' : 'text-gray-700 hover:bg-gray-200'
                  }`}
                  title="Garis Bawah (Ctrl+U)"
                >
                  <UnderlineIcon size={15} />
                </button>

                <span className="h-4 w-px bg-gray-300 mx-1" />

                {/* Lists & Quote */}
                <button
                  type="button"
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => editor.chain().focus().toggleBulletList().run()}
                  className={`p-1.5 rounded transition-colors cursor-pointer ${
                    editor.isActive('bulletList') ? 'bg-gray-900 text-white' : 'text-gray-700 hover:bg-gray-200'
                  }`}
                  title="Daftar Bullet (•)"
                >
                  <List size={15} />
                </button>
                <button
                  type="button"
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => editor.chain().focus().toggleOrderedList().run()}
                  className={`p-1.5 rounded transition-colors cursor-pointer ${
                    editor.isActive('orderedList') ? 'bg-gray-900 text-white' : 'text-gray-700 hover:bg-gray-200'
                  }`}
                  title="Daftar Nomor (1.)"
                >
                  <ListOrdered size={15} />
                </button>
                <button
                  type="button"
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => editor.chain().focus().toggleBlockquote().run()}
                  className={`p-1.5 rounded transition-colors cursor-pointer ${
                    editor.isActive('blockquote') ? 'bg-gray-900 text-white' : 'text-gray-700 hover:bg-gray-200'
                  }`}
                  title="Kutipan / Blockquote"
                >
                  <Quote size={15} />
                </button>

                <span className="h-4 w-px bg-gray-300 mx-1" />

                {/* Insert Image Button */}
                <button
                  type="button"
                  onClick={() => inlineImageInputRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold text-gray-700 hover:bg-gray-200 cursor-pointer"
                  title="Sisipkan Foto"
                >
                  <ImageIcon size={15} className="text-[#2850BF]" />
                  <span>+ Foto</span>
                </button>
                <input
                  type="file"
                  ref={inlineImageInputRef}
                  onChange={handleInlineImageUpload}
                  accept="image/*"
                  className="hidden"
                />

                <span className="h-4 w-px bg-gray-300 mx-1" />

                {/* Undo / Redo */}
                <button
                  type="button"
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => editor.chain().focus().undo().run()}
                  className="p-1.5 rounded text-gray-700 hover:bg-gray-200 cursor-pointer"
                  title="Undo (Ctrl+Z)"
                >
                  <Undo size={15} />
                </button>
                <button
                  type="button"
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => editor.chain().focus().redo().run()}
                  className="p-1.5 rounded text-gray-700 hover:bg-gray-200 cursor-pointer"
                  title="Redo (Ctrl+Y)"
                >
                  <Redo size={15} />
                </button>
              </div>
            )}

            {/* FLOATING BUBBLE MENU (Appears when text is highlighted) */}
            {editor && (
              <BubbleMenu editor={editor}>
                <div className="flex items-center gap-0.5 bg-gray-900 text-white p-1 rounded-xl shadow-2xl border border-gray-700 text-xs">
                  <button
                    type="button"
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => editor.chain().focus().toggleBold().run()}
                    className={`p-1.5 rounded hover:bg-gray-800 cursor-pointer ${
                      editor.isActive('bold') ? 'text-amber-300 font-bold' : 'text-white'
                    }`}
                  >
                    <Bold size={14} />
                  </button>
                  <button
                    type="button"
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => editor.chain().focus().toggleItalic().run()}
                    className={`p-1.5 rounded hover:bg-gray-800 cursor-pointer ${
                      editor.isActive('italic') ? 'text-amber-300 font-bold' : 'text-white'
                    }`}
                  >
                    <Italic size={14} />
                  </button>
                  <button
                    type="button"
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => editor.chain().focus().toggleUnderline().run()}
                    className={`p-1.5 rounded hover:bg-gray-800 cursor-pointer ${
                      editor.isActive('underline') ? 'text-amber-300 font-bold' : 'text-white'
                    }`}
                  >
                    <UnderlineIcon size={14} />
                  </button>
                  <span className="h-3 w-px bg-gray-700 mx-1" />
                  <button
                    type="button"
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
                    className={`px-2 py-1 rounded hover:bg-gray-800 font-bold cursor-pointer ${
                      editor.isActive('heading', { level: 2 }) ? 'text-amber-300' : 'text-white'
                    }`}
                  >
                    H2
                  </button>
                  <button
                    type="button"
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
                    className={`px-2 py-1 rounded hover:bg-gray-800 font-bold cursor-pointer ${
                      editor.isActive('heading', { level: 3 }) ? 'text-amber-300' : 'text-white'
                    }`}
                  >
                    H3
                  </button>
                  <button
                    type="button"
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => editor.chain().focus().toggleBlockquote().run()}
                    className={`p-1.5 rounded hover:bg-gray-800 cursor-pointer ${
                      editor.isActive('blockquote') ? 'text-amber-300' : 'text-white'
                    }`}
                  >
                    <Quote size={14} />
                  </button>
                </div>
              </BubbleMenu>
            )}

            {/* EXPANSIVE EDITOR CANVAS (Click anywhere to type) */}
            <div 
              onClick={(e) => {
                if (editor && !(e.target as HTMLElement).closest('button, a, input, img')) {
                  if (editor.isEmpty) {
                    editor.commands.focus('start');
                  } else {
                    editor.commands.focus();
                  }
                }
              }}
              onDrop={handleEditorDrop} 
              onDragOver={e => e.preventDefault()}
              className="min-h-[500px] border border-dashed border-gray-200 rounded-xl p-4 sm:p-8 focus-within:border-[#2850BF] transition-colors bg-white cursor-text tiptap-article-wrapper flex flex-col"
            >
              <EditorContent editor={editor} className="prose max-w-none focus:outline-none flex-1 min-h-[460px]" />
            </div>

          </div>

        </div>

        {/* RIGHT COLUMN: Settings, Cover, & Product Promotion */}
        {!settingsOpen && <aside className="blog-editor-settings-desktop lg:col-span-4 xl:col-span-3 space-y-4">{settingsPanel}</aside>}
        {settingsOpen && <OwnerDialog title="Pengaturan artikel" onClose={() => setSettingsOpen(false)}><div className="space-y-3">{settingsPanel}</div></OwnerDialog>}

      </div>

      {!settingsOpen && photoProgress && <div className="owner-upload-floating"><PhotoProgressCard progress={photoProgress} /></div>}
      {feedback.dialog}
      {/* Editor ProseMirror Styling */}
      <style>{`
        .tiptap-article-wrapper {
          cursor: text;
        }
        .tiptap-article-wrapper .ProseMirror {
          min-height: 460px;
          height: 100%;
          cursor: text;
          outline: none;
        }
        .tiptap-article-wrapper .ProseMirror:focus {
          outline: none;
        }
        .tiptap-article-wrapper .ProseMirror h2 {
          font-size: 1.5rem;
          font-weight: 700;
          color: #111827;
          margin-top: 1.5rem;
          margin-bottom: 0.5rem;
          line-height: 1.3;
        }
        .tiptap-article-wrapper .ProseMirror h3 {
          font-size: 1.25rem;
          font-weight: 600;
          color: #1f2937;
          margin-top: 1.25rem;
          margin-bottom: 0.35rem;
          line-height: 1.3;
        }
        .tiptap-article-wrapper .ProseMirror p {
          color: #374151;
          line-height: 1.75;
          margin-bottom: 1rem;
          font-size: 0.95rem;
        }
        .tiptap-article-wrapper .ProseMirror ul {
          list-style-type: disc !important;
          padding-left: 1.5rem !important;
          margin: 1rem 0 !important;
          color: #374151;
        }
        .tiptap-article-wrapper .ProseMirror ol {
          list-style-type: decimal !important;
          padding-left: 1.5rem !important;
          margin: 1rem 0 !important;
          color: #374151;
        }
        .tiptap-article-wrapper .ProseMirror li {
          margin-bottom: 0.35rem;
        }
        .tiptap-article-wrapper .ProseMirror blockquote {
          border-left: 4px solid #2850BF !important;
          padding-left: 1rem !important;
          font-style: italic !important;
          color: #4b5563 !important;
          background-color: #faf9f6 !important;
          padding-top: 0.5rem !important;
          padding-bottom: 0.5rem !important;
          margin: 1.25rem 0 !important;
          border-radius: 0 0.5rem 0.5rem 0 !important;
        }
        .tiptap-article-wrapper .ProseMirror p.is-editor-empty:first-child::before {
          color: #adb5bd;
          content: attr(data-placeholder);
          float: left;
          height: 0;
          pointer-events: none;
        }
      `}</style>
    </div>
  );
}
