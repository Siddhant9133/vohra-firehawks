import { mkdirSync, renameSync } from 'node:fs'
import { cloud } from './src/content/cloud.ts'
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

/** VITE_SHOWCASE=1 makes the copy for GitHub Pages: booking through Supabase (src/content/cloud.ts), and the owner page at /admin. */
const pages = process.env.VITE_SHOWCASE === '1'

const home = 'https://siddhant9133.github.io/vohra-firehawks/'
/** WhatsApp only shows a picture with a full address, and without a database this copy cannot promise online booking. */
const shareCard = (booking: boolean): Plugin => ({
  name: 'share-card',
  transformIndexHtml(html, { path }) {
    if (path !== '/index.html') return html
    const card = html
      .replace(/(og:image" content=")[^"]*/, `$1${home}og.jpg`)
      .replace('</title>', `</title>\n    <meta property="og:url" content="${home}" />`)
    if (booking) return card
    return card
      .replace(' and PS Lounge, Book Online', ' and PS Lounge')
      .replace('See the free times live, book your overs online and pay at the turf.', 'See the nets, the prices and what your overs cost each.')
      .replace('Floodlit cricket nets with live online booking, and', 'Floodlit cricket nets, and')
  },
})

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
  plugins: [react(), bookingApi, ...(pages ? [shareCard(Boolean(cloud.url || process.env.VITE_CLOUD_URL)), adminFolder] : [])],
  // The older target keeps media queries in the form that iPhones before iOS 16.4 understand
  build: { outDir: pages ? 'dist-pages' : 'dist', cssTarget: ['chrome100', 'safari15'], rollupOptions: { input: ['index.html', 'owner.html'] } },
})
