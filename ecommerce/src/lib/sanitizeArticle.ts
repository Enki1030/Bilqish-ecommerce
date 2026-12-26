import sanitizeHtml from 'sanitize-html';

export function storefrontPath(segment: 'blog' | 'product', value: string): string {
  return `/${segment}/${encodeURIComponent(value)}`;
}

export function storefrontOrigin(value: string, local = false): string | undefined {
  try {
    const url = new URL(value);
    const localHttp = local && url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if ((url.protocol === 'https:' || localHttp) && !url.username && !url.password &&
      url.pathname === '/' && !url.search && !url.hash) return url.origin;
  } catch {
    // Invalid configuration falls back to the known storefront origin.
  }
}

export function articleImageUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const src = value.trim();
  if (!src || /[\u0000-\u0020\u007f\\]/.test(src)) return;
  if (src.startsWith('/') && !src.startsWith('//')) return src;
  if (!/^https?:\/\//i.test(src)) return;
  try {
    const url = new URL(src);
    if (!url.username && !url.password) return src;
  } catch {
    // A malformed image URL is omitted from the rendered article.
  }
}

/** `imageAlt` dipakai untuk gambar yang belum diberi teks alternatif oleh penulis. */
export function sanitizeArticleHtml(content: string, imageAlt = ''): string {
  return sanitizeHtml(content ?? '', {
    allowedTags: [
      'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'hr',
      'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del', 'blockquote', 'ul', 'ol', 'li',
      'a', 'img', 'code', 'pre', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'span', 'div',
    ],
    allowedAttributes: {
      '*': ['class', 'title'],
      a: ['href', 'target', 'rel'],
      img: ['src', 'alt', 'width', 'height', 'loading'],
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesByTag: { img: ['http', 'https', 'data'] },
    allowProtocolRelative: false,
    transformTags: {
      a: (tagName, attribs) => {
        if (attribs.target === '_blank') attribs.rel = 'noopener noreferrer';
        else if (attribs.target !== '_self') delete attribs.target;
        return { tagName, attribs };
      },
      img: (tagName, attribs) => {
        const src = attribs.src?.trim() ?? '';
        if (!articleImageUrl(src) && !/^data:image\/(?:png|jpe?g|webp|gif);base64,[a-z0-9+/=]+$/i.test(src)) {
          delete attribs.src;
        }
        if (imageAlt && !attribs.alt?.trim()) attribs.alt = imageAlt;
        if (imageAlt) attribs.loading = 'lazy';
        return { tagName, attribs };
      },
    },
  });
}
