import { useCallback, useEffect, useMemo, useState } from 'react'
import { allHours, bookableDates, clock, longDate, startOf, venue, type Format } from '../../shared/venue'
import { showcase } from '../content/site'
import { call } from './api'

export type SlotState = 'open' | 'taken' | 'past'
export type BookingState = ReturnType<typeof useBooking>

/** Availability from the server, and the day, hours and format the visitor has picked. */
export function useBooking() {
  const [now, setNow] = useState(Date.now)
  const [taken, setTaken] = useState<Record<string, number[]> | null>(null)
  const [failed, setFailed] = useState(false)
  const [pickedDate, setPickedDate] = useState<string | null>(null)
  const [hours, setHours] = useState<number[]>([])
  const [format, setFormat] = useState<Format>('Friendly match')

  const refresh = useCallback(async () => {
    try {
      const data = await call<{ now: number; taken: Record<string, number[]> }>('/availability')
      setNow(data.now)
      setTaken(data.taken)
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
    (date: string, hour: number): SlotState => (startOf(date, hour) <= now ? 'past' : taken?.[date]?.includes(hour) ? 'taken' : 'open'),
    [now, taken],
  )
  const openHours = useCallback((date: string) => allHours.filter((hour) => stateOf(date, hour) === 'open'), [stateOf])
  // The first day with something left, unless the visitor chose one
  const date = pickedDate && dates.includes(pickedDate) ? pickedDate : (dates.find((day) => openHours(day).length) ?? dates[0])
  // Hours that somebody else took in the meantime drop out
  const selected = useMemo(() => (hours.every((hour) => stateOf(date, hour) === 'open') ? hours : []), [hours, date, stateOf])

  const pickDate = (next: string) => {
    if (next === date) return
    setPickedDate(next)
    setHours([])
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
    setPickedDate(day)
    setHours(next)
  }

  return { ready: taken !== null, failed, refresh, now, dates, date, hours: selected, format, setFormat, stateOf, openHours, pickDate, toggleHour, pick }
}

export const span = (start: number, hours: number) => `${clock(start)} to ${clock(start + hours)}`
export function dayName(date: string, dates: string[]) {
  const index = dates.indexOf(date)
  return index === 0 ? 'Today' : index === 1 ? 'Tomorrow' : longDate(date).split(',')[0].split(' ')[0]
}
export const goTo = (id: string) =>
  document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
