import { randomInt } from 'node:crypto'
import { addDays } from '../shared/venue.ts'
import type { Db, Statement } from './db.ts'

export type Booking = {
  ref: string
  date: string
  start: number
  hours: number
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
export type Sum = { bookings: number; hours: number; amount: number; paid: number }

// No 0/O or 1/I: people read these out over the phone
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const newRef = () => `VF-${Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join('')}`

const SUMS = 'COUNT(*) AS bookings, COALESCE(SUM(hours), 0) AS hours, COALESCE(SUM(amount), 0) AS amount, COALESCE(SUM(CASE WHEN paid = 1 THEN amount END), 0) AS paid'

export type Store = Awaited<ReturnType<typeof openStore>>

// The primary key of `slots` is what makes a double booking impossible:
// an hour of a day can be in the table only once, whoever asks first.
const TABLES: Statement[] = [
  [`CREATE TABLE IF NOT EXISTS bookings (
    ref TEXT PRIMARY KEY, date TEXT NOT NULL, start INTEGER NOT NULL, hours INTEGER NOT NULL,
    name TEXT NOT NULL, phone TEXT NOT NULL, team TEXT NOT NULL, format TEXT NOT NULL, players INTEGER NOT NULL,
    amount INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'confirmed', paid INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL
  )`],
  ['CREATE TABLE IF NOT EXISTS slots (date TEXT NOT NULL, hour INTEGER NOT NULL, ref TEXT REFERENCES bookings(ref), PRIMARY KEY (date, hour))'],
  // Owner sign-ins, as fingerprints: a host that restarts by itself should not sign the owner out
  ['CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, until INTEGER NOT NULL)'],
  ['CREATE INDEX IF NOT EXISTS bookings_by_date ON bookings(date)'],
  ['CREATE INDEX IF NOT EXISTS bookings_by_phone ON bookings(phone)'],
  ['CREATE INDEX IF NOT EXISTS bookings_by_created ON bookings(created)'],
]

export async function openStore(db: Db) {
  await db.run(...TABLES)
  // Databases from before the owner could book do not have this column yet
  const [columns] = await db.run(["SELECT name FROM pragma_table_info('bookings')"])
  if (!columns.rows.some((column) => column.name === 'source'))
    await db.run(["ALTER TABLE bookings ADD COLUMN source TEXT NOT NULL DEFAULT 'online'"])

  const all = async <T>(...statement: Statement) => (await db.run(statement))[0].rows as T[]
  const change = async (...statement: Statement) => (await db.run(statement))[0].changes > 0
  const find = async (ref: string) => (await all<Booking>('SELECT * FROM bookings WHERE ref = ?', ref))[0] as Booking | undefined

  return {
    find,

    /** The hours that are gone, for each of the days. */
    async taken(from: string, days: number) {
      const dates = Array.from({ length: days }, (_, i) => addDays(from, i))
      const taken: Record<string, number[]> = Object.fromEntries(dates.map((date) => [date, []]))
      const rows = await all<{ date: string; hour: number }>('SELECT date, hour FROM slots WHERE date BETWEEN ? AND ? ORDER BY date, hour', dates[0], dates[days - 1])
      for (const { date, hour } of rows) taken[date].push(hour)
      return taken
    },

    /** Books every hour or none. Returns null when any of them is gone. */
    async book(input: NewBooking): Promise<Booking | null> {
      for (let tries = 0; ; tries++) {
        const booking: Booking = { ...input, ref: newRef(), status: 'confirmed', paid: input.paid ?? 0, created: new Date().toISOString(), source: input.source ?? 'online' }
        const { ref, date, start, hours, name, phone, team, format, players, amount, created, paid, source } = booking
        try {
          await db.run(
            [`INSERT INTO bookings (ref, date, start, hours, name, phone, team, format, players, amount, created, paid, source)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, ref, date, start, hours, name, phone, team, format, players, amount, created, paid, source],
            ...Array.from({ length: hours }, (_, i): Statement => ['INSERT INTO slots (date, hour, ref) VALUES (?, ?, ?)', date, start + i, ref]),
          )
          return booking
        } catch (error) {
          const message = error instanceof Error ? error.message : ''
          if (/UNIQUE constraint failed: slots\./.test(message)) return null
          // The one in a billion chance of a reference that is in use: take another
          if (tries < 3 && /UNIQUE constraint failed: bookings\.ref/.test(message)) continue
          throw error
        }
      }
    },

    /** Keeps the booking on record as cancelled and puts its hours back on sale. */
    async cancel(ref: string) {
      await db.run(["UPDATE bookings SET status = 'cancelled' WHERE ref = ?", ref], ['DELETE FROM slots WHERE ref = ?', ref])
      return find(ref)
    },

    async upcomingFor(phone: string, today: string) {
      return (await all<{ n: number }>("SELECT COUNT(*) AS n FROM bookings WHERE phone = ? AND date >= ? AND status = 'confirmed'", phone, today))[0].n
    },

    async day(date: string) {
      const [slots, bookings] = await db.run(
        ['SELECT hour FROM slots WHERE date = ? AND ref IS NULL ORDER BY hour', date],
        ['SELECT * FROM bookings WHERE date = ? ORDER BY start, created', date],
      )
      return { bookings: bookings.rows as Booking[], blocked: slots.rows.map((slot) => slot.hour as number) }
    },

    /** Finds bookings by part of a name, team, reference or phone number. */
    search(words: string, count: number) {
      const like = (part: string) => `%${part.replace(/[\\%_]/g, '\\$&')}%`
      const digits = words.replace(/\D/g, '')
      const phone = digits.length >= 4 ? like(digits.slice(-10)) : ''
      return all<Booking>(
        `SELECT * FROM bookings WHERE name LIKE ? ESCAPE '\\' OR team LIKE ? ESCAPE '\\' OR ref LIKE ? ESCAPE '\\'
         OR (? <> '' AND phone LIKE ?) ORDER BY date DESC, start DESC, created DESC LIMIT ?`,
        like(words), like(words), like(words), phone, phone, count)
    },

    /** Everything on the front of the owner page, in one go. Money counts on the day of play, without cancelled bookings. */
    async overview(today: string, hour: number, days: number) {
      const [year, month] = [today.slice(0, 4), today.slice(0, 7)]
      const last = addDays(today, days - 1)
      const sum = (from: string, to: string): Statement => [`SELECT ${SUMS} FROM bookings WHERE status = 'confirmed' AND date BETWEEN ? AND ?`, from, to]
      const owed = "FROM bookings WHERE status = 'confirmed' AND paid = 0 AND amount > 0 AND (date < ? OR (date = ? AND start <= ?))"
      const [latest, perDay, closed, ofToday, ofMonth, ofYear, unpaid, list] = await db.run(
        ['SELECT * FROM bookings ORDER BY created DESC, rowid DESC LIMIT 40'],
        [`SELECT date, ${SUMS} FROM bookings WHERE status = 'confirmed' AND date BETWEEN ? AND ? GROUP BY date`, today, last],
        ['SELECT date, COUNT(*) AS closed FROM slots WHERE ref IS NULL AND date BETWEEN ? AND ? GROUP BY date', today, last],
        sum(today, today), sum(`${month}-01`, `${month}-31`), sum(`${year}-01-01`, `${year}-12-31`),
        [`SELECT COUNT(*) AS count, COALESCE(SUM(amount), 0) AS amount ${owed}`, today, today, hour],
        [`SELECT * ${owed} ORDER BY date DESC, start DESC, created DESC LIMIT 200`, today, today, hour],
      )
      return {
        latest: latest.rows as Booking[],
        days: Array.from({ length: days }, (_, i) => addDays(today, i)).map((date) => {
          const { bookings, hours, amount, paid } = (perDay.rows.find((row) => row.date === date) ?? { bookings: 0, hours: 0, amount: 0, paid: 0 }) as Sum
          return { date, bookings, hours, amount, due: amount - paid, closed: Number(closed.rows.find((row) => row.date === date)?.closed ?? 0) }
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

    /** Takes an hour off sale. False when it is already booked or blocked. */
    block: (date: string, hour: number) => change('INSERT OR IGNORE INTO slots (date, hour, ref) VALUES (?, ?, NULL)', date, hour),
    unblock: (date: string, hour: number) => change('DELETE FROM slots WHERE date = ? AND hour = ? AND ref IS NULL', date, hour),
    setPaid: (ref: string, paid: boolean) => change('UPDATE bookings SET paid = ? WHERE ref = ?', paid ? 1 : 0, ref),

    async addSession(id: string, until: number, now: number) {
      await db.run(['DELETE FROM sessions WHERE until < ?', now], ['INSERT INTO sessions (id, until) VALUES (?, ?)', id, until])
    },
    sessionUntil: async (id: string) => (await all<{ until: number }>('SELECT until FROM sessions WHERE id = ?', id))[0]?.until ?? 0,
    endSession: (id: string) => change('DELETE FROM sessions WHERE id = ?', id),
    close: () => db.close(),
  }
}
