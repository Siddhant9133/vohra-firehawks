import { mkdirSync, renameSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/** `npm run dev` answers /api with the same code as the real server. */
const bookingApi: Plugin = {
  name: 'booking-api',
  apply: 'serve',
  async configureServer(server) {
    const { createApi } = await import('./server/api.ts')
    const { connect } = await import('./server/db.ts')
    const { openStore } = await import('./server/store.ts')
    const { ownerPassword } = await import('./server/config.ts')
    const api = createApi({ store: await openStore(await connect()), password: ownerPassword() })
    server.middlewares.use((req, res, next) => {
      if (/^\/(admin|owner)\/?$/.test(req.url ?? '')) req.url = '/owner.html'
      return req.url?.startsWith('/api/') ? void api(req, res) : next()
    })
  },
}

/** VITE_SHOWCASE=1 makes the copy for GitHub Pages: no online booking, and an owner page at /admin that keeps its bookings in the browser. */
const pages = process.env.VITE_SHOWCASE === '1'

const home = 'https://siddhant9133.github.io/vohra-firehawks/'
/** WhatsApp only shows a picture with a full address, and this copy cannot promise online booking. */
const shareCard: Plugin = {
  name: 'share-card',
  transformIndexHtml: (html, { path }) => path !== '/index.html' ? html : html
    .replace(/(og:image" content=")[^"]*/, `$1${home}og.jpg`)
    .replace('</title>', `</title>\n    <meta property="og:url" content="${home}" />`)
    .replace(' and PS Lounge, Book Online', ' and PS Lounge')
    .replace('See the free hours live, book your slot online and pay at the turf.', 'See the turf, the prices and what your game costs each.')
    .replace('Floodlit box cricket with live online booking, and', 'Floodlit box cricket, and'),
}

/** GitHub Pages opens a folder by its index.html, which makes the address end in /admin. */
const adminFolder: Plugin = {
  name: 'admin-folder',
  closeBundle() {
    mkdirSync('dist-pages/admin', { recursive: true })
    renameSync('dist-pages/owner.html', 'dist-pages/admin/index.html')
  },
}

export default defineConfig({
  base: pages ? '/vohra-firehawks/' : '/',
  plugins: [react(), bookingApi, ...(pages ? [shareCard, adminFolder] : [])],
  // The older target keeps media queries in the form that iPhones before iOS 16.4 understand
  build: { outDir: pages ? 'dist-pages' : 'dist', cssTarget: ['chrome100', 'safari15'], rollupOptions: { input: ['index.html', 'owner.html'] } },
})
