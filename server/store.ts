import { randomInt } from 'node:crypto'
import { inHours, type Slot } from '../shared/booking.ts'
import { PIECE, addDays, joined, netsOf, venue, type Busy, type Kind, type Net } from '../shared/venue.ts'
import type { Db, Statement } from './db.ts'

export type Booking = {
  ref: string
  date: string
  /** One of the nets. 'turf' is all of them, in bookings from before they were sold one by one */
  net: Kind
  /** 0 in those old bookings, which went by the hour */
  overs: number
  /** Minute of the day */
  begins: number
  mins: number
  name: string
  phone: string
  team: string
  format: string
  players: number
  amount: number
  status: 'confirmed' | 'cancelled'
  paid: number
  created: string
  /** Who made it: a customer on the website, or the owner for somebody at the turf or on the phone. */
  source: 'online' | 'owner'
}
export type NewBooking = Omit<Booking, 'ref' | 'status' | 'paid' | 'created' | 'source'> & Partial<Pick<Booking, 'paid' | 'source'>>
export type Sum = { bookings: number; mins: number; amount: number; paid: number }

// No 0/O or 1/I: people read these out over the phone
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const newRef = () => `VF-${Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join('')}`

const SUMS = 'COUNT(*) AS bookings, COALESCE(SUM(mins), 0) AS mins, COALESCE(SUM(amount), 0) AS amount, COALESCE(SUM(CASE WHEN paid = 1 THEN amount END), 0) AS paid'

export type Store = Awaited<ReturnType<typeof openStore>>

const TABLES: Statement[] = [
  [`CREATE TABLE IF NOT EXISTS bookings (
    ref TEXT PRIMARY KEY, date TEXT NOT NULL, start INTEGER NOT NULL, hours INTEGER NOT NULL,
    name TEXT NOT NULL, phone TEXT NOT NULL, team TEXT NOT NULL, format TEXT NOT NULL, players INTEGER NOT NULL,
    amount INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'confirmed', paid INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL
  )`],
  // Owner sign-ins, as fingerprints: a host that restarts by itself should not sign the owner out
  ['CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, until INTEGER NOT NULL)'],
  ['CREATE INDEX IF NOT EXISTS bookings_by_date ON bookings(date)'],
  ['CREATE INDEX IF NOT EXISTS bookings_by_phone ON bookings(phone)'],
  ['CREATE INDEX IF NOT EXISTS bookings_by_created ON bookings(created)'],
]

// The primary key of `pieces` is what makes a double booking impossible:
// five minutes of a net can be in the table only once, whoever asks first.
const PIECES: Statement = ['CREATE TABLE pieces (date TEXT NOT NULL, net TEXT NOT NULL, at INTEGER NOT NULL, ref TEXT REFERENCES bookings(ref), PRIMARY KEY (date, net, at))']
const LATER = [['source', "TEXT NOT NULL DEFAULT 'online'"], ['net', "TEXT NOT NULL DEFAULT 'turf'"], ['overs', 'INTEGER NOT NULL DEFAULT 0'], ['begins', 'INTEGER NOT NULL DEFAULT 0'], ['mins', 'INTEGER NOT NULL DEFAULT 0']]

/** Every piece of time from one minute to another, as a list for the database. */
const piecesOf = (begins: number, mins: number) => JSON.stringify(Array.from({ length: mins / PIECE }, (_, i) => begins + i * PIECE))
const take = ({ date, net, begins, mins }: Slot, ref: string | null): Statement =>
  ['INSERT INTO pieces (date, net, at, ref) SELECT ?, n.value, p.value, ? FROM json_each(?) n, json_each(?) p', date, ref, JSON.stringify(netsOf(net)), piecesOf(begins, mins)]
const isTaken = (error: unknown) => /UNIQUE constraint failed: pieces\./.test(error instanceof Error ? error.message : '')
const busyFrom = (rows: { net: Net; at: number }[]) => Object.fromEntries(venue.nets.ids.map((net) => [net, joined(rows.filter((row) => row.net === net).map((row) => row.at))])) as Busy

