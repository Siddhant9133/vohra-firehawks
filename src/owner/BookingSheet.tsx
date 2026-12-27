import { useEffect, useRef, useState, type FormEvent } from 'react'
import { showcase } from '../content/site'
import { allHours, clock, formats, longDate, priceOf, rupees, totalOf, venue } from '../../shared/venue'
import { Field } from '../components/Field'
import { ApiError, call, messageOf, type Booking } from '../lib/api'
import { span } from '../lib/useBooking'
import { greet, madeAt, phoneText, type Act, type Day, type Sheet } from './shared'

type Props = { sheet: Sheet; show: (sheet: Sheet | null) => void; act: Act; made: (booking: Booking) => void; goToDay: (date: string) => void }

/** Slides in from the side, over whatever the owner was looking at. */
export function BookingSheet({ sheet, show, ...rest }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current!
    if (!element.open) element.showModal()
    return () => element.close()
  }, [])
  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="sheet-title" onCancel={(event) => { event.preventDefault(); show(null) }} onPointerDown={(event) => event.target === event.currentTarget && show(null)}>
      <div className="sheet-in">
        <button type="button" className="sheet-close" aria-label="Close" onClick={() => show(null)}>×</button>
        {sheet.kind === 'new' ? <NewBooking start={sheet} made={rest.made} /> : <OneBooking key={sheet.booking.ref} booking={sheet.booking} show={show} {...rest} />}
      </div>
    </dialog>
  )
}

function NewBooking({ start, made }: { start: { date: string; hours: number[] }; made: Props['made'] }) {
  const [date, setDate] = useState(start.date)
  const [hours, setHours] = useState(start.hours)
  const [day, setDay] = useState<Day | null>(null)
  const [price, setPrice] = useState<string | null>(null)
  const [paid, setPaid] = useState(false)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [round, setRound] = useState(0)

  useEffect(() => {
    let stale = false
    setDay(null)
    call<Day>(`/owner/day?date=${date}`).then((answer) => {
      if (stale) return
      setDay(answer)
      setHours((now) => (now.some((hour) => gone(answer, hour)) ? [] : now))
    }).catch((problem) => { if (!stale) setErrors({ all: messageOf(problem) }) })
    return () => { stale = true }
  }, [date, round])

  const toggle = (hour: number) => {
    setErrors({})
    setPrice(null)
    const [first, last] = [hours[0], hours.at(-1)!]
    if (hours.includes(hour)) setHours(hour === first ? hours.slice(1) : hours.filter((one) => one < hour))
    else if (hour === last + 1) setHours([...hours, hour])
    else if (hour === first - 1) setHours([hour, ...hours])
    else setHours([hour])
  }
  const usual = totalOf(date, hours)
  const amount = price ?? (hours.length ? String(usual) : '')

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!hours.length) return setErrors({ hours: 'Pick at least one hour.' })
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>
    setBusy(true)
    setErrors({})
    try {
      made(await call<Booking>('/owner/bookings', { ...values, players: Number(values.players), amount: amount.trim() ? Number(amount) : usual, date, hours, paid }))
    } catch (problem) {
      const field = problem instanceof ApiError && problem.field
      setErrors({ [field || 'all']: messageOf(problem) })
      if (field === 'hours') setRound((n) => n + 1)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <h2 id="sheet-title">Book for someone</h2>
      <p className="fine">For a walk-in or a phone call.{!showcase && ' The hour is taken off the website straight away.'}</p>
      <Field label="Day" type="date" value={date} required error={errors.date} onChange={(event) => { if (event.target.value) { setDate(event.target.value); setPrice(null); setErrors({}) } }} />
      <fieldset className="hours">
        <legend>Hours <span>{hours.length ? span(hours[0], hours.length) : 'Pick one or more in a row'}</span></legend>
        <div>
          {allHours.map((hour) => (
            <button key={hour} type="button" disabled={!day || gone(day, hour)} aria-pressed={hours.includes(hour)} aria-label={`${clock(hour)}, ${day && gone(day, hour) ? 'taken' : rupees(priceOf(date, hour))}`} onClick={() => toggle(hour)}>{clock(hour)}</button>
          ))}
        </div>
        {errors.hours && <p className="problem" role="alert">{errors.hours}</p>}
      </fieldset>
      <Field label="Name" name="name" autoComplete="off" maxLength={60} error={errors.name} />
      <Field label="Mobile number" name="phone" type="tel" inputMode="tel" autoComplete="off" optional error={errors.phone} hint="With a number you can send the details on WhatsApp." />
      <div className="two">
        <Field label="Players" name="players" type="number" inputMode="numeric" min={1} max={venue.maxPlayers} defaultValue={12} error={errors.players} />
        <div className="field"><label htmlFor="sheet-format">Playing</label><select id="sheet-format" name="format">{formats.map((format) => <option key={format}>{format}</option>)}</select></div>
      </div>
      <Field label="Amount in ₹" type="number" inputMode="numeric" min={0} value={amount} error={errors.amount} hint={hours.length && Number(amount) !== usual ? `The usual price is ${rupees(usual)}.` : 'Filled in from your prices. Change it for a discount.'} onFocus={(event) => event.target.select()} onChange={(event) => setPrice(event.target.value)} />
      <div className="switch" role="group" aria-label="Payment">
        <button type="button" aria-pressed={!paid} onClick={() => setPaid(false)}>Pays later</button>
        <button type="button" aria-pressed={paid} onClick={() => setPaid(true)}>Already paid</button>
      </div>
      {errors.all && <p className="problem" role="alert">{errors.all}</p>}
      <button className="button wide" disabled={busy}>{busy ? 'Booking…' : hours.length ? `Book ${span(hours[0], hours.length)}` : 'Book'}</button>
    </form>
  )
}
const gone = (day: Day, hour: number) => day.blocked.includes(hour) || day.bookings.some((b) => b.status === 'confirmed' && hour >= b.start && hour < b.start + b.hours)

