import { useEffect, useRef, useState, type FormEvent } from 'react'
import { showcase } from '../content/site'
import { PIECE, closesAt, kindFree, kindNames, lengthOf, longDate, netMinutes, netPrice, opensAt, overChoices, rupees, timeOf, venue, type Kind, type Net } from '../../shared/venue'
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
        {sheet.kind === 'new' ? <TakeTime start={sheet} made={rest.made} act={rest.act} done={() => show(null)} /> : <OneBooking key={sheet.booking.ref} booking={sheet.booking} show={show} {...rest} />}
      </div>
    </dialog>
  )
}

const { ids, least } = venue.nets
type Start = Extract<Sheet, { kind: 'new' }>

/** Free time goes to somebody, or off sale. */
function TakeTime({ start, made, act, done }: { start: Start; made: Props['made']; act: Act; done: () => void }) {
  const [closing, setClosing] = useState(false)
  return (
    <>
      <h2 id="sheet-title">{closing ? 'Close some time' : 'Book for someone'}</h2>
      <p className="fine">{closing ? 'For rain, repairs or a day off. Nobody can book it until you open it again.' : `For a walk-in or a phone call.${showcase ? '' : ' The time is taken off the website straight away.'}`}</p>
      <div className="switch" role="group" aria-label="What to do with the time">
        <button type="button" aria-pressed={!closing} onClick={() => setClosing(false)}>Book it</button>
        <button type="button" aria-pressed={closing} onClick={() => setClosing(true)}>Close it</button>
      </div>
      {closing ? <CloseTime start={start} act={act} done={done} /> : <NewBooking start={start} made={made} />}
    </>
  )
}

function CloseTime({ start, act, done }: { start: Start; act: Act; done: () => void }) {
  const [date, setDate] = useState(start.date)
  const [net, setNet] = useState<Kind>(start.net)
  const [from, setFrom] = useState(start.begins ?? opensAt)
  const [to, setTo] = useState(start.begins === null ? closesAt : Math.min(closesAt, start.begins + 60))
  const [busy, setBusy] = useState(false)
  // The half hours, and the time that was tapped
  const times = [...new Set([...Array.from({ length: (closesAt - opensAt) / 30 + 1 }, (_, i) => opensAt + i * 30), from, to])].sort((a, b) => a - b)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    if (await act('/owner/block', { date, net, begins: from, mins: to - from }, `${kindNames[net]}: ${span(from, to - from)} is closed.`)) done()
    else setBusy(false)
  }
  return (
    <form onSubmit={submit}>
      <Field label="Day" type="date" value={date} required onChange={(event) => event.target.value && setDate(event.target.value)} />
      <div className="field"><label htmlFor="close-net">Net</label><select id="close-net" value={net} onChange={(event) => setNet(event.target.value as Kind)}>{(['turf', ...ids] as Kind[]).map((one) => <option key={one} value={one}>{kindNames[one]}</option>)}</select></div>
      <div className="two">
        <div className="field"><label htmlFor="close-from">From</label><select id="close-from" value={from} onChange={(event) => { const next = Number(event.target.value); setFrom(next); if (to <= next) setTo(Math.min(closesAt, next + 60)) }}>{times.filter((at) => at < closesAt).map((at) => <option key={at} value={at}>{timeOf(at)}</option>)}</select></div>
        <div className="field"><label htmlFor="close-to">To</label><select id="close-to" value={to} onChange={(event) => setTo(Number(event.target.value))}>{times.filter((at) => at > from).map((at) => <option key={at} value={at}>{timeOf(at)}</option>)}</select></div>
      </div>
      <button className="button wide" disabled={busy}>Close {span(from, to - from)}</button>
    </form>
  )
}

function NewBooking({ start, made }: { start: Start; made: Props['made'] }) {
  const [date, setDate] = useState(start.date)
  const [net, setNet] = useState<Net>(start.net)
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
      if (!stale) setDay(answer)
    }).catch((problem) => { if (!stale) setErrors({ all: messageOf(problem) }) })
    return () => { stale = true }
  }, [date, round])

  const mins = netMinutes(overs)
  // Every five minutes at which these overs fit
  const busyNow = day && busyOf(day)
  const fits = !busyNow ? [] : Array.from({ length: (closesAt - opensAt - mins) / PIECE + 1 }, (_, i) => opensAt + i * PIECE).filter((at) => kindFree(busyNow, net, at, at + mins))
  const begins = picked !== null && fits.includes(picked) ? picked : null
  const usual = netPrice(overs)
  const amount = price ?? String(usual)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (begins === null) return setErrors({ time: 'Pick a start time.' })
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>
    setBusy(true)
    setErrors({})
    try {
      made(await call<Booking>('/owner/bookings', { ...values, players: Number(values.players), amount: amount.trim() ? Number(amount) : usual, date, net, paid, overs, begins }))
    } catch (problem) {
      const field = problem instanceof ApiError && problem.field
      setErrors({ [field || 'all']: messageOf(problem) })
      if (field === 'time') setRound((n) => n + 1)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <Field label="Day" type="date" value={date} required error={errors.date} onChange={(event) => { if (event.target.value) { setDate(event.target.value); setPrice(null); setErrors({}) } }} />
      <div className="field"><label htmlFor="sheet-net">Net</label><select id="sheet-net" value={net} onChange={(event) => { setNet(event.target.value as Net); setErrors({}) }}>{ids.map((one) => <option key={one} value={one}>{kindNames[one]}</option>)}</select></div>
      <div className="two">
        <div className="field"><label htmlFor="sheet-overs">Overs</label><select id="sheet-overs" value={overs} onChange={(event) => { setOvers(Number(event.target.value)); setPrice(null); setErrors({}) }}>{overChoices.map((count) => <option key={count} value={count}>{count} overs, {lengthOf(netMinutes(count))}</option>)}</select></div>
        <div className="field" data-wrong={errors.time ? '' : undefined}><label htmlFor="sheet-begins">Starts</label><select id="sheet-begins" value={begins ?? ''} onChange={(event) => { setPicked(Number(event.target.value)); setErrors({}) }}><option value="" disabled>{!day ? '…' : fits.length ? 'Pick a time' : 'No room left'}</option>{fits.map((at) => <option key={at} value={at}>{timeOf(at)}</option>)}</select>{errors.time && <p role="alert">{errors.time}</p>}</div>
      </div>
      <Field label="Name" name="name" autoComplete="off" maxLength={60} error={errors.name} />
      <Field label="Mobile number" name="phone" type="tel" inputMode="tel" autoComplete="off" optional error={errors.phone} hint="With a number you can send the details on WhatsApp." />
      <Field label="Players" name="players" type="number" inputMode="numeric" min={1} max={venue.maxPlayers} defaultValue={1} error={errors.players} />
      <Field label="Amount in ₹" type="number" inputMode="numeric" min={0} value={amount} error={errors.amount} hint={Number(amount) !== usual ? `The usual price is ${rupees(usual)}.` : 'Filled in from your prices. Change it for a discount.'} onFocus={(event) => event.target.select()} onChange={(event) => setPrice(event.target.value)} />
      <div className="switch" role="group" aria-label="Payment">
        <button type="button" aria-pressed={!paid} onClick={() => setPaid(false)}>Pays later</button>
        <button type="button" aria-pressed={paid} onClick={() => setPaid(true)}>Already paid</button>
      </div>
      {errors.all && <p className="problem" role="alert">{errors.all}</p>}
      <button className="button wide" disabled={busy}>{busy ? 'Booking…' : begins !== null ? `Book ${span(begins, mins)}` : 'Book'}</button>
    </form>
  )
}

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