export async function openStore(db: Db) {
  await db.run(...TABLES)
  // Databases from before do not have these columns and this table yet. Everything in them is an hour of all the nets
  const [columns, tables] = await db.run(["SELECT name FROM pragma_table_info('bookings')"], ["SELECT name FROM sqlite_master WHERE type = 'table'"])
  const missing = LATER.filter(([name]) => !columns.rows.some((column) => column.name === name))
  const has = (name: string) => tables.rows.some((table) => table.name === name)
  const changes: Statement[] = missing.map(([name, type]) => [`ALTER TABLE bookings ADD COLUMN ${name} ${type}`])
  if (missing.length) changes.push(['UPDATE bookings SET begins = start * 60, mins = hours * 60 WHERE mins = 0'])
  if (!has('pieces')) changes.push(PIECES)
  if (!has('pieces') && has('slots'))
    changes.push(['INSERT INTO pieces (date, net, at, ref) SELECT s.date, n.value, s.hour * 60 + p.value, s.ref FROM slots s, json_each(?) n, json_each(?) p', JSON.stringify(venue.nets.ids), piecesOf(0, 60)])
  if (changes.length) await db.run(...changes)

  const all = async <T>(...statement: Statement) => (await db.run(statement))[0].rows as T[]
  const change = async (...statement: Statement) => (await db.run(statement))[0].changes > 0
  const find = async (ref: string) => (await all<Booking>('SELECT * FROM bookings WHERE ref = ?', ref))[0] as Booking | undefined

  return {
    find,

    /** The time that is gone on each net, for each of the days. */
    async busy(from: string, days: number): Promise<Record<string, Busy>> {
      const dates = Array.from({ length: days }, (_, i) => addDays(from, i))
      const rows = await all<{ date: string; net: Net; at: number }>('SELECT date, net, at FROM pieces WHERE date BETWEEN ? AND ? ORDER BY date, net, at', dates[0], dates[days - 1])
      return Object.fromEntries(dates.map((date) => [date, busyFrom(rows.filter((row) => row.date === date))]))
    },

    /** Books all of the time or none. Returns null when any of it is gone. */
    async book(input: NewBooking): Promise<Booking | null> {
      for (let tries = 0; ; tries++) {
        const booking: Booking = { ...input, ref: newRef(), status: 'confirmed', paid: input.paid ?? 0, created: new Date().toISOString(), source: input.source ?? 'online' }
        const { ref, date, net, overs, begins, mins, name, phone, team, format, players, amount, created, paid, source } = booking
        const { start, hours } = inHours(booking)
        try {
          await db.run(
            [`INSERT INTO bookings (ref, date, start, hours, net, overs, begins, mins, name, phone, team, format, players, amount, created, paid, source)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, ref, date, start, hours, net, overs, begins, mins, name, phone, team, format, players, amount, created, paid, source],
            take(booking, ref),
          )
          return booking
        } catch (error) {
          if (isTaken(error)) return null
          // The one in a billion chance of a reference that is in use: take another
          if (tries < 3 && /UNIQUE constraint failed: bookings\.ref/.test(error instanceof Error ? error.message : '')) continue
          throw error
        }
      }
    },

    /** Keeps the booking on record as cancelled and puts its time back on sale. */
    async cancel(ref: string) {
      await db.run(["UPDATE bookings SET status = 'cancelled' WHERE ref = ?", ref], ['DELETE FROM pieces WHERE ref = ?', ref])
      return find(ref)
    },

    async upcomingFor(phone: string, today: string) {
      return (await all<{ n: number }>("SELECT COUNT(*) AS n FROM bookings WHERE phone = ? AND date >= ? AND status = 'confirmed'", phone, today))[0].n
    },

    async day(date: string) {
      const [closed, bookings] = await db.run(
        ['SELECT net, at FROM pieces WHERE date = ? AND ref IS NULL ORDER BY net, at', date],
        ['SELECT * FROM bookings WHERE date = ? ORDER BY begins, created', date],
      )
      return { bookings: bookings.rows as Booking[], closed: busyFrom(closed.rows as { net: Net; at: number }[]) }
    },

    /** Finds bookings by part of a name, team, reference or phone number. */
    search(words: string, count: number) {
      const like = (part: string) => `%${part.replace(/[\\%_]/g, '\\$&')}%`
      const digits = words.replace(/\D/g, '')
      const phone = digits.length >= 4 ? like(digits.slice(-10)) : ''
      return all<Booking>(
        `SELECT * FROM bookings WHERE name LIKE ? ESCAPE '\\' OR team LIKE ? ESCAPE '\\' OR ref LIKE ? ESCAPE '\\'
         OR (? <> '' AND phone LIKE ?) ORDER BY date DESC, begins DESC, created DESC LIMIT ?`,
        like(words), like(words), like(words), phone, phone, count)
    },

    /** Everything on the front of the owner page, in one go. Money counts on the day of play, without cancelled bookings. */
    async overview(today: string, minute: number, days: number) {
      const [year, month] = [today.slice(0, 4), today.slice(0, 7)]
      const last = addDays(today, days - 1)
      const sum = (from: string, to: string): Statement => [`SELECT ${SUMS} FROM bookings WHERE status = 'confirmed' AND date BETWEEN ? AND ?`, from, to]
      const owed = "FROM bookings WHERE status = 'confirmed' AND paid = 0 AND amount > 0 AND (date < ? OR (date = ? AND begins <= ?))"
      const [latest, perDay, full, ofToday, ofMonth, ofYear, unpaid, list] = await db.run(
        ['SELECT * FROM bookings ORDER BY created DESC, rowid DESC LIMIT 40'],
        [`SELECT date, ${SUMS} FROM bookings WHERE status = 'confirmed' AND date BETWEEN ? AND ? GROUP BY date`, today, last],
        ['SELECT date, COUNT(*) AS pieces FROM pieces WHERE date BETWEEN ? AND ? GROUP BY date', today, last],
        sum(today, today), sum(`${month}-01`, `${month}-31`), sum(`${year}-01-01`, `${year}-12-31`),
        [`SELECT COUNT(*) AS count, COALESCE(SUM(amount), 0) AS amount ${owed}`, today, today, minute],
        [`SELECT * ${owed} ORDER BY date DESC, begins DESC, created DESC LIMIT 200`, today, today, minute],
      )
      return {
        latest: latest.rows as Booking[],
        days: Array.from({ length: days }, (_, i) => addDays(today, i)).map((date) => {
          const { bookings, mins, amount, paid } = (perDay.rows.find((row) => row.date === date) ?? { bookings: 0, mins: 0, amount: 0, paid: 0 }) as Sum
          // `busy` counts the minutes that are gone on all the nets together, booked or closed
          return { date, bookings, mins, amount, due: amount - paid, busy: Number(full.rows.find((row) => row.date === date)?.pieces ?? 0) * PIECE }
        }),
        sums: { today: ofToday.rows[0] as Sum, month: ofMonth.rows[0] as Sum, year: ofYear.rows[0] as Sum },
        // Games that have started and are not ticked as paid
        unpaid: { ...(unpaid.rows[0] as { count: number; amount: number }), list: list.rows as Booking[] },
      }
    },

    /** What each day with a booking brings in, and the first and last year that has one. */
    async revenue(from: string, to: string) {
      const [days, years] = await db.run(
        [`SELECT date, ${SUMS} FROM bookings WHERE status = 'confirmed' AND date BETWEEN ? AND ? GROUP BY date ORDER BY date`, from, to],
        ["SELECT MIN(substr(date, 1, 4)) AS first, MAX(substr(date, 1, 4)) AS last FROM bookings WHERE status = 'confirmed'"],
      )
      return { days: days.rows as (Sum & { date: string })[], ...(years.rows[0] as { first: string | null; last: string | null }) }
    },

    /** Takes time off sale, all of it or none. False when some of it is already booked or closed. */
    async block(slot: Slot) {
      try {
        return await change(...take(slot, null))
      } catch (error) {
        if (isTaken(error)) return false
        throw error
      }
    },
    unblock: ({ date, net, begins, mins }: Slot) =>
      change('DELETE FROM pieces WHERE date = ? AND net IN (SELECT value FROM json_each(?)) AND at >= ? AND at < ? AND ref IS NULL', date, JSON.stringify(netsOf(net)), begins, begins + mins),
    setPaid: (ref: string, paid: boolean) => change('UPDATE bookings SET paid = ? WHERE ref = ?', paid ? 1 : 0, ref),

    async addSession(id: string, until: number, now: number) {
      await db.run(['DELETE FROM sessions WHERE until < ?', now], ['INSERT INTO sessions (id, until) VALUES (?, ?)', id, until])
    },
    sessionUntil: async (id: string) => (await all<{ until: number }>('SELECT until FROM sessions WHERE id = ?', id))[0]?.until ?? 0,
    endSession: (id: string) => change('DELETE FROM sessions WHERE id = ?', id),
    close: () => db.close(),
  }
}
