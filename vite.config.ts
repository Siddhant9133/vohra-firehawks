import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/** `npm run dev` answers /api with the same code as the real server. */
const bookingApi: Plugin = {
  name: 'booking-api',
  apply: 'serve',
  async configureServer(server) {
    const { createApi } = await import('./server/api.ts')
    const { openStore } = await import('./server/store.ts')
    const { ownerPassword } = await import('./server/config.ts')
    const api = createApi({ store: openStore(process.env.DATABASE || 'data/bookings.db'), password: ownerPassword() })
    server.middlewares.use((req, res, next) => (req.url?.startsWith('/api/') ? void api(req, res) : next()))
  },
}

/** VITE_SHOWCASE=1 makes the copy for GitHub Pages: no booking, no owner page, in a folder of its own. */
const pages = process.env.VITE_SHOWCASE === '1'

export default defineConfig({
  base: pages ? '/vohra-firehawks/' : '/',
  plugins: [react(), bookingApi],
  // The older target keeps media queries in the form that iPhones before iOS 16.4 understand
  build: { outDir: pages ? 'dist-pages' : 'dist', cssTarget: ['chrome100', 'safari15'], rollupOptions: { input: pages ? ['index.html'] : ['index.html', 'owner.html'] } },
})
