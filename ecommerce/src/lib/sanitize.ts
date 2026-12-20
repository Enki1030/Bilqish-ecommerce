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
