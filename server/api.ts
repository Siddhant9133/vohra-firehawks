import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Refusal, readBooking, readOwnBooking, readSlot, text, type Body } from '../shared/booking.ts'
import { isDate, minuteAt, mobile, momentOf, takenHours, todayAt, venue } from '../shared/venue.ts'
import type { Booking, Store } from './store.ts'

type Options = { store: Store; password: string; now?: () => number; trustProxy?: boolean; /** The header in which the host puts the visitor's address */ ipHeader?: string }

const SESSION_MS = 12 * 3600_000
const COOKIE = 'vf_owner'
const digest = (text: string) => createHash('sha256').update(text).digest()

export function createApi({ store, password, now = Date.now, trustProxy = false, ipHeader }: Options) {
  // Read from the database once, then kept here
  const sessions = new Map<string, number>()
  // A new password makes every older sign-in worthless
  const fingerprint = (id: string) => createHash('sha256').update(`${id}\n${password}`).digest('hex')
  const hits = new Map<string, { count: number; until: number }>()

  /** Refuses once `max` calls of a kind came from one address within ten minutes. */
  function limit(req: IncomingMessage, kind: string, max: number) {
    const time = now()
    if (hits.size > 5000) for (const [key, hit] of hits) if (hit.until < time) hits.delete(key)
    // The last entry is the one our own proxy added. Earlier ones can be made up by the visitor
    const given = trustProxy && ipHeader ? String(req.headers[ipHeader] ?? '') : ''
    const forwarded = given || (trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1)?.trim() : '')
    const key = `${kind}:${forwarded || req.socket.remoteAddress}`
    const hit = hits.get(key)
    if (!hit || hit.until < time) hits.set(key, { count: 1, until: time + 600_000 })
    else if (++hit.count > max) throw new Refusal(429, 'Too many tries. Please wait ten minutes and try again.')
  }

  const sessionOf = (req: IncomingMessage) => new RegExp(`(?:^|; )${COOKIE}=([\\w-]+)`).exec(req.headers.cookie ?? '')?.[1] ?? ''
  async function requireOwner(req: IncomingMessage) {
    const id = sessionOf(req) && fingerprint(sessionOf(req))
    if (id && !sessions.has(id)) {
      const until = await store.sessionUntil(id)
      if (until) sessions.set(id, until)
    }
    if ((sessions.get(id) ?? 0) < now()) throw new Refusal(401, 'Please sign in.')
  }

  // The owner page asks every ten seconds. Until something changes, the answer is kept here, so an online database is not read for nothing
  let version = 0
  let kept: { key: string; until: number; answer: Awaited<ReturnType<Store['overview']>> } | null = null
  async function overview() {
    const [today, minute] = [todayAt(now()), minuteAt(now())]
    const key = `${today} ${minute} ${version}`
    if (kept?.key !== key || kept.until < now()) kept = { key, until: now() + 300_000, answer: await store.overview(today, minute, venue.daysAhead) }
    return { today, minute, ...kept.answer }
  }
  /** Runs a change to the bookings, and lets the owner page see it. */
  async function changing<T>(work: Promise<T>) {
    try {
      return await work
    } finally {
      version++
    }
  }

  // One customer booking after the other, so that nobody slips past the limit per number by sending many at once
  let line: Promise<unknown> = Promise.resolve()
  function inLine<T>(work: () => Promise<T>) {
    const turn = line.then(work)
    line = turn.catch(() => {})
    return turn
  }

  async function findOwn(body: Body) {
    const booking = await store.find(text(body.ref, 12).toUpperCase())
    const phone = mobile(text(body.phone, 20))
    // One answer for both mistakes, so nobody can find out which references exist
    if (!booking || booking.phone !== phone) throw new Refusal(404, 'No booking matches that reference and mobile number.')
    return booking
  }
  const canCancel = (booking: Booking) =>
    booking.status === 'confirmed' && momentOf(booking.date, booking.begins) - now() >= venue.cancelHours * 3600_000
  const forPlayer = (booking: Booking) => ({ ...booking, canCancel: canCancel(booking) })

  const routes: Record<string, (req: IncomingMessage, res: ServerResponse, body: Body, url: URL) => unknown> = {
    'GET /api/availability': async () => {
      const busy = await store.busy(todayAt(now()), venue.daysAhead)
      // `taken` is for pages from before the nets had their own times
      return { now: now(), busy, taken: Object.fromEntries(Object.entries(busy).map(([date, nets]) => [date, takenHours(nets)])) }
    },
    'POST /api/bookings': async (req, res, body) => {
      limit(req, 'book', 12)
      const wanted = readBooking(body, now())
      const booking = await inLine(async () => {
        if (await store.upcomingFor(wanted.phone, todayAt(now())) >= venue.maxPerPhone)
          throw new Refusal(409, `This number already has ${venue.maxPerPhone} upcoming bookings.`, 'phone')
        return changing(store.book(wanted))
      })
      if (!booking) throw new Refusal(409, 'Someone just booked that time. The list is updated, so please pick again.')
      res.statusCode = 201
      return forPlayer(booking)
    },
    'POST /api/bookings/find': async (req, _res, body) => {
      limit(req, 'find', 20)
      return forPlayer(await findOwn(body))
    },
    'POST /api/bookings/cancel': async (req, _res, body) => {
      limit(req, 'find', 20)
      const booking = await findOwn(body)
      if (!canCancel(booking)) throw new Refusal(409, `Online cancelling closes ${venue.cancelHours} hours before the start.`)
      return forPlayer((await changing(store.cancel(booking.ref)))!)
    },

    'POST /api/owner/login': async (req, res, body) => {
      limit(req, 'login', 8)
      if (!timingSafeEqual(digest(text(body.password, 200)), digest(password))) throw new Refusal(401, 'That password is not right.')
      for (const [id, until] of sessions) if (until < now()) sessions.delete(id)
      const id = randomBytes(24).toString('base64url')
      await store.addSession(fingerprint(id), now() + SESSION_MS, now())
      sessions.set(fingerprint(id), now() + SESSION_MS)
      const secure = trustProxy ? '; Secure' : ''
      res.setHeader('Set-Cookie', `${COOKIE}=${id}; HttpOnly; SameSite=Strict; Path=/api/owner; Max-Age=${SESSION_MS / 1000}${secure}`)
      return { ok: true }
    },
    'POST /api/owner/logout': async (req) => {
      const id = fingerprint(sessionOf(req))
      sessions.delete(id)
      return { ok: await store.endSession(id) }
    },
    'GET /api/owner/day': async (req, _res, _body, url) => {
      await requireOwner(req)
      const date = url.searchParams.get('date') ?? todayAt(now())
      if (!isDate(date)) throw new Refusal(400, 'That is not a date.')
      return { date, ...(await store.day(date)) }
    },
    'GET /api/owner/overview': async (req) => {
      await requireOwner(req)
      return overview()
    },
    // Every day of a year that has a booking. The page adds up the months itself
    'GET /api/owner/revenue': async (req, _res, _body, url) => {
      await requireOwner(req)
      const year = url.searchParams.get('year') ?? ''
      if (!/^20\d\d$/.test(year)) throw new Refusal(400, 'That is not a year.')
      const { first, last, days } = await store.revenue(`${year}-01-01`, `${year}-12-31`)
      const current = todayAt(now()).slice(0, 4)
      const seen = [current, first ?? current, last ?? current].sort()
      return { year, first: seen[0], last: seen[2], days }
    },
    'POST /api/owner/bookings': async (req, res, body) => {
      await requireOwner(req)
      const wanted = readOwnBooking(body, now())
      const booking = await changing(store.book({ ...wanted, source: 'owner' }))
      if (!booking) throw new Refusal(409, 'That time was just booked or is closed. Pick again.', 'time')
      res.statusCode = 201
      return booking
    },
    // A POST, so that names and phone numbers never end up in an address or a log
    'POST /api/owner/search': async (req, _res, body) => {
      await requireOwner(req)
      const words = text(body.words, 60)
      return { found: words.length < 2 ? [] : await store.search(words, 40) }
    },
    'POST /api/owner/block': async (req, _res, body) => {
      await requireOwner(req)
      if (!(await changing(store.block(readSlot(body))))) throw new Refusal(409, 'Some of that time is already booked or closed.')
      return { ok: true }
    },
    'POST /api/owner/unblock': async (req, _res, body) => {
      await requireOwner(req)
      return { ok: await changing(store.unblock(readSlot(body))) }
    },
    'POST /api/owner/paid': async (req, _res, body) => {
      await requireOwner(req)
      return { ok: await changing(store.setPaid(text(body.ref, 12), body.paid === true)) }
    },
    'POST /api/owner/cancel': async (req, _res, body) => {
      await requireOwner(req)
      if (!(await store.find(text(body.ref, 12)))) throw new Refusal(404, 'That booking is not there.')
      return changing(store.cancel(text(body.ref, 12)))
    },
  }

  return async function handle(req: IncomingMessage, res: ServerResponse) {
    const send = (status: number, data: unknown) => {
      res.statusCode = status
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      res.end(JSON.stringify(data))
    }
    try {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const route = routes[`${req.method} ${url.pathname}`]
      if (!route) throw new Refusal(404, 'Not found.')
      const data = await route(req, res, req.method === 'POST' ? await readJson(req) : {}, url)
      send(res.statusCode, data)
    } catch (error) {
      if (error instanceof Refusal) return send(error.status, { error: error.message, field: error.field })
      console.error(error)
      send(500, { error: 'Something went wrong on our side. Please try again.' })
    }
  }
}

async function readJson(req: IncomingMessage): Promise<Body> {
  // A form on another website cannot send this type, so it cannot act for a signed-in owner
  if (!req.headers['content-type']?.startsWith('application/json')) throw new Refusal(415, 'Send JSON.')
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 10_000) throw new Refusal(413, 'That is too long.')
    chunks.push(chunk)
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (body && typeof body === 'object' && !Array.isArray(body)) return body
  } catch {}
  throw new Refusal(400, 'That could not be read.')
}
