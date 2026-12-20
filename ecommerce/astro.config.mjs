// @ts-check

import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import node from '@astrojs/node';
import { defineConfig, fontProviders } from 'astro/config';

import tailwindcss from '@tailwindcss/vite';

const stagingRuntime = process.env.BALLQISH_STAGING_RUNTIME === '1'
  && (process.argv.includes('--mode=staging') || process.argv[process.argv.indexOf('--mode') + 1] === 'staging');
const workersRuntime = !stagingRuntime && process.env.BALLQISH_STOREFRONT_RUNTIME === 'cloudflare';
const storefrontRuntime = !stagingRuntime && process.env.BALLQISH_STOREFRONT_RUNTIME === 'node';
const demoCheckout = process.env.BALLQISH_DEMO_CHECKOUT === '1';
// Resolve catalog routes on each request in dev so newly added products open immediately.
const localDev = process.argv[2] === 'dev';
const dynamic = localDev || stagingRuntime || storefrontRuntime || workersRuntime;
const adapter = workersRuntime ? (await import('@astrojs/cloudflare')).default() : dynamic ? node({mode:'standalone'}) : undefined;

// https://astro.build/config
export default defineConfig({
  site: process.env.PUBLIC_STOREFRONT_ORIGIN || 'https://ballqish-ecommerce.pages.dev',
  output: dynamic ? 'server' : 'static',
  ...(adapter && { adapter }),
  integrations: [mdx(), ...(dynamic ? [] : [sitemap()]), {
    name: 'ballqish-local-shipping',
    hooks: {
      'astro:config:setup': ({ command, injectRoute }) => {
        if (stagingRuntime || demoCheckout || (command === 'dev' && (process.env.BALLQISH_LOCAL_SHIPPING === '1'
            || process.env.BALLQISH_STAGING_SHIPPING === '1'))) {
          injectRoute({ pattern: '/api/local-shipping/[action]', entrypoint: './src/lib/server/shipping-endpoint.ts' });
        }
      },
    },
  }],

  fonts: [
      {
          provider: fontProviders.local(),
          name: 'Atkinson',
          cssVariable: '--font-atkinson',
          fallbacks: ['sans-serif'],
          options: {
              variants: [
                  {
                      src: ['./src/assets/fonts/atkinson-regular.woff'],
                      weight: 400,
                      style: 'normal',
                      display: 'swap',
                  },
                  {
                      src: ['./src/assets/fonts/atkinson-bold.woff'],
                      weight: 700,
                      style: 'normal',
                      display: 'swap',
                  },
              ],
          },
      },
	],

  vite: {
    plugins: [tailwindcss()],
  },
});
