import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

// Dev server: proxy API and WebSocket to a running Command Center (CC_DEV_TARGET).
const target = process.env.CC_DEV_TARGET ?? 'http://localhost:8765';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    port: 5173,
    proxy: {
      '/api/ws': { target, ws: true, changeOrigin: false },
      '/api': { target, changeOrigin: false },
    },
  },
  build: {
    target: 'es2022',
    // Browser targets for the CSS minifier (Lightning CSS). Without them it treats
    // backdrop-filter and -webkit-backdrop-filter as duplicates and keeps only the last one,
    // which dropped the blur in Chromium. Same baseline as Tailwind 4.
    cssTarget: ['chrome111', 'edge111', 'firefox128', 'safari16.4'],
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks: (id: string) => {
          if (id.includes('node_modules/echarts') || id.includes('node_modules/zrender')) return 'echarts';
          if (id.includes('node_modules/react-grid-layout') || id.includes('node_modules/react-draggable') || id.includes('node_modules/react-resizable')) return 'grid';
          if (id.includes('node_modules/react') || id.includes('node_modules/scheduler') || id.includes('node_modules/react-router')) return 'react';
          return undefined;
        },
      },
    },
  },
});
