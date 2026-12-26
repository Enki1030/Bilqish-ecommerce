import { storefrontOrigin } from './sanitizeArticle';

export const siteOrigin = storefrontOrigin(import.meta.env.PUBLIC_STOREFRONT_ORIGIN || '') ?? 'https://ballqish.com';
