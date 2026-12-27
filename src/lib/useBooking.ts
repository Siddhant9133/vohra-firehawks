import { useCallback, useEffect, useMemo, useState } from 'react'
import { bookableDates, longDate, minuteAt, momentOf, netMinutes, startsFor, timeOf, todayAt, venue, type Busy, type Net } from '../../shared/venue'
import { showcase } from '../content/site'
import { call } from './api'

export type BookingState = ReturnType<typeof useBooking>

/** Availability from the server, and the net, overs, day and time the visitor has picked. */
export function useBooking() {
  const [now, setNow] = useState(Date.now)
  const [busy, setBusy] = useState<Record<string, Busy> | null>(null)
  const [failed, setFailed] = useState(false)
  const [pickedDate, setPickedDate] = useState<string | null>(null)
  const [net, setNet] = useState<Net>(venue.nets.ids[0])
  const [overs, setOvers] = useState<number>(venue.nets.least)
  const [begins, setBegins] = useState<number | null>(null)

  const refresh = useCallback(async () => {
    try {
      const data = await call<{ now: number; busy: Record<string, Busy> }>('/availability')
      if (!data.busy) throw new Error('The database is from before the nets had their own times')
      setNow(data.now)
      setBusy(data.busy)
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    if (showcase) return
    void refresh()
    const again = () => document.visibilityState === 'visible' && void refresh()
    const timer = setInterval(again, 45_000)
    document.addEventListener('visibilitychange', again)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', again)
    }
  }, [refresh])

  const dates = useMemo(() => bookableDates(now), [now])
  /** When some overs can start on a net. */
  const startsOn = useCallback((date: string, on: Net, count: number) => {
    if (!busy?.[date]) return []
    return startsFor(busy[date][on], netMinutes(count), date === todayAt(now) ? minuteAt(now) + 5 : undefined).filter((at) => momentOf(date, at) > now)
  }, [busy, now])
  const left = useCallback((date: string) => startsOn(date, net, overs).length, [startsOn, net, overs])
  /** The first free time on any of the nets. */
  const next = useMemo(() => {
    for (const day of dates) {
      const free = venue.nets.ids.flatMap((on) => startsOn(day, on, venue.nets.least).slice(0, 1).map((at) => ({ date: day, net: on, at })))
      if (free.length) return free.reduce((first, one) => (one.at < first.at ? one : first))
    }
  }, [dates, startsOn])
  // The first day with something left, unless the visitor chose one
  const date = pickedDate && dates.includes(pickedDate) ? pickedDate : (dates.find(left) ?? dates[0])
  const starts = useMemo(() => startsOn(date, net, overs), [startsOn, date, net, overs])

  const pickDate = (next: string) => {
    if (next === date) return
    setPickedDate(next)
    setBegins(null)
  }
  /** Goes to a net, and to some overs. */
  const choose = (on: Net, count = overs) => {
    setNet(on)
    setOvers(count)
  }
  const pickNext = () => {
    if (!next) return
    choose(next.net, venue.nets.least)
    setPickedDate(next.date)
    setBegins(next.at)
  }

  // Other overs, or somebody else's booking, can take the start time off the list
  const start = begins !== null && starts.includes(begins) ? begins : null
  const pickStart = (at: number | null) => {
    setPickedDate(date)
    setBegins(at)
  }

  return {
    net, overs, choose, starts, start, pickStart, left, next, pickNext, taken: busy?.[date]?.[net] ?? [],
    ready: busy !== null, failed, refresh, now, dates, date, pickDate,
  }
}

/** From a minute of the day, for some minutes. */
export const span = (begins: number, mins: number) => `${timeOf(begins)} to ${timeOf(begins + mins)}`
export function dayName(date: string, dates: string[]) {
  const index = dates.indexOf(date)
  return index === 0 ? 'Today' : index === 1 ? 'Tomorrow' : longDate(date).split(',')[0].split(' ')[0]
}
export const goTo = (id: string) =>
  document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
