import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { PWA_RUNTIME_CACHING_RULES } from './src/lib/pwaCacheRules';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: [
        'robots.txt',
        'offline.html',
        'icons/icon-192x192.png',
        'icons/icon-512x512.png',
      ],
      manifest: {
        name: 'Giftology | Curated Gifting',
        short_name: 'Giftology',
        description: 'Artisanal gifts and interactive unwrap experiences.',
        start_url: '/?source=pwa',
        display: 'standalone',
        background_color: '#FAF8F5',
        theme_color: '#B45B3E',
        icons: [
          {
            src: '/icons/icon-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: '/icons/icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        globIgnores: [
          '**/ort*.wasm',
          '**/ort*.mjs',
          '**/*Admin*.js',
          '**/admin*Service*.js',
          '**/localStudioEngine*.js',
          '**/videoAnimator*.js',
        ],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [
          /^\/api\//,
          /^\/functions\//,
          /^\/auth\//,
          /^\/rest\//,
          /^\/admin(?:\/|$)/,
          /^\/sitemap\.xml$/,
        ],
        runtimeCaching: PWA_RUNTIME_CACHING_RULES.map((rule) => ({
          urlPattern: new RegExp(rule.urlPatternSource, rule.urlPatternFlags ?? ''),
          handler: rule.handler,
          ...(rule.cacheName
            ? {
                options: {
                  cacheName: rule.cacheName,
                  ...(rule.expiration ? { expiration: rule.expiration } : {}),
                },
              }
            : {}),
        })),
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) {
            return undefined;
          }
          if (
            id.includes('/react/') ||
            id.includes('\\react\\') ||
            id.includes('/react-dom/') ||
            id.includes('\\react-dom\\') ||
            id.includes('/react-router-dom/') ||
            id.includes('\\react-router-dom\\') ||
            id.includes('/scheduler/') ||
            id.includes('\\scheduler\\')
          ) {
            return 'react-vendor';
          }
          if (id.includes('@tanstack/react-query')) {
            return 'query-vendor';
          }
          if (id.includes('@supabase/')) {
            return 'supabase-vendor';
          }
          if (id.includes('lucide-react')) {
            return 'ui-vendor';
          }
          if (id.includes('/zod/') || id.includes('\\zod\\')) {
            return 'zod-vendor';
          }
          return undefined;
        },
      },
    },
  },
  server: {
    port: 3000,
    host: true,
  },
});
