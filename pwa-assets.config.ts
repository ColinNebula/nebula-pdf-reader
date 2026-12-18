import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config';

export default defineConfig({
  preset: {
    ...minimal2023Preset,
    maskable: { sizes: [512], padding: 0.15, resizeOptions: { background: '#0e0c1f' } },
    apple: { sizes: [180], padding: 0.1, resizeOptions: { background: '#0e0c1f' } },
  },
  images: ['public/nebula-pdf.png'],
});
