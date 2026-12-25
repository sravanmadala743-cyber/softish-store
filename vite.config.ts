import { rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

function cloudflareSpaFallback() {
  return {
    name: 'softish-cloudflare-spa-fallback',
    apply: 'build' as const,
    async closeBundle() {
      // Cloudflare Pages only enables SPA fallback when the output has no
      // top-level 404.html. Keep that file in non-Cloudflare builds for GitHub Pages.
      if (process.env.CF_PAGES !== '1') return
      await rm(resolve(process.cwd(), 'dist', '404.html'), { force: true })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  // Cloudflare serves the app at the domain root; GitHub Pages uses a project subpath.
  base: process.env.CF_PAGES === '1' ? '/' : './',
  plugins: [react(), cloudflareSpaFallback()],
})
