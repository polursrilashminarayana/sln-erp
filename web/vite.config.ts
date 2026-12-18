import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Served from GitHub Pages at /sln-erp/
export default defineConfig({
  base: process.env.VITE_BASE ?? '/sln-erp/',
  plugins: [react()],
});
