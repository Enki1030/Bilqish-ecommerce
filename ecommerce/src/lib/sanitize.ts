/**
 * Utility sanitasi input dan HTML untuk Storefront Ballqish.
 * Mencegah XSS (Cross-Site Scripting) tanpa dependensi eksternal berlebih.
 */

/**
 * Escape string biasa untuk interpolasi aman ke dalam HTML template literal.
 */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Validasi apakah URL aman untuk tautan atau resource gambar.
 * Mencegah skema berbahaya seperti `javascript:`, `vbscript:`, atau `data:text/html`.
 */
export function isSafeUrl(url: unknown, allowDataImage = false): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;

  // Relative URLs
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return true;
  }

  // Safe protocols
  if (/^(https?|mailto|tel):/i.test(trimmed)) {
    return true;
  }

  // Data URLs for images only
  if (allowDataImage && /^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(trimmed)) {
    return true;
  }

  return false;
}

/**
 * Sanitasi konten HTML dari TipTap Editor (Artikel Blog) sebelum di-render dengan set:html.
 * Mempertahankan format teks, gambar, dan link yang sah, sembari membuang script, event handler, dan iframe.
 */
export function sanitizeArticleHtml(dirtyHtml: string): string {
  if (!dirtyHtml || typeof dirtyHtml !== 'string') return '';

  // 1. Buang elemen berbahaya beserta isinya (script, style, iframe, object, embed, form, input, button)
  let clean = dirtyHtml
    .replace(/<\s*script[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, '')
    .replace(/<\s*style[^>]*>[\s\S]*?<\s*\/\s*style\s*>/gi, '')
    .replace(/<\s*iframe[^>]*>[\s\S]*?<\s*\/\s*iframe\s*>/gi, '')
    .replace(/<\s*object[^>]*>[\s\S]*?<\s*\/\s*object\s*>/gi, '')
    .replace(/<\s*embed[^>]*>[\s\S]*?<\s*\/\s*embed\s*>/gi, '')
    .replace(/<\s*form[^>]*>[\s\S]*?<\s*\/\s*form\s*>/gi, '');

  // 2. Daftar tag yang diizinkan (allowlist untuk TipTap output)
  const allowedTags = new Set([
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'p', 'br', 'hr',
    'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del',
    'blockquote', 'ul', 'ol', 'li',
    'a', 'img',
    'code', 'pre',
    'table', 'thead', 'tbody', 'tr', 'th', 'td',
    'span', 'div'
  ]);

  // 3. Parser regex untuk membersihkan setiap tag dan atributnya
  clean = clean.replace(/<\/?([a-z0-9_-]+)([^>]*)>/gi, (fullMatch, rawTagName, rawAttrs) => {
    const tagName = rawTagName.toLowerCase();

    // Jika tag tidak ada di allowlist, buang tag (tetapi pertahankan teks jika closing/opening standar)
    if (!allowedTags.has(tagName)) {
      return '';
    }

    // Closing tag
    if (fullMatch.startsWith('</')) {
      return `</${tagName}>`;
    }

    // Parsing atribut yang diizinkan
    const attrRegex = /([a-z0-9_-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/gi;
    let attrMatch: RegExpExecArray | null;
    const cleanAttrs: string[] = [];

    while ((attrMatch = attrRegex.exec(rawAttrs)) !== null) {
      const attrName = attrMatch[1].toLowerCase();
      const attrVal = attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? '';

      // TOLAK SEMUA on* event handlers (onclick, onerror, onload, etc.)
      if (attrName.startsWith('on')) {
        continue;
      }

      // Atribut berbahaya lainnya
      if (['srcdoc', 'formaction', 'action', 'data-action', 'style'].includes(attrName)) {
        continue;
      }

      // Validasi tag <a>
      if (tagName === 'a') {
        if (attrName === 'href') {
          if (isSafeUrl(attrVal)) {
            cleanAttrs.push(`href="${escapeHtml(attrVal)}"`);
          }
          continue;
        }
        if (attrName === 'target' && ['_blank', '_self'].includes(attrVal)) {
          cleanAttrs.push(`target="${attrVal}"`);
          cleanAttrs.push('rel="noopener noreferrer"');
          continue;
        }
        if (attrName === 'class' || attrName === 'title') {
          cleanAttrs.push(`${attrName}="${escapeHtml(attrVal)}"`);
          continue;
        }
      }

      // Validasi tag <img>
      if (tagName === 'img') {
        if (attrName === 'src') {
          if (isSafeUrl(attrVal, true)) {
            cleanAttrs.push(`src="${escapeHtml(attrVal)}"`);
          }
          continue;
        }
        if (['alt', 'title', 'class', 'width', 'height', 'loading'].includes(attrName)) {
          cleanAttrs.push(`${attrName}="${escapeHtml(attrVal)}"`);
          continue;
        }
      }

      // Atribut umum yang diizinkan untuk tag lain
      if (['class', 'id', 'title'].includes(attrName)) {
        cleanAttrs.push(`${attrName}="${escapeHtml(attrVal)}"`);
      }
    }

    const attrsString = cleanAttrs.length > 0 ? ' ' + cleanAttrs.join(' ') : '';
    const isSelfClosing = ['img', 'br', 'hr'].includes(tagName);
    return isSelfClosing ? `<${tagName}${attrsString} />` : `<${tagName}${attrsString}>`;
  });

  return clean;
}
