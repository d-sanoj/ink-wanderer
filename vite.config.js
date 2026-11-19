import { defineConfig } from 'vite';
import { resolve } from 'path';
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 6000, rollupOptions: { input: { main: resolve(__dirname, 'index.html'), gallery: resolve(__dirname, 'gallery.html') } } },
});
