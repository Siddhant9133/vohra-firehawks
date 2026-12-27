import { useCallback, useEffect, useMemo, useState } from 'react'
import { allHours, bookableDates, kindFree, longDate, minuteAt, momentOf, netMinutes, startOf, startsFor, timeOf, todayAt, venue, type Busy, type Format, type Kind } from '../../shared/venue'
import { showcase } from '../content/site'
import { call } from './api'

export type SlotState = 'open' | 'taken' | 'past'
export type BookingState = ReturnType<typeof useBooking>

/** Availability from the server, and the day, time and game the visitor has picked. The whole turf goes by the hour, a net by overs. */
export function useBooking() {
  const [now, setNow] = useState(Date.now)
  const [busy, setBusy] = useState<Record<string, Busy> | null>(null)
  const [failed, setFailed] = useState(false)
  const [pickedDate, setPickedDate] = useState<string | null>(null)
  const [hours, setHours] = useState<number[]>([])
  const [format, setFormat] = useState<Format>('Friendly match')
  const [kind, setKind] = useState<Kind>('turf')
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
  const stateOf = useCallback(
    (date: string, hour: number): SlotState => (startOf(date, hour) <= now ? 'past' : busy?.[date] && !kindFree(busy[date], 'turf', hour * 60, hour * 60 + 60) ? 'taken' : 'open'),
    [now, busy],
  )
  const openHours = useCallback((date: string) => allHours.filter((hour) => stateOf(date, hour) === 'open'), [stateOf])
  /** When the chosen overs can start on the chosen net. */
  const startsOn = useCallback((date: string) => {
    if (kind === 'turf' || !busy?.[date]) return []
    return startsFor(busy[date][kind], netMinutes(overs), date === todayAt(now) ? minuteAt(now) + 5 : undefined).filter((at) => momentOf(date, at) > now)
  }, [kind, overs, busy, now])
  const left = useCallback((date: string) => (kind === 'turf' ? openHours(date) : startsOn(date)).length, [kind, openHours, startsOn])
  // The first day with something left, unless the visitor chose one
  const date = pickedDate && dates.includes(pickedDate) ? pickedDate : (dates.find(left) ?? dates[0])
  const starts = useMemo(() => startsOn(date), [startsOn, date])
  // Hours that somebody else took in the meantime drop out
  const selected = useMemo(() => (hours.every((hour) => stateOf(date, hour) === 'open') ? hours : []), [hours, date, stateOf])

  const pickDate = (next: string) => {
    if (next === date) return
    setPickedDate(next)
    setHours([])
    setBegins(null)
  }
  /** Goes to the whole turf or a net, and to some overs. */
  const choose = (next: Kind, count = overs) => {
    setKind(next)
    setOvers(count)
  }
  /** Taps next to the selection make it longer, taps on its ends make it shorter, others start again. */
  const toggleHour = (hour: number) => {
    setPickedDate(date)
    const first = selected[0]
    const last = selected.at(-1)
    if (first === undefined || last === undefined) return setHours([hour])
    if (hour === last) return setHours(selected.slice(0, -1))
    if (hour === first) return setHours(selected.slice(1))
    const longer = hour === last + 1 ? [...selected, hour] : hour === first - 1 ? [hour, ...selected] : null
    setHours(longer && longer.length <= venue.maxHours ? longer : [hour])
  }
  const pick = (day: string, next: number[]) => {
    setKind('turf')
    setPickedDate(day)
    setHours(next)
  }

  // Other overs, or somebody else's booking, can take the start time off the list
  const start = begins !== null && starts.includes(begins) ? begins : null
  const pickStart = (at: number | null) => {
    setPickedDate(date)
    setBegins(at)
  }

  return {
    kind, overs, choose, starts, start, pickStart, left, busyOn: (net: Kind) => (net === 'turf' ? [] : (busy?.[date]?.[net] ?? [])),
    ready: busy !== null, failed, refresh, now, dates, date, hours: selected, format, setFormat, stateOf, openHours, pickDate, toggleHour, pick,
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
