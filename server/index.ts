import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import { createApi } from './api.ts'
import { ownerPassword } from './config.ts'
import { connect } from './db.ts'
import { openStore } from './store.ts'

const root = resolve('dist')
if (!existsSync(root)) {
  console.error('There is no built site yet. Run "npm run build" first.')
  process.exit(1)
}

const api = createApi({ store: await openStore(await connect()), password: ownerPassword(), trustProxy: process.env.TRUST_PROXY === '1', ipHeader: process.env.IP_HEADER })
const port = Number(process.env.PORT) || 4173

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2',
  '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.txt': 'text/plain; charset=utf-8',
}

createServer((req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
  if (req.url?.startsWith('/api/')) return void api(req, res)
  if (req.method !== 'GET' && req.method !== 'HEAD') return void res.writeHead(405).end()

  let path = '/'
  try {
    path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname)
  } catch {
    return void res.writeHead(400).end()
  }
  if (path === '/') path = '/index.html'
  if (path === '/owner' || path === '/admin' || path === '/admin/') path = '/owner.html'
  const file = resolve(root, `.${path}`)
  const found = file.startsWith(root + sep) && existsSync(file) && statSync(file).isFile()
  if (!found) return void res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Page not found')
  res.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream')
  // Built files carry a hash in their name, so they never change
  res.setHeader('Cache-Control', path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache')
  // iPhones only play a film when they can ask for it piece by piece
  const { size } = statSync(file)
  res.setHeader('Accept-Ranges', 'bytes')
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '')
  const start = range ? Number(range[1]) : 0
  const end = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1
  if (range) {
    if (start > end) return void res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end()
    res.statusCode = 206
    res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`)
  }
  res.setHeader('Content-Length', size && end - start + 1)
  if (req.method === 'HEAD' || !size) return void res.end()
  createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res)
}).listen(port, () => {
  console.log(`\n  Vohra Firehawks   http://localhost:${port}\n  Owner page        http://localhost:${port}/owner\n`)
})
