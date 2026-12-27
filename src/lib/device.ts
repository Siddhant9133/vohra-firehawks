import { Refusal, readOwnBooking, readSlot, text, type Body, type Slot } from '../../shared/booking.ts'
import { PIECE, addDays, isDate, joined, minuteAt, netsOf, todayAt, venue, type Busy, type Kind, type Net } from '../../shared/venue.ts'
import type { Booking } from './api.ts'

/**
 * The owner page on GitHub Pages, where there is no server. It answers the same requests as server/api.ts,
 * but keeps the bookings in this browser, locked with the owner's password (AES-GCM, key from PBKDF2).
 */
type Piece = { date: string; net: Net; at: number }
type Kept = { bookings: Booking[]; closed: Piece[] }
type Box = { app: 'vohra-firehawks'; salt: string; iv: string; data: string }

const BOX = 'vf-panel'
const KEY = 'vf-panel-key'
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

const toText = (bytes: Uint8Array) => { let raw = ''; for (const byte of bytes) raw += String.fromCharCode(byte); return btoa(raw) }
const toBytes = (words: string) => Uint8Array.from(atob(words), (letter) => letter.charCodeAt(0))
const random = (size: number) => crypto.getRandomValues(new Uint8Array(size))
const readBox = (): Box | null => JSON.parse(localStorage.getItem(BOX) ?? 'null')

export const isNew = () => !localStorage.getItem(BOX)

async function keyFrom(password: string, salt: string) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  return toText(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: toBytes(salt), iterations: 600_000 }, material, 256)))
}
const cipher = (key: string) => crypto.subtle.importKey('raw', toBytes(key), 'AES-GCM', false, ['encrypt', 'decrypt'])

const piecesOf = ({ date, net, begins, mins }: { date: string; net: Kind; begins: number; mins: number }): Piece[] =>
  netsOf(net).flatMap((one) => Array.from({ length: mins / PIECE }, (_, i) => ({ date, net: one, at: begins + i * PIECE })))
/** In boxes from before the nets had their own times, everything is an hour of the whole turf. */
const upToDate = ({ bookings, closed }: { bookings: (Booking & { start: number; hours: number })[]; closed: (Piece | { date: string; hour: number })[] }): Kept => ({
  bookings: bookings.map((b) => (b.net ? b : { ...b, net: 'turf', overs: 0, begins: b.start * 60, mins: b.hours * 60 })),
  closed: closed.flatMap((one) => ('hour' in one ? piecesOf({ date: one.date, net: 'turf', begins: one.hour * 60, mins: 60 }) : one)),
})

async function open(key: string | null): Promise<Kept> {
  const box = readBox()
  if (!box || !key) throw new Refusal(401, 'Please sign in.')
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: toBytes(box.iv) }, await cipher(key), toBytes(box.data))
    return upToDate(JSON.parse(new TextDecoder().decode(plain)))
  } catch {
    throw new Refusal(401, 'That password is not right.')
  }
}
async function lock(key: string, salt: string, kept: Kept) {
  const iv = random(12)
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cipher(key), new TextEncoder().encode(JSON.stringify(kept)))
  const box: Box = { app: 'vohra-firehawks', salt, iv: toText(iv), data: toText(new Uint8Array(data)) }
  try {
    localStorage.setItem(BOX, JSON.stringify(box))
  } catch {
    throw new Refusal(507, 'This browser has no room left, so that was not saved.')
  }
}

/** The locked bookings as a file. It opens with the same password. */
export const backup = () => new Blob([localStorage.getItem(BOX) ?? ''], { type: 'application/json' })
/** Takes a backup into a browser that has no bookings yet. */
export async function restore(file: Blob) {
  if (!isNew()) throw new Refusal(409, 'This browser already has bookings.')
  let box: Partial<Box> | null = null
  try { box = JSON.parse(await file.text()) } catch {}
  if (box?.app !== 'vohra-firehawks' || ![box.salt, box.iv, box.data].every((part) => typeof part === 'string')) throw new Refusal(400, 'That is not a backup of this panel.')
  localStorage.setItem(BOX, JSON.stringify(box))
}

const newest = (a: Booking, b: Booking) => (a.created < b.created ? 1 : a.created > b.created ? -1 : 0)
const lastPlayed = (a: Booking, b: Booking) => (a.date === b.date ? b.begins - a.begins || newest(a, b) : a.date < b.date ? 1 : -1)
const sumOf = (bookings: Booking[]) => ({
  bookings: bookings.length,
  mins: bookings.reduce((sum, b) => sum + b.mins, 0),
  amount: bookings.reduce((sum, b) => sum + b.amount, 0),
  paid: bookings.reduce((sum, b) => sum + (b.paid ? b.amount : 0), 0),
})
const overlap = (a: Slot, b: Slot) => a.date === b.date && a.begins < b.begins + b.mins && b.begins < a.begins + a.mins && netsOf(a.net).some((net) => netsOf(b.net).includes(net))
const inside = (piece: Piece, slot: Slot) => piece.date === slot.date && netsOf(slot.net).includes(piece.net) && piece.at >= slot.begins && piece.at < slot.begins + slot.mins

