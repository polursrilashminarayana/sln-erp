import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

/** erp-files.json: every file the ERP needs, so all its pages can be kept for offline use (see src/main.tsx). */
function erpFiles(): Plugin {
  return {
    name: 'erp-files',
    generateBundle(_o, bundle) {
      const seen = new Set<string>();
      const visit = (f: string) => {
        const c = bundle[f];
        if (seen.has(f) || !c) return;
        seen.add(f);
        if (c.type !== 'chunk') return;
        [...c.imports, ...c.dynamicImports].forEach(visit);
        (c as { viteMetadata?: { importedCss: Set<string> } }).viteMetadata?.importedCss.forEach((x) => seen.add(x));
      };
      Object.values(bundle).forEach((c) => { if (c.type === 'chunk' && c.isEntry && c.name === 'main') visit(c.fileName); });
      this.emitFile({ type: 'asset', fileName: 'erp-files.json', source: JSON.stringify([...seen]) });
    },
  };
}

// Served from GitHub Pages at /sln-erp/ — index.html is the ERP, shop.html is the customer website.
export default defineConfig({
  base: process.env.VITE_BASE ?? '/sln-erp/',
  plugins: [react(), erpFiles()],
  build: { rollupOptions: { input: { main: resolve(__dirname, 'index.html'), shop: resolve(__dirname, 'shop.html'), preview: resolve(__dirname, 'shop-preview.html') } } },
});
