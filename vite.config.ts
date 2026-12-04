import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Tauri's dev window expects this exact port.
  server: { port: 5173, strictPort: true },
})