function OneBooking({ booking, show, act, goToDay }: Omit<Props, 'sheet' | 'made'> & { booking: Booking }) {
  const [sure, setSure] = useState(false)
  const off = booking.status === 'cancelled'
  const pay = async (paid: boolean) => {
    if (await act('/owner/paid', { ref: booking.ref, paid }, paid ? `${rupees(booking.amount)} marked as paid.` : 'Marked as not paid.')) show({ kind: 'view', booking: { ...booking, paid: paid ? 1 : 0 } })
  }
  return (
    <div className="one">
      <p className="tag" data-kind={off ? 'off' : booking.paid ? 'paid' : 'due'}>{off ? 'Cancelled' : booking.paid ? '✓ Paid' : 'To collect'}</p>
      <h2 id="sheet-title">{booking.name}</h2>
      <p className="one-when">{longDate(booking.date)}<br /><b>{span(booking.start, booking.hours)}</b></p>
      <p className="one-sum">{rupees(booking.amount)}</p>
      {!off && <button type="button" className={`button wide ${booking.paid ? 'quiet' : ''}`} onClick={() => void pay(!booking.paid)}>{booking.paid ? 'Mark as not paid' : 'Mark as paid'}</button>}
      {booking.phone && <div className="two">
        <a className="button quiet" href={`tel:+91${booking.phone}`}>Call</a>
        {!off && <a className="button quiet" href={greet(booking)} target="_blank" rel="noreferrer">WhatsApp</a>}
      </div>}
      <dl>
        <div><dt>Mobile</dt><dd>{booking.phone ? phoneText(booking.phone) : 'Not given'}</dd></div>
        {booking.team && <div><dt>Team</dt><dd>{booking.team}</dd></div>}
        <div><dt>Playing</dt><dd>{booking.format}, {booking.players} players</dd></div>
        <div><dt>Reference</dt><dd>{booking.ref}</dd></div>
        <div><dt>Booked</dt><dd>{booking.source === 'owner' ? 'By you' : 'On the website'}, {madeAt(booking.created)}</dd></div>
      </dl>
      <button type="button" className="button wide quiet" onClick={() => goToDay(booking.date)}>See the whole day</button>
      {!off && (sure
        ? <div className="sure"><p>Cancel this booking? The hours go back on sale.</p><div className="two">
            <button type="button" className="button danger" onClick={() => void act('/owner/cancel', { ref: booking.ref }, 'Booking cancelled. The hours are free again.').then((done) => done && show(null))}>Yes, cancel it</button>
            <button type="button" className="button quiet" onClick={() => setSure(false)}>Keep it</button></div></div>
        : <button type="button" className="text-button" onClick={() => setSure(true)}>Cancel booking</button>)}
    </div>
  )
}
