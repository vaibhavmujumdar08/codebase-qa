import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // three.js is large; it loads only on desktop, after the page, as its own file.
  build: { chunkSizeWarningLimit: 1100 },
  server: {
    port: 5180,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:8000' },
  },
})
