export function relatedArticles(articles, slug) {
  const position = articles.findIndex(article => article.slug === slug);
  const current = articles[position];
  const candidates = [...articles.slice(position + 1), ...articles.slice(0, Math.max(position, 0))];
  const [next, ...rest] = candidates;
  if (!next) return [];

  // Keep the next article in rotation linked even when its category has few articles.
  const sameCategory = rest.filter(article => article.category === current?.category);
  const otherCategories = rest.filter(article => article.category !== current?.category);
  return [...sameCategory.slice(0, 2), next, ...otherCategories].slice(0, 3);
}
