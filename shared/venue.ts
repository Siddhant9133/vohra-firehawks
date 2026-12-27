/**
 * How the turf is run: hours, rates and rules. The website and the booking server both
 * read this file, so a price changed here changes everywhere.
 */
export const venue = {
  /** First hour on sale, and the hour the turf closes (24 is midnight). */
  opens: 6,
  closes: 24,
  /** Rupees per hour. `from` is the hour at which a rate starts. */
  rates: {
    weekday: [{ from: 6, price: 1000 }, { from: 17, price: 1500 }],
    weekend: [{ from: 6, price: 1200 }, { from: 17, price: 1800 }],
  },
  /** How many days ahead people can book, today included. */
  daysAhead: 14,
  maxHours: 4,
  maxPlayers: 40,
  /** Players can cancel online until this many hours before the start. */
  cancelHours: 6,
  /** Upcoming bookings one phone number can hold. */
  maxPerPhone: 4,
} as const

export const formats = ['Friendly match', 'Net practice', 'Tournament', 'Office or party game'] as const
export type Format = (typeof formats)[number]

/** India has one time zone and no daylight saving, so a fixed offset is exact. */
const IST = 5.5 * 3600_000
const DAY = 86_400_000

const utc = (date: string) => Date.parse(`${date}T00:00:00Z`)
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)

export const isDate = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(utc(value)) && iso(utc(value)) === value
export const todayAt = (now: number) => iso(now + IST)
/** The hour it is now in India, 0 to 23. */
export const hourAt = (now: number) => new Date(now + IST).getUTCHours()
export const addDays = (date: string, days: number) => iso(utc(date) + days * DAY)
export const startOf = (date: string, hour: number) => utc(date) + hour * 3600_000 - IST
export const bookableDates = (now: number) => Array.from({ length: venue.daysAhead }, (_, i) => addDays(todayAt(now), i))

export const allHours = Array.from({ length: venue.closes - venue.opens }, (_, i) => venue.opens + i)
export const isWeekend = (date: string) => [0, 6].includes(new Date(utc(date)).getUTCDay())
export function priceOf(date: string, hour: number) {
  const rates = venue.rates[isWeekend(date) ? 'weekend' : 'weekday']
  return rates.findLast((rate) => hour >= rate.from)?.price ?? rates[0].price
}
export const totalOf = (date: string, hours: readonly number[]) => hours.reduce((sum, hour) => sum + priceOf(date, hour), 0)

/** 19 becomes "7 PM", 24 becomes "12 AM". */
export const clock = (hour: number) => `${hour % 12 || 12} ${hour % 24 < 12 ? 'AM' : 'PM'}`
export const rupees = (amount: number) => `₹${amount.toLocaleString('en-IN')}`
export const longDate = (date: string) =>
  new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(utc(date))

/** The ten digits of an Indian mobile number, or null. */
export function mobile(input: string) {
  const digits = input.replace(/\D/g, '').replace(/^(?:0|91)(?=\d{10}$)/, '')
  return /^[6-9]\d{9}$/.test(digits) ? digits : null
}
