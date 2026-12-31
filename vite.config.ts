import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Relative base so the build works from any GitHub Pages path.
export default defineConfig({ base: './', plugins: [react()],
  // Loaded on demand, so listed here to stop the dev server reloading the page on first use.
  optimizeDeps: { include: ['@anthropic-ai/sdk', '@anthropic-ai/sdk/helpers/beta/zod', 'zod', 'mammoth', 'pdfjs-dist'] },
  build: { chunkSizeWarningLimit: 2000 } });
