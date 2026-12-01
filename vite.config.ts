import { copyFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { VitePWA } from 'vite-plugin-pwa';

const base = '/marathon-planner/';

export default defineConfig({
  base,
  plugins: [
    vue(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['favicon.svg', 'icons/icon-192.png', 'icons/icon-512.png'],
      manifest: {
        name: 'Marathon Planner',
        short_name: 'Marathon',
        description: 'A personal marathon training planner. Your training stays on this device.',
        lang: 'en-GB',
        start_url: base,
        scope: base,
        display: 'standalone',
        background_color: '#efeae2',
        theme_color: '#1c1915',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        navigateFallback: `${base}index.html`,
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
      },
    }),
    {
      name: 'github-pages-404',
      writeBundle(options) {
        const dir = options.dir ?? resolve(fileURLToPath(new URL('.', import.meta.url)), 'dist');
        const index = resolve(dir, 'index.html');
        if (existsSync(index)) copyFileSync(index, resolve(dir, '404.html'));
      },
    },
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
});
