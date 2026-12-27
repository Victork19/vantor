import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// outcomes/index.html is a second entry so Vite injects VITE_API_BASE_URL
// (the existing desk Worker on workers.dev, same host the desk uses) into
// the marketplace page at build time. public/outcomes.html stays as a
// same-origin fallback copy for when the Worker serves the page itself.
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        outcomes: 'outcomes/index.html',
      },
    },
  },
})
