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
  /**
   * The nets are sold by overs. A net is kept for as long as the overs take, and the next player starts right after.
   * `price` is for the fewest overs, `more` for every further step. A net takes `perOver` minutes an over and `change` minutes to change over.
   */
  nets: { ids: ['arm', 'machine', 'bowl'], least: 10, most: 50, step: 5, price: 200, more: 75, perOver: 2.5, change: 5 },
} as const

export type Net = (typeof venue.nets.ids)[number]
/** What a booking is for. The whole turf is sold by the hour and takes all the nets. */
export type Kind = Net | 'turf'
export const kindNames: Record<Kind, string> = { turf: 'Whole turf', arm: 'Arm thrower', machine: 'Bowling machine', bowl: 'Real bowling' }
export const netsOf = (kind: Kind): readonly Net[] => (kind === 'turf' ? venue.nets.ids : [kind])

/** Time is kept in pieces of five minutes. A piece of a net can be in the database only once. */
export const PIECE = 5
export const opensAt = venue.opens * 60
export const closesAt = venue.closes * 60
export const netPrice = (overs: number) => venue.nets.price + ((overs - venue.nets.least) / venue.nets.step) * venue.nets.more
/** The minutes a net is kept for, with the time to change over. */
export const netMinutes = (overs: number) => Math.ceil((overs * venue.nets.perOver + venue.nets.change) / PIECE) * PIECE
const shortest = netMinutes(venue.nets.least)

/** Taken time, from one minute of the day to another. */
export type Range = [from: number, to: number]
export type Busy = Record<Net, Range[]>
/** Joins pieces that follow each other. They have to be in order. */
export function joined(pieces: readonly number[]) {
  const ranges: Range[] = []
  for (const at of pieces) {
    const last = ranges.at(-1)
    if (last?.[1] === at) last[1] = at + PIECE
    else ranges.push([at, at + PIECE])
  }
  return ranges
}
export const isFree = (ranges: readonly Range[], from: number, to: number) => ranges.every(([start, end]) => to <= start || from >= end)
export const kindFree = (busy: Busy, kind: Kind, from: number, to: number) => netsOf(kind).every((net) => isFree(busy[net], from, to))

/**
 * The start times worth offering on a net: right after whoever plays before, right up to whoever plays next, and on the
 * half hours in between. None of them leaves a gap that is too short for anybody else, unless nothing else fits.
 */
export function startsFor(ranges: readonly Range[], mins: number, from = opensAt) {
  const starts: number[] = []
  const first = Math.max(opensAt, Math.ceil(from / PIECE) * PIECE)
  let at: number = opensAt
  for (const [start, end] of [...ranges, [closesAt, closesAt] as Range]) {
    const a = Math.max(at, first)
    const b = start
    at = Math.max(at, end)
    if (b - a < mins) continue
    // Today, the time up to now is over, so a gap there is nobody's loss
    const ok = (s: number) => ((a === first && first > opensAt) || s === a || s - a >= shortest) && (s + mins === b || b - s - mins >= shortest)
    const halves: number[] = []
    for (let s = Math.ceil(a / 30) * 30; s + mins <= b; s += 30) halves.push(s)
    const good = [...new Set([a, ...halves, b - mins])].filter(ok).sort((x, y) => x - y)
    starts.push(...(good.length ? good : [a]))
  }
  return starts
}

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
/** A minute of a day in India. */
export const momentOf = (date: string, minute: number) => startOf(date, minute / 60)
/** The minute of the day it is now in India, down to the last five. */
export const minuteAt = (now: number) => Math.floor(((now + IST) % DAY) / 60_000 / PIECE) * PIECE
export const bookableDates = (now: number) => Array.from({ length: venue.daysAhead }, (_, i) => addDays(todayAt(now), i))

export const allHours = Array.from({ length: venue.closes - venue.opens }, (_, i) => venue.opens + i)
export const isWeekend = (date: string) => [0, 6].includes(new Date(utc(date)).getUTCDay())
export function priceOf(date: string, hour: number) {
  const rates = venue.rates[isWeekend(date) ? 'weekend' : 'weekday']
  return rates.findLast((rate) => hour >= rate.from)?.price ?? rates[0].price
}
export const totalOf = (date: string, hours: readonly number[]) => hours.reduce((sum, hour) => sum + priceOf(date, hour), 0)

/** The hours in which the whole turf cannot be had, because something is on. */
export const takenHours = (busy: Busy) => allHours.filter((hour) => !kindFree(busy, 'turf', hour * 60, hour * 60 + 60))

/** 1140 becomes "7 PM", 1165 becomes "7:25 PM". */
export function timeOf(minute: number) {
  const [hour, rest] = [Math.floor(minute / 60), minute % 60]
  return `${hour % 12 || 12}${rest ? `:${String(rest).padStart(2, '0')}` : ''} ${hour % 24 < 12 ? 'AM' : 'PM'}`
}
/** 19 becomes "7 PM", 24 becomes "12 AM". */
export const clock = (hour: number) => timeOf(hour * 60)
/** 80 becomes "1 hr 20 min". */
export const lengthOf = (mins: number) => [mins >= 60 && `${Math.floor(mins / 60)} hr`, mins % 60 && `${mins % 60} min`].filter(Boolean).join(' ') || '0 min'
export const rupees = (amount: number) => `₹${amount.toLocaleString('en-IN')}`
export const longDate = (date: string) =>
  new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(utc(date))

/** The ten digits of an Indian mobile number, or null. */
export function mobile(input: string) {
  const digits = input.replace(/\D/g, '').replace(/^(?:0|91)(?=\d{10}$)/, '')
  return /^[6-9]\d{9}$/.test(digits) ? digits : null
}
