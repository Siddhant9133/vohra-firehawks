import { addDays, allHours, bookableDates, clock, formats, isDate, mobile, startOf, todayAt, totalOf, venue } from './venue.ts'

/** What a booking has to look like. The server checks with this, and so does the panel that keeps its bookings in the browser. */
export type Body = Record<string, unknown>

/** A request that cannot be done, with words for the person who asked. */
export class Refusal extends Error {
  status: number
  field?: string
  constructor(status: number, message: string, field?: string) {
    super(message)
    this.status = status
    this.field = field
  }
}

export const text = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')

/** The owner may also book hours that have started, longer games, and people who leave no number. */
export function readBooking(body: Body, now: number, byOwner = false) {
  const { date, hours, format } = body
  if (!isDate(date)) throw new Refusal(400, 'Pick a day from the list.', byOwner ? 'date' : undefined)
  const today = todayAt(now)
  if (byOwner ? date < addDays(today, -366) || date > addDays(today, 366) : !bookableDates(now).includes(date))
    throw new Refusal(400, byOwner ? 'Pick a day within a year of today.' : 'Pick a day from the list.', byOwner ? 'date' : undefined)
  const most = byOwner ? allHours.length : venue.maxHours
  if (!Array.isArray(hours) || !hours.length || hours.length > most) throw new Refusal(400, `Pick between 1 and ${most} hours.`, byOwner ? 'hours' : undefined)
  if (!hours.every((hour, i) => allHours.includes(hour) && (i === 0 || hour === hours[i - 1] + 1)))
    throw new Refusal(400, 'Pick hours that follow each other.')
  if (!byOwner && startOf(date, hours[0]) <= now) throw new Refusal(409, `${clock(hours[0])} has already started. Pick a later hour.`)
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

/** A booking the owner makes: the price can be another one, and it can be paid already. */
export function readOwnBooking(body: Body, now: number) {
  const wanted = readBooking(body, now, true)
  const amount = body.amount ?? wanted.amount
  if (!Number.isInteger(amount) || (amount as number) < 0 || (amount as number) > 500_000) throw new Refusal(400, 'Enter an amount in whole rupees, up to ₹5,00,000.', 'amount')
  return { ...wanted, amount: amount as number, paid: body.paid === true ? 1 : 0 }
}

export function readSlot(body: Body) {
  if (!isDate(body.date) || !allHours.includes(body.hour as number)) throw new Refusal(400, 'That is not one of the turf’s hours.')
  return [body.date, body.hour as number] as const
}
