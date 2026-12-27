import { longDate, rupees, startOf } from '../../shared/venue'
import { contact } from '../content/site'
import type { Booking } from '../lib/api'
import { span } from '../lib/useBooking'
import { Mark } from './Mark'

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, '')

function saveToCalendar(booking: Booking) {
  const from = startOf(booking.date, booking.start)
  const event = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Vohra Firehawks//Booking//EN', 'BEGIN:VEVENT', `UID:${booking.ref}@vohra-firehawks`,
    `DTSTAMP:${stamp(Date.now())}`, `DTSTART:${stamp(from)}`, `DTEND:${stamp(from + booking.hours * 3600_000)}`,
    'SUMMARY:Cricket at Vohra Firehawks', `DESCRIPTION:Booking ${booking.ref}`,
    ...(contact.address.length ? [`LOCATION:${contact.address.join('\\, ').replaceAll(/(?<!\\),/g, '\\,')}`] : []), 'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n')
  const url = URL.createObjectURL(new Blob([event], { type: 'text/calendar' }))
  Object.assign(document.createElement('a'), { href: url, download: `firehawks-${booking.ref}.ics` }).click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

export function Ticket({ booking }: { booking: Booking }) {
  const cancelled = booking.status === 'cancelled'
  const when = `${longDate(booking.date)}, ${span(booking.start, booking.hours)}`
  const share = `https://wa.me/?text=${encodeURIComponent(`We are playing at Vohra Firehawks.\n${when}${contact.mapsUrl ? `\n${contact.mapsUrl}` : ''}`)}`
  return (
    <article className="ticket" data-cancelled={cancelled || undefined}>
      <div className="ticket-main">
        <p className="ticket-state">{cancelled ? 'This booking is cancelled' : 'You are booked'}</p>
        <h3>{span(booking.start, booking.hours)}</h3>
        <p>{longDate(booking.date)}</p>
        <dl>
          <div><dt>Name</dt><dd>{booking.name}</dd></div>
          {booking.team && <div><dt>Team</dt><dd>{booking.team}</dd></div>}
          <div><dt>Playing</dt><dd>{booking.format}</dd></div>
          <div><dt>Players</dt><dd>{booking.players}</dd></div>
          <div><dt>{booking.paid ? 'Paid' : cancelled ? 'Amount' : 'Pay at the turf'}</dt><dd>{rupees(booking.amount)}</dd></div>
        </dl>
        {!cancelled && (
          <div className="ticket-actions">
            <button type="button" className="button small" onClick={() => saveToCalendar(booking)}>Add to calendar</button>
            <a className="button small quiet" href={share} target="_blank" rel="noopener">Tell the team on WhatsApp</a>
          </div>
        )}
      </div>
      <div className="ticket-stub">
        <Mark size={52} />
        <p>Booking reference<b>{booking.ref}</b></p>
        {!cancelled && <small>Take a screenshot. You need this and your mobile number to change anything.</small>}
      </div>
    </article>
  )
}
