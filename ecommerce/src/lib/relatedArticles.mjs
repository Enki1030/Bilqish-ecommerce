/**
 * Memilih artikel terkait dari daftar yang sudah diurutkan terbaru dulu.
 * Daftar diputar mulai dari artikel setelah yang sedang dibaca, dengan kategori yang sama didahulukan,
 * sehingga setiap artikel mendapat tautan masuk, bukan hanya beberapa artikel yang sama.
 */
export function relatedArticles(articles, slug, limit = 3) {
  const position = articles.findIndex(article => article.slug === slug);
  const category = articles[position]?.category;
  const rotated = [...articles.slice(position + 1), ...articles.slice(0, Math.max(position, 0))];
  return [...rotated.filter(article => article.category === category),
    ...rotated.filter(article => article.category !== category)].slice(0, limit);
}
