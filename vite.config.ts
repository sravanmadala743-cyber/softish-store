import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // Keep both the custom root domain and the legacy GitHub project URL working.
  base: './',
  plugins: [react()],
})
