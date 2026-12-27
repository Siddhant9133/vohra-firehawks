import { randomInt } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { addDays } from '../shared/venue.ts'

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

export type Store = ReturnType<typeof openStore>

export function openStore(file: string) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  // The primary key of `slots` is what makes a double booking impossible:
  // an hour of a day can be in the table only once, whoever asks first.
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 4000;
    CREATE TABLE IF NOT EXISTS bookings (
      ref TEXT PRIMARY KEY, date TEXT NOT NULL, start INTEGER NOT NULL, hours INTEGER NOT NULL,
      name TEXT NOT NULL, phone TEXT NOT NULL, team TEXT NOT NULL, format TEXT NOT NULL, players INTEGER NOT NULL,
      amount INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'confirmed', paid INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS slots (
      date TEXT NOT NULL, hour INTEGER NOT NULL, ref TEXT REFERENCES bookings(ref), PRIMARY KEY (date, hour)
    );
    CREATE INDEX IF NOT EXISTS bookings_by_date ON bookings(date);
    CREATE INDEX IF NOT EXISTS bookings_by_phone ON bookings(phone);
  `)

  // Databases from before the owner could book do not have this column yet
  if (!db.prepare('PRAGMA table_info(bookings)').all().some((column) => column.name === 'source'))
    db.exec("ALTER TABLE bookings ADD COLUMN source TEXT NOT NULL DEFAULT 'online'")

  const transaction = <T>(work: () => T): T => {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  const takenHours = (date: string) =>
    (db.prepare('SELECT hour FROM slots WHERE date = ? ORDER BY hour').all(date) as { hour: number }[]).map((row) => row.hour)
  const find = (ref: string) => db.prepare('SELECT * FROM bookings WHERE ref = ?').get(ref) as Booking | undefined

  return {
    takenHours,
    find,

    taken(from: string, days: number) {
      return Object.fromEntries(Array.from({ length: days }, (_, i) => addDays(from, i)).map((date) => [date, takenHours(date)]))
    },

    /** Books every hour or none. Returns null when any of them is gone. */
    book(input: NewBooking): Booking | null {
      return transaction(() => {
        const wanted = Array.from({ length: input.hours }, (_, i) => input.start + i)
        const gone = takenHours(input.date)
        if (wanted.some((hour) => gone.includes(hour))) return null
        let ref = newRef()
        while (find(ref)) ref = newRef()
        db.prepare(
          `INSERT INTO bookings (ref, date, start, hours, name, phone, team, format, players, amount, created, paid, source)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(ref, input.date, input.start, input.hours, input.name, input.phone, input.team, input.format, input.players, input.amount, new Date().toISOString(), input.paid ?? 0, input.source ?? 'online')
        const slot = db.prepare('INSERT INTO slots (date, hour, ref) VALUES (?, ?, ?)')
        for (const hour of wanted) slot.run(input.date, hour, ref)
        return find(ref)!
      })
    },

    /** Keeps the booking on record as cancelled and puts its hours back on sale. */
    cancel(ref: string) {
      transaction(() => {
        db.prepare("UPDATE bookings SET status = 'cancelled' WHERE ref = ?").run(ref)
        db.prepare('DELETE FROM slots WHERE ref = ?').run(ref)
      })
      return find(ref)
    },

    upcomingFor(phone: string, today: string) {
      const row = db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE phone = ? AND date >= ? AND status = 'confirmed'").get(phone, today)
      return Number(row?.n ?? 0)
    },

    day(date: string) {
      const slots = db.prepare('SELECT hour, ref FROM slots WHERE date = ? ORDER BY hour').all(date) as { hour: number; ref: string | null }[]
      const bookings = db.prepare('SELECT * FROM bookings WHERE date = ? ORDER BY start, created').all(date) as Booking[]
      return { bookings, blocked: slots.filter((slot) => slot.ref === null).map((slot) => slot.hour) }
    },

    /** The last bookings made, for any day, newest first. */
    latest: (count: number) => db.prepare('SELECT * FROM bookings ORDER BY created DESC, rowid DESC LIMIT ?').all(count) as Booking[],

    /** Finds bookings by part of a name, team, reference or phone number. */
    search(words: string, count: number) {
      const like = (part: string) => `%${part.replace(/[\\%_]/g, '\\$&')}%`
      const digits = words.replace(/\D/g, '')
      return db.prepare(
        `SELECT * FROM bookings WHERE name LIKE $words ESCAPE '\\' OR team LIKE $words ESCAPE '\\' OR ref LIKE $words ESCAPE '\\'
         OR ($phone <> '' AND phone LIKE $phone) ORDER BY date DESC, start DESC LIMIT $count`,
      ).all({ $words: like(words), $phone: digits.length >= 4 ? like(digits.slice(-10)) : '', $count: count }) as Booking[]
    },

    /** Per day: bookings, hours, money, and hours the owner closed. */
    overview(from: string, days: number) {
      const sums = db.prepare(
        `SELECT COUNT(*) AS bookings, COALESCE(SUM(hours), 0) AS hours, COALESCE(SUM(amount), 0) AS amount,
         COALESCE(SUM(CASE WHEN paid = 0 THEN amount END), 0) AS due FROM bookings WHERE date = ? AND status = 'confirmed'`)
      const closed = db.prepare('SELECT COUNT(*) AS closed FROM slots WHERE date = ? AND ref IS NULL')
      return Array.from({ length: days }, (_, i) => addDays(from, i)).map((date) =>
        ({ date, ...sums.get(date), ...closed.get(date) }) as { date: string; bookings: number; hours: number; amount: number; due: number; closed: number })
    },

    /** What the days from `from` to `to` bring in, counted on the day of play. Cancelled bookings are left out. */
    sum: (from: string, to: string) => db.prepare(`SELECT ${SUMS} FROM bookings WHERE status = 'confirmed' AND date BETWEEN ? AND ?`).get(from, to) as Sum,
    /** The same, for each day that has a booking. */
    revenue: (from: string, to: string) =>
      db.prepare(`SELECT date, ${SUMS} FROM bookings WHERE status = 'confirmed' AND date BETWEEN ? AND ? GROUP BY date ORDER BY date`).all(from, to) as (Sum & { date: string })[],
    /** The first and last year with a booking in it. */
    years: () => db.prepare("SELECT MIN(substr(date, 1, 4)) AS first, MAX(substr(date, 1, 4)) AS last FROM bookings WHERE status = 'confirmed'").get() as { first: string | null; last: string | null },
    /** Games that have started and are not ticked as paid. */
    unpaid(today: string, hour: number) {
      const where = "FROM bookings WHERE status = 'confirmed' AND paid = 0 AND amount > 0 AND (date < $today OR (date = $today AND start <= $hour))"
      const at = { $today: today, $hour: hour }
      return {
        ...(db.prepare(`SELECT COUNT(*) AS count, COALESCE(SUM(amount), 0) AS amount ${where}`).get(at) as { count: number; amount: number }),
        list: db.prepare(`SELECT * ${where} ORDER BY date DESC, start DESC LIMIT 200`).all(at) as Booking[],
      }
    },

    /** Takes an hour off sale. False when it is already booked or blocked. */
    block: (date: string, hour: number) => db.prepare('INSERT OR IGNORE INTO slots (date, hour, ref) VALUES (?, ?, NULL)').run(date, hour).changes > 0,
    unblock: (date: string, hour: number) => db.prepare('DELETE FROM slots WHERE date = ? AND hour = ? AND ref IS NULL').run(date, hour).changes > 0,
    setPaid: (ref: string, paid: boolean) => db.prepare('UPDATE bookings SET paid = ? WHERE ref = ?').run(paid ? 1 : 0, ref).changes > 0,
    close: () => db.close(),
  }
}
