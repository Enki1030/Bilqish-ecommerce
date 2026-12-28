const configured = import.meta.env.VITE_STOREFRONT_ORIGIN;

export const storefrontOrigin = typeof configured === 'string' && /^https:\/\/[^/]+$/.test(configured) ? configured : 'https://ballqish.com';
export const articleUrl = (slug: string) => `${storefrontOrigin}/blog/${encodeURIComponent(slug)}`;
