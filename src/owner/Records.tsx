import { useEffect, useState } from 'react'
import { rupees } from '../../shared/venue'
import { showcase } from '../content/site'
import { call, messageOf, type Booking } from '../lib/api'
import { span } from '../lib/useBooking'
import { madeAt, phoneText, plural, shortDate, whatOf, type Act, type Overview, type Sheet } from './shared'

export type Filter = 'latest' | 'unpaid'
type Props = { overview: Overview; filter: Filter; setFilter: (filter: Filter) => void; isNew: (booking: Booking) => boolean; news: number; markSeen: () => void; show: (sheet: Sheet) => void; act: Act }

/** Every booking: the newest, the ones nobody paid yet, or what the owner looks for. */
export function Records({ overview, filter, setFilter, isNew, news, markSeen, show, act }: Props) {
  const [words, setWords] = useState('')
  const [found, setFound] = useState<Booking[] | null>(null)
  const [failed, setFailed] = useState('')

  // Searches as the owner types, and again when something changed
  useEffect(() => {
    if (words.trim().length < 2) return setFound(null)
    let stale = false
    const timer = setTimeout(() => {
      call<{ found: Booking[] }>('/owner/search', { words }).then((answer) => { if (!stale) { setFound(answer.found); setFailed('') } }).catch((problem) => { if (!stale) setFailed(messageOf(problem)) })
    }, 250)
    return () => { stale = true; clearTimeout(timer) }
  }, [words, overview])

  const list = found ?? (filter === 'unpaid' ? overview.unpaid.list : overview.latest)
  return (
    <section className="records" aria-labelledby="records-title">
      <h1 id="records-title">{found ? 'Found' : filter === 'unpaid' ? 'Still to be paid' : 'Latest bookings'}</h1>
      <div className="records-set">
        <input type="search" value={words} onChange={(event) => setWords(event.target.value)} placeholder="Name, mobile or reference" aria-label="Search all bookings" />
        <div className="switch" role="group" aria-label="Show">
          <button type="button" aria-pressed={!found && filter === 'latest'} onClick={() => { setWords(''); setFilter('latest') }}>Latest</button>
          <button type="button" aria-pressed={!found && filter === 'unpaid'} onClick={() => { setWords(''); setFilter('unpaid') }}>Unpaid ({overview.unpaid.count})</button>
        </div>
        {!found && filter === 'latest' && news > 0 && <button type="button" className="button small quiet" onClick={markSeen}>Mark {news} new as seen</button>}
      </div>
      {failed && <p className="problem" role="alert">{failed}</p>}
      <p className="fine" aria-live="polite">{found ? `${plural(found.length, 'booking')} found` : filter === 'unpaid' ? `${plural(overview.unpaid.count, 'game')} started or finished without being marked as paid: ${rupees(overview.unpaid.amount)}.` : 'The last 40 bookings made, for any day.'}</p>
      {list.length ? (
        <ul className="pane">
          {list.map((b) => (
            <li key={b.ref} data-new={isNew(b) || undefined} data-off={b.status === 'cancelled' || undefined}>
              <button type="button" className="record" onClick={() => show({ kind: 'view', booking: b })}>
                <span><strong>{b.name}{b.team && `, ${b.team}`}</strong><small>{whatOf(b)}{b.phone && `, ${phoneText(b.phone)}`}</small></span>
                <span>{shortDate(b.date, { weekday: 'short', day: 'numeric', month: 'short', year: b.date.slice(0, 4) === overview.today.slice(0, 4) ? undefined : 'numeric' })}<small>{span(b.begins, b.mins)}</small></span>
                <span className="record-made">{b.source === 'owner' ? 'Booked by you' : 'Website'}<small>{madeAt(b.created)}</small></span>
                <span className="record-sum"><b>{rupees(b.amount)}</b><small>{b.status === 'cancelled' ? 'Cancelled' : b.paid ? '✓ Paid' : 'To collect'}</small></span>
              </button>
              {b.status === 'confirmed' && !b.paid && <button type="button" className="button small quiet" aria-label={`Mark ${b.name}, ${rupees(b.amount)} as paid`} onClick={() => void act('/owner/paid', { ref: b.ref, paid: true }, `${b.name}: ${rupees(b.amount)} marked as paid.`)}>Mark as paid</button>}
            </li>
          ))}
        </ul>
      ) : <p className="empty pane">{found ? 'No booking matches that.' : filter === 'unpaid' ? 'Everything is paid. Nothing to chase.' : showcase ? 'No bookings yet. Press Add booking to make the first one.' : 'No bookings yet. A new one shows up here within ten seconds.'}</p>}
    </section>
  )
}
