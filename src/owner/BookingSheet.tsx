import { useEffect, useRef, useState, type FormEvent } from 'react'
import { showcase } from '../content/site'
import { PIECE, allHours, clock, closesAt, formats, kindFree, kindNames, lengthOf, longDate, netMinutes, netPrice, opensAt, priceOf, rupees, timeOf, totalOf, venue, type Kind } from '../../shared/venue'
import { Field } from '../components/Field'
import { ApiError, call, messageOf, type Booking } from '../lib/api'
import { span } from '../lib/useBooking'
import { busyOf, greet, madeAt, phoneText, whatOf, type Act, type Day, type Sheet } from './shared'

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
        {sheet.kind === 'new' ? <NewBooking start={sheet} made={rest.made} act={rest.act} done={() => show(null)} /> : <OneBooking key={sheet.booking.ref} booking={sheet.booking} show={show} {...rest} />}
      </div>
    </dialog>
  )
}

const { ids, least, most, step } = venue.nets
const overChoices = Array.from({ length: (most - least) / step + 1 }, (_, i) => least + i * step)

function NewBooking({ start, made, act, done }: { start: Extract<Sheet, { kind: 'new' }>; made: Props['made']; act: Act; done: () => void }) {
  const [date, setDate] = useState(start.date)
  const [net, setNet] = useState<Kind>(start.net)
  const [hours, setHours] = useState(start.net === 'turf' && start.begins !== null ? [Math.floor(start.begins / 60)] : [])
  const [overs, setOvers] = useState<number>(least)
  const [picked, setPicked] = useState(start.begins)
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
  const turf = net === 'turf'
  const mins = turf ? hours.length * 60 : netMinutes(overs)
  // Every five minutes at which these overs fit
  const busyNow = day && busyOf(day)
  const fits = turf || !busyNow ? [] : Array.from({ length: (closesAt - opensAt - mins) / PIECE + 1 }, (_, i) => opensAt + i * PIECE).filter((at) => kindFree(busyNow, net, at, at + mins))
  const begins = turf ? (hours.length ? hours[0] * 60 : null) : picked !== null && fits.includes(picked) ? picked : null
  const usual = turf ? totalOf(date, hours) : netPrice(overs)
  const amount = price ?? (begins !== null || !turf ? String(usual) : '')

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (begins === null) return setErrors({ time: turf ? 'Pick at least one hour.' : 'Pick a start time.' })
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>
    setBusy(true)
    setErrors({})
    try {
      made(await call<Booking>('/owner/bookings', { ...values, players: Number(values.players), amount: amount.trim() ? Number(amount) : usual, date, net, paid, ...(turf ? { hours } : { overs, begins }) }))
    } catch (problem) {
      const field = problem instanceof ApiError && problem.field
      setErrors({ [field || 'all']: messageOf(problem) })
      if (field === 'time') setRound((n) => n + 1)
      setBusy(false)
    }
  }

  const close = async () => {
    if (begins === null) return setErrors({ time: 'Pick the time to close.' })
    if (await act('/owner/block', { date, net, begins, mins }, `${kindNames[net]}: ${span(begins, mins)} is closed.`)) done()
    else setRound((n) => n + 1)
  }

  return (
    <form onSubmit={submit} noValidate>
      <h2 id="sheet-title">Book for someone</h2>
      <p className="fine">For a walk-in or a phone call.{!showcase && ' The time is taken off the website straight away.'}</p>
      <Field label="Day" type="date" value={date} required error={errors.date} onChange={(event) => { if (event.target.value) { setDate(event.target.value); setPrice(null); setErrors({}) } }} />
      <div className="field"><label htmlFor="sheet-net">What</label><select id="sheet-net" value={net} onChange={(event) => { setNet(event.target.value as Kind); setPrice(null); setErrors({}) }}>{(['turf', ...ids] as Kind[]).map((one) => <option key={one} value={one}>{kindNames[one]}</option>)}</select></div>
      {!turf && (
        <div className="two">
          <div className="field"><label htmlFor="sheet-overs">Overs</label><select id="sheet-overs" value={overs} onChange={(event) => { setOvers(Number(event.target.value)); setPrice(null); setErrors({}) }}>{overChoices.map((count) => <option key={count} value={count}>{count} overs, {lengthOf(netMinutes(count))}</option>)}</select></div>
          <div className="field" data-wrong={errors.time ? '' : undefined}><label htmlFor="sheet-begins">Starts</label><select id="sheet-begins" value={begins ?? ''} onChange={(event) => { setPicked(Number(event.target.value)); setErrors({}) }}><option value="" disabled>{!day ? '…' : fits.length ? 'Pick a time' : 'No room left'}</option>{fits.map((at) => <option key={at} value={at}>{timeOf(at)}</option>)}</select>{errors.time && <p role="alert">{errors.time}</p>}</div>
        </div>
      )}
      {turf && <fieldset className="hours">
        <legend>Hours <span>{begins !== null ? span(begins, mins) : 'Pick one or more in a row'}</span></legend>
        <div>
          {allHours.map((hour) => (
            <button key={hour} type="button" disabled={!day || gone(day, hour)} aria-pressed={hours.includes(hour)} aria-label={`${clock(hour)}, ${day && gone(day, hour) ? 'taken' : rupees(priceOf(date, hour))}`} onClick={() => toggle(hour)}>{clock(hour)}</button>
          ))}
        </div>
        {errors.time && <p className="problem" role="alert">{errors.time}</p>}
      </fieldset>}
      <Field label="Name" name="name" autoComplete="off" maxLength={60} error={errors.name} />
      <Field label="Mobile number" name="phone" type="tel" inputMode="tel" autoComplete="off" optional error={errors.phone} hint="With a number you can send the details on WhatsApp." />
      <div className="two">
        <Field key={turf ? 'turf' : 'net'} label="Players" name="players" type="number" inputMode="numeric" min={1} max={venue.maxPlayers} defaultValue={turf ? 12 : 1} error={errors.players} />
        {turf && <div className="field"><label htmlFor="sheet-format">Playing</label><select id="sheet-format" name="format">{formats.map((format) => <option key={format}>{format}</option>)}</select></div>}
      </div>
      <Field label="Amount in ₹" type="number" inputMode="numeric" min={0} value={amount} error={errors.amount} hint={begins !== null && Number(amount) !== usual ? `The usual price is ${rupees(usual)}.` : 'Filled in from your prices. Change it for a discount.'} onFocus={(event) => event.target.select()} onChange={(event) => setPrice(event.target.value)} />
      <div className="switch" role="group" aria-label="Payment">
        <button type="button" aria-pressed={!paid} onClick={() => setPaid(false)}>Pays later</button>
        <button type="button" aria-pressed={paid} onClick={() => setPaid(true)}>Already paid</button>
      </div>
      {errors.all && <p className="problem" role="alert">{errors.all}</p>}
      <button className="button wide" disabled={busy}>{busy ? 'Booking…' : begins !== null ? `Book ${span(begins, mins)}` : 'Book'}</button>
      <button type="button" className="text-button" onClick={() => void close()}>Close this time instead</button>
    </form>
  )
}
const gone = (day: Day, hour: number) => !kindFree(busyOf(day), 'turf', hour * 60, hour * 60 + 60)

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
      <p className="one-when">{longDate(booking.date)}<br /><b>{span(booking.begins, booking.mins)}</b></p>
      <p className="one-sum">{rupees(booking.amount)}</p>
      {!off && <button type="button" className={`button wide ${booking.paid ? 'quiet' : ''}`} onClick={() => void pay(!booking.paid)}>{booking.paid ? 'Mark as not paid' : 'Mark as paid'}</button>}
      {booking.phone && <div className="two">
        <a className="button quiet" href={`tel:+91${booking.phone}`}>Call</a>
        {!off && <a className="button quiet" href={greet(booking)} target="_blank" rel="noreferrer">WhatsApp</a>}
      </div>}
      <dl>
        <div><dt>Mobile</dt><dd>{booking.phone ? phoneText(booking.phone) : 'Not given'}</dd></div>
        {booking.team && <div><dt>Team</dt><dd>{booking.team}</dd></div>}
        <div><dt>Playing</dt><dd>{whatOf(booking)}</dd></div>
        <div><dt>Players</dt><dd>{booking.players}</dd></div>
        <div><dt>Reference</dt><dd>{booking.ref}</dd></div>
        <div><dt>Booked</dt><dd>{booking.source === 'owner' ? 'By you' : 'On the website'}, {madeAt(booking.created)}</dd></div>
      </dl>
      <button type="button" className="button wide quiet" onClick={() => goToDay(booking.date)}>See the whole day</button>
      {!off && (sure
        ? <div className="sure"><p>Cancel this booking? The time goes back on sale.</p><div className="two">
            <button type="button" className="button danger" onClick={() => void act('/owner/cancel', { ref: booking.ref }, 'Booking cancelled. The time is free again.').then((done) => done && show(null))}>Yes, cancel it</button>
            <button type="button" className="button quiet" onClick={() => setSure(false)}>Keep it</button></div></div>
        : <button type="button" className="text-button" onClick={() => setSure(true)}>Cancel booking</button>)}
    </div>
  )
}
