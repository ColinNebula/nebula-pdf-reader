import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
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
        start_url: '/',
        scope: '/',
        categories: ['productivity', 'utilities'],
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        // Lets the installed app appear in "Open with" for PDFs (Chromium).
        file_handlers: [
          { action: '/', accept: { 'application/pdf': ['.pdf'] } },
        ],
        launch_handler: { client_mode: 'focus-existing' },
      } as never,
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,mjs}'],
        // The pdf.js worker is ~1.3 MB.
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: 'index.html',
      },
      devOptions: { enabled: false },
    }),
  ],
  build: { target: 'esnext' },
});
