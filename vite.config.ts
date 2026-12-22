import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { viteStaticCopy } from 'vite-plugin-static-copy';

// Served from https://<user>.github.io/nebula-pdf-reader/ in production (see `npm run deploy`).
const PROD_BASE = '/nebula-pdf-reader/';

export default defineConfig(({ command, isPreview }) => {
  // `ELECTRON=1` builds the desktop bundle: served from the custom app:// protocol
  // at the root, with no service worker (the app is already local).
  const desktop = !!process.env.ELECTRON;
  // `vite preview` runs with command 'serve', so check isPreview to match the built paths.
  const base = (command === 'build' || isPreview) && !desktop ? PROD_BASE : '/';
  return {
  base,
  plugins: [
    react(),
    // OCR engine files. They are served at fixed paths (/ocr/...) so tesseract.js
    // can load them; only fetched when OCR is actually used.
    viteStaticCopy({
      targets: [
        { src: 'node_modules/tesseract.js/dist/worker.min.js', dest: 'ocr', rename: { stripBase: true } },
        { src: 'node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js', dest: 'ocr', rename: { stripBase: true } },
        { src: 'node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', dest: 'ocr', rename: { stripBase: true } },
        { src: 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', dest: 'ocr/lang', rename: { stripBase: true } },
      ],
    }),
    VitePWA({
      disable: desktop,
      // 'prompt' so an update never reloads the page out from under unsaved edits.
      registerType: 'prompt',
      includeAssets: ['favicon.ico', 'apple-touch-icon-180x180.png', 'nebula-pdf.png'],
      manifest: {
        name: 'Nebula PDF',
        short_name: 'Nebula PDF',
        description: 'Read, annotate, reorganize, sign and redact PDFs — privately, in your browser.',
        theme_color: '#0e0c1f',
        background_color: '#0e0c1f',
        display: 'standalone',
        start_url: base,
        scope: base,
        categories: ['productivity', 'utilities'],
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        // Lets the installed app appear in "Open with" for PDFs (Chromium).
        file_handlers: [
          { action: base, accept: { 'application/pdf': ['.pdf'] } },
        ],
        launch_handler: { client_mode: 'focus-existing' },
      } as never,
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,mjs,woff}'],
        // The OCR engine and language data are ~10 MB: cache them the first time OCR runs, not at install.
        globIgnores: ['ocr/**'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.includes('/ocr/'),
            handler: 'CacheFirst',
            options: { cacheName: 'nebula-ocr', expiration: { maxEntries: 10 } },
          },
        ],
        // The pdf.js worker is ~1.3 MB.
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: 'index.html',
      },
      devOptions: { enabled: false },
    }),
  ],
  build: { target: 'esnext', outDir: desktop ? 'dist-app' : 'dist' },
};
});
