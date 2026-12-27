import { useEffect, useState } from 'react'
import { addDays, allHours, clock, longDate, priceOf, rupees, totalOf } from '../../shared/venue'
import { span } from '../lib/useBooking'
import { Money } from './Money'
import { plural, shortDate, type Act, type Day, type Overview, type Sheet } from './shared'

const parts = [['Morning', 6, 12], ['Afternoon', 12, 18], ['Evening', 18, 24]] as const
type Props = { date: string; setDate: (date: string) => void; day: Day | null; overview: Overview; show: (sheet: Sheet) => void; act: Act }

/** One day of the turf, hour by hour. Free hours can be picked, booked ones open. */
export function DayBoard({ date, setDate, day, overview, show, act }: Props) {
  const { today, hour: nowHour } = overview
  const [picked, setPicked] = useState<number[]>([])
  useEffect(() => setPicked([]), [date])

  const ready = day?.date === date
  const live = ready ? day.bookings.filter((b) => b.status === 'confirmed') : []
  const off = ready ? day.bookings.filter((b) => b.status === 'cancelled') : []
  const at = (hour: number) => live.find((b) => hour >= b.start && hour < b.start + b.hours)
  const closed = (hour: number) => ready && day.blocked.includes(hour)
  // What somebody else booked in the meantime drops out
  const chosen = picked.every((hour) => !at(hour) && !closed(hour)) ? picked : []
  const booked = live.reduce((sum, b) => sum + b.hours, 0)
  const total = live.reduce((sum, b) => sum + b.amount, 0)
  const paid = live.reduce((sum, b) => sum + (b.paid ? b.amount : 0), 0)
  const isToday = date === today
  const on = isToday ? at(nowHour) : undefined
  const next = isToday ? live.find((b) => b.start > nowHour) : undefined

  const pick = (hour: number) => {
    const [first, last] = [chosen[0], chosen.at(-1)!]
    if (!chosen.length) setPicked([hour])
    else if (hour === last) setPicked(chosen.slice(0, -1))
    else if (hour === first) setPicked(chosen.slice(1))
    else if (hour === last + 1) setPicked([...chosen, hour])
    else if (hour === first - 1) setPicked([hour, ...chosen])
    else setPicked([hour])
  }
  const close = async () => {
    for (const hour of chosen) if (!(await act('/owner/block', { date, hour }))) return
    setPicked([])
  }

  return (
    <section className="day" aria-labelledby="day-title">
      <div className="week" role="group" aria-label="The next 14 days">
        {overview.days.map((d) => (
          <button key={d.date} type="button" aria-pressed={d.date === date} onClick={() => setDate(d.date)}>
            <span>{d.date === today ? 'Today' : shortDate(d.date, { weekday: 'short' })}</span>
            <b>{shortDate(d.date, { day: 'numeric' })}</b>
            <i style={{ '--full': (d.hours + d.closed) / allHours.length } as React.CSSProperties} />
            <span>{d.amount ? rupees(d.amount) : 'Free'}</span>
          </button>
        ))}
      </div>

      <div className="day-head">
        <div>
          <h1 id="day-title">{isToday && 'Today, '}{longDate(date)}</h1>
          <p>
            {isToday && <><span className="live" data-on={on ? '' : undefined} />{on ? `${on.name} is on until ${clock(on.start + on.hours)}. ` : nowHour >= 6 ? 'The turf is free right now. ' : 'The turf opens at 6 AM. '}{next && `Next: ${next.name} at ${clock(next.start)}.`}</>}
            {date < today && 'This day is over. You can still mark games as paid or add one you missed.'}
            {date > today && (booked ? `${allHours.length - booked - (ready ? day.blocked.length : 0)} hours are still free.` : 'Nothing is booked yet.')}
          </p>
        </div>
        <div className="jump">
          <button type="button" className="button small quiet" onClick={() => setDate(addDays(date, -1))} aria-label="Day before">←</button>
          <input type="date" value={date} aria-label="Go to a day" onChange={(event) => event.target.value && setDate(event.target.value)} />
          <button type="button" className="button small quiet" onClick={() => setDate(addDays(date, 1))} aria-label="Day after">→</button>
          {!isToday && <button type="button" className="button small quiet" onClick={() => setDate(today)}>Today</button>}
        </div>
      </div>

      <dl className="day-sums pane">
        <div><dt>Revenue this day</dt><dd><Money value={total} /></dd></div>
        <div><dt><i data-key="paid" />Collected</dt><dd><Money value={paid} /></dd></div>
        <div><dt><i data-key="due" />To collect</dt><dd><Money value={total - paid} /></dd></div>
        <div><dt>Hours booked</dt><dd>{booked}<small> of {allHours.length}</small></dd></div>
      </dl>

      <div className="slots" aria-busy={!ready}>
        {parts.map(([name, from, to]) => (
          <div key={name} className="slots-part">
            <h2>{name}</h2>
            <div>
              {allHours.filter((hour) => hour >= from && hour < to).map((hour) => {
                const booking = at(hour)
                const time = `${clock(hour)} to ${clock(hour + 1)}`
                const mark = { 'data-now': (isToday && hour === nowHour) || undefined, 'data-past': date < today || (isToday && hour < nowHour) || undefined }
                if (booking)
                  return (
                    <button key={hour} type="button" className="slot" data-kind="booked" {...mark} data-paid={booking.paid === 1 || undefined} data-more={hour > booking.start || undefined} aria-label={`${time}: ${booking.name}, ${booking.paid ? 'paid' : 'not paid'}. Open booking`} onClick={() => show({ kind: 'view', booking })}>
                      <span>{clock(hour)}</span><b>{booking.name}</b>
                      <small>{hour > booking.start ? 'Same booking' : `${rupees(booking.amount)} ${booking.paid ? 'paid' : 'due'}`}</small>
                    </button>
                  )
                if (closed(hour))
                  return (
                    <button key={hour} type="button" className="slot" data-kind="closed" {...mark} aria-label={`${time}: closed by you. Open it again`} onClick={() => void act('/owner/unblock', { date, hour }, `${clock(hour)} is open again.`)}>
                      <span>{clock(hour)}</span><b>Closed</b><small>Tap to open</small>
                    </button>
                  )
                return (
                  <button key={hour} type="button" className="slot" data-kind="free" {...mark} disabled={!ready} aria-pressed={chosen.includes(hour)} aria-label={`${time}: free, ${rupees(priceOf(date, hour))}`} onClick={() => pick(hour)}>
                    <span>{clock(hour)}</span><b>{chosen.includes(hour) ? 'Picked' : 'Free'}</b><small>{rupees(priceOf(date, hour))}</small>
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>
      {off.length > 0 && <details className="off"><summary>{plural(off.length, 'cancelled booking')}</summary><ul>{off.map((b) => <li key={b.ref}><button type="button" onClick={() => show({ kind: 'view', booking: b })}>{span(b.start, b.hours)}, {b.name}, {b.ref}</button></li>)}</ul></details>}

      {chosen.length > 0 && (
        <div className="pickbar" role="region" aria-label="Picked hours">
          <p><b>{span(chosen[0], chosen.length)}</b><span>{plural(chosen.length, 'hour')}, {rupees(totalOf(date, chosen))}</span></p>
          <button type="button" className="button small" onClick={() => { show({ kind: 'new', date, hours: chosen }); setPicked([]) }}>Book for someone</button>
          <button type="button" className="button small quiet" onClick={() => void close()}>Close {chosen.length === 1 ? 'hour' : 'hours'}</button>
          <button type="button" className="button small quiet" onClick={() => setPicked([])}>Clear</button>
        </div>
      )}
    </section>
  )
}