function look(path: string, query: URLSearchParams, body: Body, { bookings, closed }: Kept, now: number) {
  const today = todayAt(now)
  const minute = minuteAt(now)
  const going = bookings.filter((b) => b.status === 'confirmed')
  const between = (from: string, to: string) => going.filter((b) => b.date >= from && b.date <= to)
  if (path === '/owner/day') {
    const date = query.get('date') ?? today
    if (!isDate(date)) throw new Refusal(400, 'That is not a date.')
    return {
      date,
      bookings: bookings.filter((b) => b.date === date).sort((a, b) => a.begins - b.begins || -newest(a, b)),
      closed: Object.fromEntries(venue.nets.ids.map((net) => [net, joined(closed.filter((piece) => piece.date === date && piece.net === net).map((piece) => piece.at).sort((a, b) => a - b))])) as Busy,
    }
  }
  if (path === '/owner/overview') {
    const owed = going.filter((b) => !b.paid && b.amount > 0 && (b.date < today || (b.date === today && b.begins <= minute))).sort(lastPlayed)
    return {
      today,
      minute,
      latest: [...bookings].reverse().sort(newest).slice(0, 40),
      days: Array.from({ length: venue.daysAhead }, (_, i) => addDays(today, i)).map((date) => {
        const { paid, ...sum } = sumOf(between(date, date))
        return { date, ...sum, due: sum.amount - paid, busy: between(date, date).reduce((sum, b) => sum + b.mins * netsOf(b.net).length, 0) + closed.filter((piece) => piece.date === date).length * PIECE }
      }),
      sums: { today: sumOf(between(today, today)), month: sumOf(between(`${today.slice(0, 7)}-01`, `${today.slice(0, 7)}-31`)), year: sumOf(between(`${today.slice(0, 4)}-01-01`, `${today.slice(0, 4)}-12-31`)) },
      unpaid: { count: owed.length, amount: sumOf(owed).amount, list: owed.slice(0, 200) },
    }
  }
  if (path === '/owner/revenue') {
    const year = query.get('year') ?? ''
    if (!/^20\d\d$/.test(year)) throw new Refusal(400, 'That is not a year.')
    const years = [today, ...going.map((b) => b.date)].map((date) => date.slice(0, 4)).sort()
    const inYear = between(`${year}-01-01`, `${year}-12-31`)
    const dates = [...new Set(inYear.map((b) => b.date))].sort()
    return { year, first: years[0], last: years.at(-1), days: dates.map((date) => ({ date, ...sumOf(inYear.filter((b) => b.date === date)) })) }
  }
  if (path === '/owner/search') {
    const words = text(body.words, 60).toLowerCase()
    const digits = words.replace(/\D/g, '')
    if (words.length < 2) return { found: [] }
    return { found: bookings.filter((b) => [b.name, b.team, b.ref].some((part) => part.toLowerCase().includes(words)) || (digits.length >= 4 && b.phone.includes(digits.slice(-10)))).sort(lastPlayed).slice(0, 40) }
  }
}

/** Changes `kept` and returns the answer. */
function change(path: string, body: Body, kept: Kept, now: number): unknown {
  const find = () => kept.bookings.find((b) => b.ref === body.ref)
  const gone = (slot: Slot) => kept.closed.some((piece) => inside(piece, slot)) || kept.bookings.some((b) => b.status === 'confirmed' && overlap(b, slot))
  if (path === '/owner/bookings') {
    const wanted = readOwnBooking(body, now)
    if (gone(wanted)) throw new Refusal(409, 'That time was just booked or is closed. Pick again.', 'time')
    let ref = ''
    do ref = `VF-${Array.from(random(6), (byte) => LETTERS[byte % LETTERS.length]).join('')}`
    while (kept.bookings.some((b) => b.ref === ref))
    const booking: Booking = { ...wanted, ref, status: 'confirmed', created: new Date(now).toISOString(), source: 'owner' }
    kept.bookings.push(booking)
    return booking
  }
  if (path === '/owner/block') {
    const slot = readSlot(body)
    if (gone(slot)) throw new Refusal(409, 'Some of that time is already booked or closed.')
    kept.closed.push(...piecesOf(slot))
    return { ok: true }
  }
  if (path === '/owner/unblock') {
    const slot = readSlot(body)
    const left = kept.closed.filter((piece) => !inside(piece, slot))
    const ok = left.length < kept.closed.length
    kept.closed = left
    return { ok }
  }
  const booking = find()
  if (path === '/owner/paid') {
    if (booking) booking.paid = body.paid === true ? 1 : 0
    return { ok: Boolean(booking) }
  }
  if (path === '/owner/cancel') {
    if (!booking) throw new Refusal(404, 'That booking is not there.')
    booking.status = 'cancelled'
    return booking
  }
  throw new Refusal(404, 'Not found.')
}

export async function device(address: string, body: Body = {}, now = Date.now()): Promise<unknown> {
  const [path, query] = address.split('?')
  if (path === '/owner/login') {
    const password = String(body.password ?? '')
    if (isNew()) {
      if (password.length < 8) throw new Refusal(400, 'Use at least 8 characters.')
      const salt = toText(random(16))
      const key = await keyFrom(password, salt)
      await lock(key, salt, { bookings: [], closed: [] })
      sessionStorage.setItem(KEY, key)
      // Asks the browser not to throw the bookings away when it needs room
      void globalThis.navigator?.storage?.persist?.()
    } else {
      const key = await keyFrom(password, readBox()!.salt)
      await open(key)
      sessionStorage.setItem(KEY, key)
    }
    return { ok: true }
  }
  if (path === '/owner/logout') {
    sessionStorage.removeItem(KEY)
    return { ok: true }
  }
  const key = sessionStorage.getItem(KEY)
  const seen = look(path, new URLSearchParams(query), body, await open(key), now)
  if (seen) return seen
  // One change at a time, also when the panel is open in two tabs
  return navigator.locks.request(BOX, async () => {
    const kept = await open(key)
    const answer = change(path, body, kept, now)
    await lock(key!, readBox()!.salt, kept)
    return answer
  })
}
