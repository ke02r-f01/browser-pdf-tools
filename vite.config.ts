import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { viteStaticCopy } from 'vite-plugin-static-copy'

export default defineConfig({
  base: './',
  // Discover worker-only dependencies before the first file selection in dev.
  optimizeDeps: { include: ['exifr', 'fflate', 'pdf-lib'] },
  plugins: [
    react(),
    viteStaticCopy({
      targets: ['cmaps', 'standard_fonts', 'wasm', 'iccs', 'LICENSE'].map((asset) => ({
        src: `node_modules/pdfjs-dist/${asset}`,
        dest: 'pdfjs',
      })),
    }),
  ],
})
