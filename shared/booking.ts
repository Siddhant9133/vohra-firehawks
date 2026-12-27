import {
  PIECE, addDays, allHours, bookableDates, closesAt, formats, isDate, mobile, momentOf, netMinutes, netPrice, opensAt, timeOf, todayAt, totalOf, venue, type Kind, type Net,
} from './venue.ts'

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

const isKind = (value: unknown): value is Kind => value === 'turf' || venue.nets.ids.includes(value as Net)

/** The whole turf goes by the hour, in a row. */
function readHours({ hours }: Body, byOwner: boolean) {
  const most = byOwner ? allHours.length : venue.maxHours
  if (!Array.isArray(hours) || !hours.length || hours.length > most) throw new Refusal(400, `Pick between 1 and ${most} hours.`, byOwner ? 'time' : undefined)
  if (!hours.every((hour, i) => allHours.includes(hour) && (i === 0 || hour === hours[i - 1] + 1)))
    throw new Refusal(400, 'Pick hours that follow each other.')
  return { overs: 0, begins: (hours[0] as number) * 60, mins: hours.length * 60 }
}
/** A net goes by overs, from any five minutes. */
function readOvers({ overs, begins }: Body) {
  const { least, most, step } = venue.nets
  if (!Number.isInteger(overs) || (overs as number) < least || (overs as number) > most || (overs as number) % step)
    throw new Refusal(400, `Pick ${least} to ${most} overs, in steps of ${step}.`, 'overs')
  const mins = netMinutes(overs as number)
  if (!Number.isInteger(begins) || (begins as number) % PIECE || (begins as number) < opensAt || (begins as number) + mins > closesAt)
    throw new Refusal(400, 'Pick a start time from the list.', 'time')
  return { overs: overs as number, begins: begins as number, mins }
}

/** The owner may also book time that has started, longer games, and people who leave no number. */
export function readBooking(body: Body, now: number, byOwner = false) {
  const { date } = body
  const net = body.net ?? 'turf'
  if (!isDate(date)) throw new Refusal(400, 'Pick a day from the list.', byOwner ? 'date' : undefined)
  const today = todayAt(now)
  if (byOwner ? date < addDays(today, -366) || date > addDays(today, 366) : !bookableDates(now).includes(date))
    throw new Refusal(400, byOwner ? 'Pick a day within a year of today.' : 'Pick a day from the list.', byOwner ? 'date' : undefined)
  if (!isKind(net)) throw new Refusal(400, 'Pick a net from the list.')
  const time = net === 'turf' ? readHours(body, byOwner) : readOvers(body)
  if (!byOwner && momentOf(date, time.begins) <= now) throw new Refusal(409, `${timeOf(time.begins)} has already started. Pick a later time.`)
  const name = text(body.name, 60)
  if (name.length < 2) throw new Refusal(400, 'Enter your name.', 'name')
  const given = text(body.phone, 20)
  const phone = byOwner && !given ? '' : mobile(given)
  if (phone === null) throw new Refusal(400, 'Enter a 10-digit Indian mobile number.', 'phone')
  const players = Number(body.players)
  if (!Number.isInteger(players) || players < 1 || players > venue.maxPlayers) throw new Refusal(400, `Enter between 1 and ${venue.maxPlayers} players.`, 'players')
  const format = net === 'turf' ? body.format : 'Net practice'
  if (!formats.includes(format as never)) throw new Refusal(400, 'Pick what you are playing.', 'format')
  const amount = net === 'turf' ? totalOf(date, body.hours as number[]) : netPrice(time.overs)
  return { date, net, ...time, ...inHours(time), name, phone, players, format: format as string, team: text(body.team, 60), amount }
}
/** The hours a booking touches. Only pages from before the nets had their own times still read these. */
export const inHours = ({ begins, mins }: { begins: number; mins: number }) => ({ start: Math.floor(begins / 60), hours: Math.ceil(mins / 60) })

/** A booking the owner makes: the price can be another one, and it can be paid already. */
export function readOwnBooking(body: Body, now: number) {
  const wanted = readBooking(body, now, true)
  const amount = body.amount ?? wanted.amount
  if (!Number.isInteger(amount) || (amount as number) < 0 || (amount as number) > 500_000) throw new Refusal(400, 'Enter an amount in whole rupees, up to ₹5,00,000.', 'amount')
  return { ...wanted, amount: amount as number, paid: body.paid === true ? 1 : 0 }
}

/** Time that the owner closes or opens again, on one net or on all of them. */
export function readSlot(body: Body) {
  const net = body.net ?? 'turf'
  const [begins, mins] = [body.begins, body.mins] as number[]
  if (!isDate(body.date) || !isKind(net) || ![begins, mins].every((n) => Number.isInteger(n) && n % PIECE === 0) || mins < PIECE || begins < opensAt || begins + mins > closesAt)
    throw new Refusal(400, 'That is not in the opening hours.')
  return { date: body.date, net, begins, mins }
}
export type Slot = ReturnType<typeof readSlot>
