import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { addDays, allHours, bookableDates, clock, formats, hourAt, isDate, mobile, startOf, todayAt, totalOf, venue } from '../shared/venue.ts'
import type { Booking, Store } from './store.ts'

class Refusal extends Error {
  status: number
  field?: string
  constructor(status: number, message: string, field?: string) {
    super(message)
    this.status = status
    this.field = field
  }
}

type Options = { store: Store; password: string; now?: () => number; trustProxy?: boolean }
type Body = Record<string, unknown>

const SESSION_MS = 12 * 3600_000
const COOKIE = 'vf_owner'
const digest = (text: string) => createHash('sha256').update(text).digest()

export function createApi({ store, password, now = Date.now, trustProxy = false }: Options) {
  const sessions = new Map<string, number>()
  const hits = new Map<string, { count: number; until: number }>()

  /** Refuses once `max` calls of a kind came from one address within ten minutes. */
  function limit(req: IncomingMessage, kind: string, max: number) {
    const time = now()
    if (hits.size > 5000) for (const [key, hit] of hits) if (hit.until < time) hits.delete(key)
    // The last entry is the one our own proxy added. Earlier ones can be made up by the visitor
    const forwarded = trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1)?.trim() : ''
    const key = `${kind}:${forwarded || req.socket.remoteAddress}`
    const hit = hits.get(key)
    if (!hit || hit.until < time) hits.set(key, { count: 1, until: time + 600_000 })
    else if (++hit.count > max) throw new Refusal(429, 'Too many tries. Please wait ten minutes and try again.')
  }

  const sessionOf = (req: IncomingMessage) => new RegExp(`(?:^|; )${COOKIE}=([\\w-]+)`).exec(req.headers.cookie ?? '')?.[1] ?? ''
  function requireOwner(req: IncomingMessage) {
    if ((sessions.get(sessionOf(req)) ?? 0) < now()) throw new Refusal(401, 'Please sign in.')
  }

  /** The owner may also book hours that have started, longer games, and people who leave no number. */
  function readBooking(body: Body, byOwner = false) {
    const { date, hours, format } = body
    if (!isDate(date)) throw new Refusal(400, 'Pick a day from the list.', byOwner ? 'date' : undefined)
    const today = todayAt(now())
    if (byOwner ? date < addDays(today, -366) || date > addDays(today, 366) : !bookableDates(now()).includes(date))
      throw new Refusal(400, byOwner ? 'Pick a day within a year of today.' : 'Pick a day from the list.', byOwner ? 'date' : undefined)
    const most = byOwner ? allHours.length : venue.maxHours
    if (!Array.isArray(hours) || !hours.length || hours.length > most) throw new Refusal(400, `Pick between 1 and ${most} hours.`, byOwner ? 'hours' : undefined)
    if (!hours.every((hour, i) => allHours.includes(hour) && (i === 0 || hour === hours[i - 1] + 1)))
      throw new Refusal(400, 'Pick hours that follow each other.')
    if (!byOwner && startOf(date, hours[0]) <= now()) throw new Refusal(409, `${clock(hours[0])} has already started. Pick a later hour.`)
    const name = text(body.name, 60)
    if (name.length < 2) throw new Refusal(400, 'Enter your name.', 'name')
    const given = text(body.phone, 20)
    const phone = byOwner && !given ? '' : mobile(given)
    if (phone === null) throw new Refusal(400, 'Enter a 10-digit Indian mobile number.', 'phone')
    const players = Number(body.players)
    if (!Number.isInteger(players) || players < 1 || players > venue.maxPlayers) throw new Refusal(400, `Enter between 1 and ${venue.maxPlayers} players.`, 'players')
    if (!formats.includes(format as never)) throw new Refusal(400, 'Pick what you are playing.', 'format')
    return { date, start: hours[0] as number, hours: hours.length, name, phone, players, format: format as string, team: text(body.team, 60), amount: totalOf(date, hours) }
  }

  function findOwn(body: Body) {
    const booking = store.find(text(body.ref, 12).toUpperCase())
    const phone = mobile(text(body.phone, 20))
    // One answer for both mistakes, so nobody can find out which references exist
    if (!booking || booking.phone !== phone) throw new Refusal(404, 'No booking matches that reference and mobile number.')
    return booking
  }
  const canCancel = (booking: Booking) =>
    booking.status === 'confirmed' && startOf(booking.date, booking.start) - now() >= venue.cancelHours * 3600_000
  const forPlayer = (booking: Booking) => ({ ...booking, canCancel: canCancel(booking) })

  function ownerSlot(body: Body) {
    if (!isDate(body.date) || !allHours.includes(body.hour as number)) throw new Refusal(400, 'That is not one of the turf’s hours.')
    return [body.date, body.hour as number] as const
  }

  const routes: Record<string, (req: IncomingMessage, res: ServerResponse, body: Body, url: URL) => unknown> = {
    'GET /api/availability': () => ({ now: now(), taken: store.taken(todayAt(now()), venue.daysAhead) }),
    'POST /api/bookings': (req, res, body) => {
      limit(req, 'book', 12)
      const wanted = readBooking(body)
      if (store.upcomingFor(wanted.phone, todayAt(now())) >= venue.maxPerPhone)
        throw new Refusal(409, `This number already has ${venue.maxPerPhone} upcoming bookings.`, 'phone')
      const booking = store.book(wanted)
      if (!booking) throw new Refusal(409, 'Someone just booked one of those hours. The list is updated, so please pick again.')
      res.statusCode = 201
      return forPlayer(booking)
    },
    'POST /api/bookings/find': (req, _res, body) => {
      limit(req, 'find', 20)
      return forPlayer(findOwn(body))
    },
    'POST /api/bookings/cancel': (req, _res, body) => {
      limit(req, 'find', 20)
      const booking = findOwn(body)
      if (!canCancel(booking)) throw new Refusal(409, `Online cancelling closes ${venue.cancelHours} hours before the start.`)
      return forPlayer(store.cancel(booking.ref)!)
    },

    'POST /api/owner/login': (req, res, body) => {
      limit(req, 'login', 8)
      if (!timingSafeEqual(digest(text(body.password, 200)), digest(password))) throw new Refusal(401, 'That password is not right.')
      for (const [id, until] of sessions) if (until < now()) sessions.delete(id)
      const id = randomBytes(24).toString('base64url')
      sessions.set(id, now() + SESSION_MS)
      const secure = trustProxy ? '; Secure' : ''
      res.setHeader('Set-Cookie', `${COOKIE}=${id}; HttpOnly; SameSite=Strict; Path=/api/owner; Max-Age=${SESSION_MS / 1000}${secure}`)
      return { ok: true }
    },
    'POST /api/owner/logout': (req) => ({ ok: sessions.delete(sessionOf(req)) }),
    'GET /api/owner/day': (req, _res, _body, url) => {
      requireOwner(req)
      const date = url.searchParams.get('date') ?? todayAt(now())
      if (!isDate(date)) throw new Refusal(400, 'That is not a date.')
      return { date, ...store.day(date) }
    },
    'GET /api/owner/overview': (req) => {
      requireOwner(req)
      const today = todayAt(now())
      const [year, month] = [today.slice(0, 4), today.slice(0, 7)]
      return {
        today,
        hour: hourAt(now()),
        latest: store.latest(40),
        days: store.overview(today, venue.daysAhead),
        sums: { today: store.sum(today, today), month: store.sum(`${month}-01`, `${month}-31`), year: store.sum(`${year}-01-01`, `${year}-12-31`) },
        unpaid: store.unpaid(today, hourAt(now())),
      }
    },
    // Every day of a year that has a booking. The page adds up the months itself
    'GET /api/owner/revenue': (req, _res, _body, url) => {
      requireOwner(req)
      const year = url.searchParams.get('year') ?? ''
      if (!/^20\d\d$/.test(year)) throw new Refusal(400, 'That is not a year.')
      const { first, last } = store.years()
      const current = todayAt(now()).slice(0, 4)
      const seen = [current, first ?? current, last ?? current].sort()
      return { year, first: seen[0], last: seen[2], days: store.revenue(`${year}-01-01`, `${year}-12-31`) }
    },
    'POST /api/owner/bookings': (req, res, body) => {
      requireOwner(req)
      const wanted = readBooking(body, true)
      const amount = body.amount ?? wanted.amount
      if (!Number.isInteger(amount) || (amount as number) < 0 || (amount as number) > 500_000) throw new Refusal(400, 'Enter an amount in whole rupees, up to ₹5,00,000.', 'amount')
      const booking = store.book({ ...wanted, amount: amount as number, paid: body.paid === true ? 1 : 0, source: 'owner' })
      if (!booking) throw new Refusal(409, 'One of those hours was just booked or is closed. Pick again.', 'hours')
      res.statusCode = 201
      return booking
    },
    // A POST, so that names and phone numbers never end up in an address or a log
    'POST /api/owner/search': (req, _res, body) => {
      requireOwner(req)
      const words = text(body.words, 60)
      return { found: words.length < 2 ? [] : store.search(words, 40) }
    },
    'POST /api/owner/block': (req, _res, body) => {
      requireOwner(req)
      if (!store.block(...ownerSlot(body))) throw new Refusal(409, 'That hour is already booked or closed.')
      return { ok: true }
    },
    'POST /api/owner/unblock': (req, _res, body) => {
      requireOwner(req)
      return { ok: store.unblock(...ownerSlot(body)) }
    },
    'POST /api/owner/paid': (req, _res, body) => {
      requireOwner(req)
      return { ok: store.setPaid(text(body.ref, 12), body.paid === true) }
    },
    'POST /api/owner/cancel': (req, _res, body) => {
      requireOwner(req)
      if (!store.find(text(body.ref, 12))) throw new Refusal(404, 'That booking is not there.')
      return store.cancel(text(body.ref, 12))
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
      const data = route(req, res, req.method === 'POST' ? await readJson(req) : {}, url)
      send(res.statusCode, data)
    } catch (error) {
      if (error instanceof Refusal) return send(error.status, { error: error.message, field: error.field })
      console.error(error)
      send(500, { error: 'Something went wrong on our side. Please try again.' })
    }
  }
}

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')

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
