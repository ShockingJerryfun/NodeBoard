import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

const frontend = fileURLToPath(new URL('./frontend', import.meta.url))
const port = Number(process.env.NODEBOARD_PORT ?? 18520)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid NODEBOARD_PORT')
const upstream = 'http://127.0.0.1:' + port
export default defineConfig(({ command }) => ({
  plugins: [
    vue(),
    {
      name: 'board-shell',
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (!['/', '/topology', '/calendar', '/mine'].includes(req.url?.split('?')[0])) return next()
          try {
            const response = await fetch(upstream + '/')
            if (!response.ok) throw new Error('请检查后端并先运行 npm run build')
            const html = await response.text()
            const dev = html
              .replace(/<link rel="stylesheet"[^>]*>/g, '')
              .replace(
                /<script type="module" src="[^"]+">/,
                '<script type="module" src="/frontend/main.ts">',
              )
            res.setHeader('Content-Type', 'text/html; charset=utf-8')
            res.end(await server.transformIndexHtml(req.url, dev))
          } catch (error) {
            next(error)
          }
        })
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    proxy: { '/api': upstream },
    fs: { strict: true, allow: [frontend, 'static', 'node_modules'] },
  },
  resolve: { alias: { '@': frontend } },
  publicDir: false,
  base: command === 'build' ? '/static/dist/' : '/',
  build: {
    manifest: true,
    outDir: 'static/dist',
    emptyOutDir: true,
    target: 'es2020',
    cssCodeSplit: false,
    rollupOptions: {
      input: 'frontend/main.ts',
      output: {
        manualChunks(id) {
          if (id.endsWith('/three/build/three.core.js')) return 'three-core'
        },
      },
    },
  },
}))
