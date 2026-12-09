import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// In development the API runs beside Vite (npm run dev) on 8787; deployed, Amplify routes /api to the server.
// `aws amplifygen3 local run` passes PORT for the web dev server.
export default defineConfig({
  plugins: [react()],
  server: {
    port: Number(process.env.PORT) || 5173,
    strictPort: !!process.env.PORT,
    proxy: { '/api': 'http://localhost:8787' },
  },
})
