import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// Served from GitHub Pages at /sln-erp/ — index.html is the ERP, shop.html is the customer website.
export default defineConfig({
  base: process.env.VITE_BASE ?? '/sln-erp/',
  plugins: [react()],
  build: { rollupOptions: { input: { main: resolve(__dirname, 'index.html'), shop: resolve(__dirname, 'shop.html'), preview: resolve(__dirname, 'shop-preview.html') } } },
});
