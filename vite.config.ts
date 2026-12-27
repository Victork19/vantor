import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

// outcomes/index.html is a second entry so Vite injects VITE_API_BASE_URL
// (the existing desk Worker on workers.dev, same host the desk uses) into
// the marketplace page at build time. public/outcomes.html stays as a
// same-origin fallback copy for when the Worker serves the page itself.
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        outcomes: resolve(__dirname, 'outcomes/index.html'),
      },
    },
  },
})
