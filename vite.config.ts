import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // In development, send API calls to a locally running `node server/index.ts`.
  server: { proxy: { '/api': `http://localhost:${process.env.API_PORT ?? 8080}` } },
})
