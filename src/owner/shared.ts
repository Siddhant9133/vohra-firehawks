import { useEffect, useRef, useState } from 'react'
import { kindNames, longDate, netsOf, rupees, venue, type Busy, type Net, type Range } from '../../shared/venue'
import type { Booking } from '../lib/api'
import { span } from '../lib/useBooking'

export type Day = { date: string; bookings: Booking[]; closed: Busy }
export type Sum = { bookings: number; mins: number; amount: number; paid: number }
export type Overview = {
  today: string
  /** Minute of the day, down to the last five */
  minute: number
  latest: Booking[]
  days: { date: string; bookings: number; mins: number; amount: number; due: number; busy: number }[]
  sums: { today: Sum; month: Sum; year: Sum }
  unpaid: { count: number; amount: number; list: Booking[] }
}
/** What the panel on the side shows: a form for a new booking, or one that is there. */
export type Sheet = { kind: 'new'; date: string; net: Net; begins: number | null } | { kind: 'view'; booking: Booking }
export type Act = (path: string, body: unknown, said?: string) => Promise<boolean>

export const noSum: Sum = { bookings: 0, mins: 0, amount: 0, paid: 0 }
export const addUp = (rows: Sum[]) =>
  rows.reduce((all, row) => ({ bookings: all.bookings + row.bookings, mins: all.mins + row.mins, amount: all.amount + row.amount, paid: all.paid + row.paid }), noSum)

/** What is gone on each net: the bookings and what the owner closed. */
export const busyOf = (day: Day) =>
  Object.fromEntries(venue.nets.ids.map((net) => [net, [...day.closed[net], ...day.bookings.filter((b) => b.status === 'confirmed' && netsOf(b.net).includes(net)).map((b): Range => [b.begins, b.begins + b.mins])].sort((a, b) => a[0] - b[0])])) as Busy
/** "Real bowling, 20 overs", or "All nets, Friendly match" for one from before the nets were sold one by one */
export const whatOf = (b: Booking) => `${kindNames[b.net]}, ${b.net === 'turf' ? b.format : `${b.overs} overs`}`
/** Minutes as hours, to one place. */
export const hoursOf = (mins: number) => Math.round(mins / 6) / 10

export const shortDate = (date: string, parts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-IN', { ...parts, timeZone: 'UTC' }).format(Date.parse(date))
export const madeAt = (iso: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(Date.parse(iso))
export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
export const phoneText = (phone: string) => `${phone.slice(0, 5)} ${phone.slice(5)}`
export const greet = (b: Booking) =>
  `https://wa.me/91${b.phone}?text=${encodeURIComponent(`Hi ${b.name}, your Vohra Firehawks slot is confirmed: ${whatOf(b)}, ${longDate(b.date)}, ${span(b.begins, b.mins)}. Reference ${b.ref}. ${rupees(b.amount)}, ${b.paid ? 'paid. Thank you!' : 'pay at the turf.'}`)}`

/** Counts from the last number to the next one. */
export function useCount(to: number) {
  const [shown, setShown] = useState(to)
  const from = useRef(to)
  useEffect(() => {
    const start = from.current
    if (start === to) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) {
      from.current = to
      return setShown(to)
    }
    const began = performance.now()
    let frame = requestAnimationFrame(function step(time) {
      const at = Math.min(1, Math.max(0, time - began) / 600)
      from.current = at === 1 ? to : Math.round(start + (to - start) * (1 - (1 - at) ** 4))
      setShown(from.current)
      if (at < 1) frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [to])
  return shown
}
