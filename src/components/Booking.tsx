import { useEffect, useRef, useState, type FormEvent } from 'react'
import { clock, closesAt, kindNames, lengthOf, longDate, mobile, momentOf, netMinutes, netPrice, opensAt, rupees, timeOf, venue, type Range } from '../../shared/venue'
import { contact, netWords, showcase } from '../content/site'
import { ApiError, call, messageOf, type Booking as Booked } from '../lib/api'
import { dayName, span, type BookingState } from '../lib/useBooking'
import { Field } from './Field'
import { ManageBooking } from './ManageBooking'
import { Ticket } from './Ticket'

const { ids, least, most, step } = venue.nets
const parts = [['Morning', 6, 12], ['Afternoon', 12, 17], ['Evening', 17, 21], ['Night', 21, 24]] as const

export function Booking({ booking }: { booking: BookingState }) {
  const { ready, failed, refresh, dates, date, left, pickDate, net, overs, choose, starts, start, pickStart } = booking
  const [done, setDone] = useState<Booked | null>(null)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const result = useRef<HTMLDivElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const [over, setOver] = useState<number | null>(null)

  useEffect(() => {
    if (!done) return
    // The ticket is much shorter than the calendar it replaces, so the page would end up further down
    result.current?.focus({ preventScroll: true })
    result.current?.scrollIntoView({ block: 'center' })
  }, [done])

  const shown = over ?? (start === null ? 18 : start / 60)
  const mins = netMinutes(overs)
  const price = netPrice(overs)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>
    const players = Number(values.players)
    const wrong: Record<string, string> = {}
    if (start === null) wrong.all = 'Pick a start time first.'
    if (values.name.trim().length < 2) wrong.name = 'Enter your name.'
    if (!mobile(values.phone)) wrong.phone = 'Enter a 10-digit mobile number.'
    if (!Number.isInteger(players) || players < 1 || players > venue.maxPlayers) wrong.players = `Enter 1 to ${venue.maxPlayers}.`
    setErrors(wrong)
    const first = ['name', 'phone', 'players'].find((key) => wrong[key])
    if (first) (form.current?.elements.namedItem(first) as HTMLElement | null)?.focus()
    if (Object.keys(wrong).length) return

    setBusy(true)
    try {
      setDone(await call<Booked>('/bookings', { ...values, players, date, net, overs, begins: start }))
    } catch (error) {
      const field = error instanceof ApiError ? error.field : undefined
      setErrors({ [field && ['name', 'phone', 'players'].includes(field) ? field : 'all']: messageOf(error) })
    } finally {
      setBusy(false)
      void refresh()
    }
  }

  return (
    <section id="book" className="book" aria-labelledby="book-title">
      <div className="wrap">
        <div className="head">
          <h2 id="book-title">Book your slot</h2>
          <p>Say how many overs you want. The net is yours for as long as they take, and the next player starts right after you.</p>
        </div>

        {showcase ? (
          <div className="soon pane">
            <h3>Online booking opens soon</h3>
            <p>{contact.phone ? 'Until then, call or message us and we will keep your time.' : 'We are getting it ready. The prices are already here, and you can work out your share below.'}</p>
            {contact.phone && <a className="button" href={`https://wa.me/91${contact.phone}`} target="_blank" rel="noopener">Message on WhatsApp</a>}
            <a className={`button ${contact.phone ? 'quiet' : ''}`} href="#play">Work out the price</a>
          </div>
        ) : done ? (
          <div ref={result} tabIndex={-1} className="done">
            <Ticket booking={done} />
            <button type="button" className="button quiet" onClick={() => { setDone(null); pickStart(null) }}>Book another slot</button>
          </div>
        ) : (
          <div className="book-grid">
            <div className="book-pick pane">
              <div className="kinds" role="group" aria-label="Net">
                {ids.map((one) => (
                  <button key={one} type="button" aria-pressed={one === net} onClick={() => { choose(one); setOver(null); setErrors({}) }}>
                    <b>{kindNames[one]}</b>
                    <span>{netWords[one].short}</span>
                  </button>
                ))}
              </div>
              <div className="overs">
                <h3 id="overs-title">How many overs?</h3>
                <div className="chips" role="group" aria-labelledby="overs-title">
                  {[10, 20, 30].map((count) => <button key={count} type="button" aria-pressed={count === overs} onClick={() => choose(net, count)}>{count}</button>)}
                </div>
                <div className="steps" role="group" aria-label="Another number of overs">
                  <button type="button" aria-label={`${step} overs less`} disabled={overs <= least} onClick={() => choose(net, overs - step)}>−</button>
                  <span>{overs} overs</span>
                  <button type="button" aria-label={`${step} overs more`} disabled={overs >= most} onClick={() => choose(net, overs + step)}>+</button>
                </div>
                <p aria-live="polite"><b>{rupees(price)}</b> for {lengthOf(mins)}</p>
              </div>
              <div className="days" role="group" aria-label="Day">
                {dates.map((day) => {
                  const free = left(day)
                  const over = day === dates[0] && booking.now >= momentOf(day, closesAt - mins)
                  return (
                    <button key={day} type="button" aria-pressed={day === date} onClick={() => pickDate(day)} aria-label={`${longDate(day)}, ${ready ? `${free} start times free` : ''}`}>
                      <span>{dayName(day, dates).slice(0, dates.indexOf(day) < 2 ? 8 : 3)}</span>
                      <b>{Number(day.slice(8))}</b>
                      <small>{!ready ? '…' : free ? `${free} times` : over ? 'Over' : 'Full'}</small>
                    </button>
                  )
                })}
              </div>

              {failed && !ready ? (
                <div className="notice" role="alert">
                  <p>The free times could not load. Check your connection and try again.</p>
                  <button type="button" className="button small" onClick={() => void refresh()}>Try again</button>
                </div>
              ) : (
                <>
                  <div className="slots" aria-busy={!ready} onPointerLeave={() => setOver(null)}>
                    <Sky hour={shown} />
                    {parts.map(([name, from, to]) => {
                      const some = starts.filter((at) => at >= from * 60 && at < to * 60)
                      return (
                        <div key={name} className="slot-part" role="group" aria-label={name}>
                          <h3>{name}</h3>
                          <div>
                            {some.map((at) => (
                              <button key={at} type="button" className="slot" aria-pressed={at === start} aria-label={`${timeOf(at)} to ${timeOf(at + mins)}`}
                                onPointerEnter={(event) => event.pointerType === 'mouse' && setOver(at / 60)} onFocus={() => setOver(at / 60)} onBlur={() => setOver(null)} onClick={() => { pickStart(at === start ? null : at); setErrors({}) }}>
                                <b>{timeOf(at)}</b>
                                <span>to {timeOf(at + mins)}</span>
                              </button>
                            ))}
                            {ready && !some.length && <p>Nothing left</p>}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                  <Tape taken={booking.taken} mine={start === null ? null : [start, start + mins]} />
                </>
              )}
              {ready && !starts.length && <p className="day-over">{date === dates[0] && booking.now >= momentOf(date, closesAt - mins) ? 'This day is over. Pick another one above.' : `No room for ${overs} overs on this day. Try fewer overs, another net or another day.`}</p>}
              <p className="fine">The same price every day. The time includes {venue.nets.change} minutes to change over.</p>
            </div>
            {start !== null && (
              <div className="picked">
                <p><b>{span(start, mins)}</b><span>{dayName(date, dates)}, {rupees(price)}</span></p>
                <button type="button" className="button" onClick={() => form.current?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}>Continue</button>
              </div>
            )}

            <form ref={form} className="slip pane" onSubmit={submit} onChange={() => Object.keys(errors).length && setErrors({})} noValidate>
              <div className="slip-top">
                <p>{longDate(date)}</p>
                <p>{kindNames[net]}</p>
                <strong>{start !== null ? span(start, mins) : 'No time picked yet'}</strong>
                <div><span>{overs} overs, {lengthOf(mins)}</span><b>{rupees(price)}</b></div>
              </div>
              <div className="slip-form">
                <div className="pair even">
                <Field label="Your name" name="name" autoComplete="name" maxLength={60} error={errors.name} />
                <Field label="Mobile number" name="phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={20} error={errors.phone} hint="You need it to find or cancel your booking." />
                </div>
                <div className="pair">
                <Field label="Team name" name="team" optional maxLength={60} />
                  <Field label="Players" name="players" type="number" inputMode="numeric" min={1} max={venue.maxPlayers} defaultValue={1} error={errors.players} />
                </div>
                {errors.all && <p className="problem" role="alert">{errors.all}</p>}
                <button className="button wide" disabled={busy}>{busy ? 'Booking…' : start !== null ? `Book for ${rupees(price)}` : 'Book'}</button>
                <p className="fine">Pay at the turf. Free cancelling until {venue.cancelHours} hours before you start.</p>
              </div>
            </form>
          </div>
        )}
        {!showcase && <ManageBooking onChange={() => void refresh()} />}
      </div>
    </section>
  )
}

/** One net from opening to closing: what is gone, and where the picked time fits in. */
function Tape({ taken, mine }: { taken: Range[]; mine: Range | null }) {
  const place = ([from, to]: Range) => ({ left: `${((from - opensAt) / (closesAt - opensAt)) * 100}%`, width: `${((to - from) / (closesAt - opensAt)) * 100}%` })
  return (
    <div className="tape" role="img" aria-label={taken.length ? `Booked: ${taken.map(([from, to]) => `${timeOf(from)} to ${timeOf(to)}`).join(', ')}` : 'Nothing is booked on this net yet'}>
      <div>{taken.map((range) => <i key={range[0]} style={place(range)} />)}{mine && <i data-mine style={place(mine)} />}</div>
      {[6, 9, 12, 15, 18, 21, 24].map((hour) => <small key={hour}>{clock(hour)}</small>)}
    </div>
  )
}

/** The day over the ground: the sun crosses, sets, and the floodlights take over. */
function Sky({ hour }: { hour: number }) {
  const way = (hour + 0.5 - 6) / 12
  const night = hour >= 18
  const at = night ? (hour + 0.5 - 18) / 7 : way
  const x = night ? 58 + at * 34 : 4 + way * 70
  return (
    <div className="sky" data-part={hour < 8 ? 'dawn' : hour < 16 ? 'day' : hour < 18 ? 'gold' : hour < 20 ? 'dusk' : 'night'} aria-hidden="true">
      <i className="sky-orb" data-moon={night || undefined} style={{ left: `${x}%`, top: `${78 - Math.sin(Math.min(1, at) * Math.PI) * 58}%` }} />
      <svg viewBox="0 0 1200 120" preserveAspectRatio="xMidYMax slice">
        <path className="sky-town" d="M0 120V86h60V70h48v22h70V60h36v32h90V78h54v14h120V66h30v26h110V74h70v18h96V58h44v34h84V76h60v16h70V64h40v28h118V120Z" />
        {[250, 460, 740, 950].map((x) => <g key={x} className="sky-lamp"><path d={`M${x} 120V26`} /><path d={`M${x - 20} 24h40M${x - 16} 16h32`} /><circle cx={x} cy="20" r="54" /></g>)}
      </svg>
      <b>{timeOf(hour * 60)}</b>
    </div>
  )
}
