import { useState, type FormEvent } from 'react'
import { venue } from '../../shared/venue'
import { call, messageOf, type Booking } from '../lib/api'
import { Field } from './Field'
import { Ticket } from './Ticket'

export function ManageBooking({ onChange }: { onChange: () => void }) {
  const [booking, setBooking] = useState<Booking | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)

  const ask = async (path: string, body: unknown) => {
    setBusy(true)
    setError('')
    try {
      setBooking(await call<Booking>(path, body))
      setSure(false)
      return true
    } catch (problem) {
      setError(messageOf(problem))
      return false
    } finally {
      setBusy(false)
    }
  }
  const find = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setBooking(null)
    void ask('/bookings/find', Object.fromEntries(new FormData(event.currentTarget)))
  }
  const cancel = async () => {
    if (booking && (await ask('/bookings/cancel', { ref: booking.ref, phone: booking.phone }))) onChange()
  }

  return (
    <details className="manage">
      <summary>Already booked? Find or cancel your booking</summary>
      <form onSubmit={find}>
        <Field label="Booking reference" name="ref" placeholder="VF-" autoCapitalize="characters" autoComplete="off" maxLength={12} required />
        <Field label="Mobile number" name="phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={20} required />
        <button className="button" disabled={busy}>Find booking</button>
      </form>
      <div aria-live="polite">
        {error && <p className="problem">{error}</p>}
        {booking && <Ticket booking={booking} />}
        {booking?.status === 'confirmed' && (booking.canCancel ? (
          sure ? (
            <div className="sure">
              <p>Cancel this booking? The slot goes back on sale straight away.</p>
              <button type="button" className="button small danger" disabled={busy} onClick={() => void cancel()}>Yes, cancel it</button>
              <button type="button" className="button small quiet" onClick={() => setSure(false)}>Keep it</button>
            </div>
          ) : <button type="button" className="button small quiet" onClick={() => setSure(true)}>Cancel this booking</button>
        ) : <p className="fine">Online cancelling closes {venue.cancelHours} hours before the start.</p>)}
      </div>
    </details>
  )
}
