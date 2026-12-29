export function storefrontGoogleTag(url) {
  const publicPage = /^\/(?:$|(?:grosir|blog|koleksi|product)(?:\/|$))/.test(url.pathname);
  return url.origin === 'https://ballqish.com' && publicPage && !url.search ? 'GTM-KB4S42FJ' : null;
}
