import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import path from 'node:path'
const repo = process.env.MIMI || path.resolve(import.meta.dirname, '..')
const req = createRequire(path.join(repo, 'package.json'))
const react = (await import(pathToFileURL(req.resolve('@vitejs/plugin-react')).href)).default
const penguins = await import(pathToFileURL(path.join(repo, 'src/assets/penguins.js')).href)
const swap = { 'supabase.js': 1, 'ai.js': 1, 'db.js': 1 }
export default {
  root: repo,
  base: './',
  define: { __APP_VERSION__: JSON.stringify(JSON.parse(readFileSync(path.join(repo, 'package.json'), 'utf8')).version + ' trial') },
  resolve: { alias: { '@app': path.join(repo, 'src') } },
  plugins: [
    { name: 'trial', enforce: 'pre', resolveId: (s, from) => (swap[path.basename(s)] && s.startsWith('.') && from?.startsWith(path.join(repo, 'src')) ? path.join(import.meta.dirname, path.basename(s)) : null) },
    react(),
    { name: 'splash', transformIndexHtml: (h) => h.replace('<!--penguin-workout-->', penguins.PENGUIN_WORKOUT) },
  ],
  build: { target: 'es2020', cssTarget: 'safari16', outDir: process.env.OUT || path.join(import.meta.dirname, 'dist'), emptyOutDir: true, assetsInlineLimit: 1e8, chunkSizeWarningLimit: 4000, rollupOptions: { output: { inlineDynamicImports: true } } },
}
