import { addDays, clock, closesAt, kindNames, longDate, netsOf, opensAt, rupees, timeOf, venue, type Range } from '../../shared/venue'
import { span } from '../lib/useBooking'
import { Money } from './Money'
import { busyOf, plural, shortDate, type Act, type Day, type Overview, type Sheet } from './shared'

const nets = venue.nets.ids
/** All the minutes that can be sold in a day, on all the nets. */
const WHOLE_DAY = (closesAt - opensAt) * nets.length
type Props = { date: string; setDate: (date: string) => void; day: Day | null; overview: Overview; show: (sheet: Sheet) => void; act: Act }

const place = (from: number, to: number) => ({ '--from': (from - opensAt) / 60, '--long': (to - from) / 60 }) as React.CSSProperties
/** The free time of a net, cut at the half hours. A short bit after a booking stays with what follows, so that a tap on it starts right there. */
function freeBits(taken: Range[]) {
  const bits: Range[] = []
  let at: number = opensAt
  for (const [start, end] of [...taken, [closesAt, closesAt] as Range]) {
    while (at < start) {
      const half = Math.ceil((at + 30) / 30) * 30
      const to = start - half < 15 ? start : Math.min(start, half)
      bits.push([at, to])
      at = to
    }
    at = Math.max(at, end)
  }
  return bits
}

/** One day, with a lane for each net. Free time can be booked with a tap, booked time opens. A booking from before the nets were sold one by one lies over all the lanes. */
export function DayBoard({ date, setDate, day, overview, show, act }: Props) {
  const { today, minute } = overview
  const ready = day?.date === date
  const live = ready ? day.bookings.filter((b) => b.status === 'confirmed') : []
  const off = ready ? day.bookings.filter((b) => b.status === 'cancelled') : []
  const busy = ready ? busyOf(day) : null
  const used = live.reduce((sum, b) => sum + b.mins * netsOf(b.net).length, 0)
  const total = live.reduce((sum, b) => sum + b.amount, 0)
  const paid = live.reduce((sum, b) => sum + (b.paid ? b.amount : 0), 0)
  const isToday = date === today
  const on = isToday ? live.filter((b) => b.begins <= minute && b.begins + b.mins > minute) : []
  const next = isToday ? live.find((b) => b.begins > minute) : undefined

  return (
    <section className="day" aria-labelledby="day-title">
      <div className="week" role="group" aria-label="The next 14 days">
        {overview.days.map((d) => (
          <button key={d.date} type="button" aria-pressed={d.date === date} onClick={() => setDate(d.date)}>
            <span>{d.date === today ? 'Today' : shortDate(d.date, { weekday: 'short' })}</span>
            <b>{shortDate(d.date, { day: 'numeric' })}</b>
            <i style={{ '--full': d.busy / WHOLE_DAY } as React.CSSProperties} />
            <span>{d.amount ? rupees(d.amount) : 'Free'}</span>
          </button>
        ))}
      </div>

      <div className="day-head">
        <div>
          <h1 id="day-title">{isToday && 'Today, '}{longDate(date)}</h1>
          <p>
            {isToday && <><span className="live" data-on={on.length ? '' : undefined} />{on.length ? `${on.map((b) => `${b.name} until ${timeOf(b.begins + b.mins)}`).join(', ')}. ` : minute >= opensAt ? 'Nobody is on right now. ' : `Opens at ${timeOf(opensAt)}. `}{next && `Next: ${next.name} at ${timeOf(next.begins)}.`}</>}
            {date < today && 'This day is over. You can still mark games as paid or add one you missed.'}
            {date > today && (live.length ? `${plural(live.length, 'booking')} so far.` : 'Nothing is booked yet.')}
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
        <div><dt>Nets in use</dt><dd>{Math.round((used / WHOLE_DAY) * 100)}<small> % of the day</small></dd></div>
      </dl>

      <p className="board-hint">Tap free time on a net to book it for someone or to close it. Tap a booking to open it.</p>
      <div className="board" aria-busy={!ready} style={{ '--hours': (closesAt - opensAt) / 60 } as React.CSSProperties}>
        <div className="board-names"><span />{nets.map((net) => <h2 key={net}>{kindNames[net]}</h2>)}</div>
        <div className="board-day">
          <div className="board-clock" aria-hidden="true">{Array.from({ length: venue.closes - venue.opens }, (_, i) => <span key={i} style={place(opensAt + i * 60, opensAt + i * 60)}>{clock(venue.opens + i)}</span>)}</div>
          {nets.map((net) => (
            <div key={net} className="lane" role="group" aria-label={kindNames[net]}>
              {busy && freeBits(busy[net]).map(([from, to]) => (
                <button key={from} type="button" className="free" style={place(from, to)} data-past={date < today || (isToday && to <= minute) || undefined} aria-label={`${kindNames[net]}, ${timeOf(from)}: free. Book it`} onClick={() => show({ kind: 'new', date, net, begins: from })}><span>+ {timeOf(from)}</span></button>
              ))}
              {ready && day.closed[net].map(([from, to]) => (
                <button key={from} type="button" className="mark" data-kind="closed" style={place(from, to)} aria-label={`${kindNames[net]}, ${span(from, to - from)}: closed by you. Open it again`} onClick={() => void act('/owner/unblock', { date, net, begins: from, mins: to - from }, `${kindNames[net]}: ${span(from, to - from)} is open again.`)}>
                  <b>Closed</b><small>Tap to open</small>
                </button>
              ))}
            </div>
          ))}
          <div className="board-games">
            {live.map((b) => (
              <button key={b.ref} type="button" className="mark" data-kind="booked" data-paid={b.paid === 1 || undefined} data-short={b.mins < 45 || undefined} style={{ ...place(b.begins, b.begins + b.mins), gridColumn: b.net === 'turf' ? '1 / -1' : `${nets.indexOf(b.net) + 1} / span 1` }}
                aria-label={`${kindNames[b.net]}, ${span(b.begins, b.mins)}: ${b.name}, ${b.paid ? 'paid' : 'not paid'}. Open booking`} onClick={() => show({ kind: 'view', booking: b })}>
                <b>{b.name}</b><small>{span(b.begins, b.mins)}</small><small>{b.net === 'turf' ? b.format : `${b.overs} overs`}, {rupees(b.amount)} {b.paid ? 'paid' : 'due'}</small>
              </button>
            ))}
          </div>
          {isToday && minute >= opensAt && <i className="board-now" style={place(minute, minute)}><span>Now</span></i>}
        </div>
      </div>
      {off.length > 0 && <details className="off"><summary>{plural(off.length, 'cancelled booking')}</summary><ul>{off.map((b) => <li key={b.ref}><button type="button" onClick={() => show({ kind: 'view', booking: b })}>{span(b.begins, b.mins)}, {b.name}, {b.ref}</button></li>)}</ul></details>}
    </section>
  )
}
