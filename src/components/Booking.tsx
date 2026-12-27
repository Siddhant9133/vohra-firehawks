import { useEffect, useRef, useState, type FormEvent } from 'react'
import { allHours, clock, closesAt, formats, isWeekend, kindNames, lengthOf, longDate, mobile, momentOf, netMinutes, netPrice, opensAt, priceOf, rupees, timeOf, totalOf, venue, type Format, type Kind, type Range } from '../../shared/venue'
import { contact, showcase } from '../content/site'
import { ApiError, call, messageOf, type Booking as Booked } from '../lib/api'
import { dayName, span, type BookingState } from '../lib/useBooking'
import { Field } from './Field'
import { ManageBooking } from './ManageBooking'
import { Ticket } from './Ticket'

const kinds: Kind[] = ['turf', ...venue.nets.ids]
const { least, most, step } = venue.nets
const parts = [['Morning', 6, 12], ['Afternoon', 12, 17], ['Evening', 17, 21], ['Night', 21, 24]] as const

export function Booking({ booking }: { booking: BookingState }) {
  const { ready, failed, refresh, dates, date, hours, stateOf, left, pickDate, toggleHour, format, setFormat, kind, overs, choose, starts, start, pickStart } = booking
  const onNet = kind !== 'turf'
  const [done, setDone] = useState<Booked | null>(null)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const result = useRef<HTMLDivElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const [over, setOver] = useState<number | null>(null)
  const drag = useRef<{ from: number; moved: boolean } | null>(null)

  // With a mouse, a stretch of hours can be pulled out in one go
  useEffect(() => {
    const drop = () => setTimeout(() => { drag.current = null })
    addEventListener('pointerup', drop)
    return () => removeEventListener('pointerup', drop)
  }, [])
  const stretch = (hour: number) => {
    setOver(hour)
    const held = drag.current
    if (!held || (hour === held.from && !held.moved)) return
    held.moved = true
    const way = Math.sign(hour - held.from)
    const run: number[] = []
    for (let at = held.from; run.length < venue.maxHours && stateOf(date, at) === 'open'; at += way) {
      run.push(at)
      if (at === hour || way === 0) break
    }
    booking.pick(date, run.sort((a, b) => a - b))
    setErrors({})
  }

  useEffect(() => {
    if (!done) return
    // The ticket is much shorter than the calendar it replaces, so the page would end up further down
    result.current?.focus({ preventScroll: true })
    result.current?.scrollIntoView({ block: 'center' })
  }, [done])

  const shown = over ?? (onNet ? (start === null ? 18 : start / 60) : hours[0] ?? 18)
  const prices = allHours.map((hour) => priceOf(date, hour))
  const top = Math.max(...prices)

  // What is on the slip: a net for some overs, or the turf for some hours
  const mins = onNet ? netMinutes(overs) : hours.length * 60
  const begins = onNet ? start : hours.length ? hours[0] * 60 : null
  const price = onNet ? netPrice(overs) : totalOf(date, hours)
  const size = onNet ? `${overs} overs, ${lengthOf(mins)}` : `${hours.length} ${hours.length === 1 ? 'hour' : 'hours'}`

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>
    const players = Number(values.players)
    const wrong: Record<string, string> = {}
    if (begins === null) wrong.all = onNet ? 'Pick a start time first.' : 'Pick at least one hour first.'
    if (values.name.trim().length < 2) wrong.name = 'Enter your name.'
    if (!mobile(values.phone)) wrong.phone = 'Enter a 10-digit mobile number.'
    if (!Number.isInteger(players) || players < 1 || players > venue.maxPlayers) wrong.players = `Enter 1 to ${venue.maxPlayers}.`
    setErrors(wrong)
    const first = ['name', 'phone', 'players'].find((key) => wrong[key])
    if (first) (form.current?.elements.namedItem(first) as HTMLElement | null)?.focus()
    if (Object.keys(wrong).length) return

    setBusy(true)
    try {
      setDone(await call<Booked>('/bookings', onNet ? { ...values, players, date, net: kind, overs, begins } : { ...values, players, date, hours, format }))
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
          <p>{onNet ? 'Say how many overs you want. The net is yours for as long as they take, and the next player starts right after you.' : `From first light to midnight. Pick an hour, then carry on into the next ones to play longer, up to ${venue.maxHours} in a row.`}</p>
        </div>

        {showcase ? (
          <div className="soon pane">
            <h3>Online booking opens soon</h3>
            <p>{contact.phone ? 'Until then, call or message us and we will keep your hour.' : 'We are getting it ready. The prices are already here, and you can work out your share below.'}</p>
            {contact.phone && <a className="button" href={`https://wa.me/91${contact.phone}`} target="_blank" rel="noopener">Message on WhatsApp</a>}
            <a className={`button ${contact.phone ? 'quiet' : ''}`} href="#play">Work out the price</a>
          </div>
        ) : done ? (
          <div ref={result} tabIndex={-1} className="done">
            <Ticket booking={done} />
            <button type="button" className="button quiet" onClick={() => { setDone(null); booking.pick(date, []); choose(kind); pickStart(null) }}>Book another slot</button>
          </div>
        ) : (
          <div className="book-grid">
            <div className="book-pick pane">
              <div className="kinds" role="group" aria-label="What to book">
                {kinds.map((one) => (
                  <button key={one} type="button" aria-pressed={one === kind} onClick={() => { choose(one); setOver(null); setErrors({}) }}>
                    <b>{kindNames[one]}</b>
                    <span>{one === 'turf' ? 'By the hour, for a match' : `${least} overs ${rupees(netPrice(least))}`}</span>
                  </button>
                ))}
              </div>
              {onNet && (
                <div className="overs">
                  <h3 id="overs-title">How many overs?</h3>
                  <div className="chips" role="group" aria-labelledby="overs-title">
                    {[10, 20, 30].map((count) => <button key={count} type="button" aria-pressed={count === overs} onClick={() => choose(kind, count)}>{count}</button>)}
                  </div>
                  <div className="steps" role="group" aria-label="Another number of overs">
                    <button type="button" aria-label={`${step} overs less`} disabled={overs <= least} onClick={() => choose(kind, overs - step)}>−</button>
                    <span>{overs} overs</span>
                    <button type="button" aria-label={`${step} overs more`} disabled={overs >= most} onClick={() => choose(kind, overs + step)}>+</button>
                  </div>
                  <p aria-live="polite"><b>{rupees(price)}</b> for {lengthOf(mins)}</p>
                </div>
              )}
              <div className="days" role="group" aria-label="Day">
                {dates.map((day) => {
                  const free = left(day)
                  const over = onNet ? day === dates[0] && booking.now >= momentOf(day, closesAt - mins) : stateOf(day, allHours[allHours.length - 1]) === 'past'
                  return (
                    <button key={day} type="button" aria-pressed={day === date} onClick={() => pickDate(day)} aria-label={`${longDate(day)}, ${ready ? `${free} ${onNet ? 'start times' : 'hours'} free` : ''}`}>
                      <span>{dayName(day, dates).slice(0, dates.indexOf(day) < 2 ? 8 : 3)}</span>
                      <b>{Number(day.slice(8))}</b>
                      <small>{!ready ? '…' : free ? `${free} ${onNet ? 'times' : 'free'}` : over ? 'Over' : 'Full'}</small>
                    </button>
                  )
                })}
              </div>

              {failed && !ready ? (
                <div className="notice" role="alert">
                  <p>The free times could not load. Check your connection and try again.</p>
                  <button type="button" className="button small" onClick={() => void refresh()}>Try again</button>
                </div>
              ) : onNet ? (
                <>
                  <div className="slots" data-net aria-busy={!ready} onPointerLeave={() => setOver(null)}>
                    <Sky hour={shown} />
                    {parts.map(([name, from, to]) => {
                      const some = starts.filter((at) => at >= from * 60 && at < to * 60)
                      return (
                        <div key={name} className="slot-part" role="group" aria-label={name}>
                          <h3>{name}</h3>
                          <div>
                            {some.map((at) => (
                              <button key={at} type="button" className="slot" data-state="open" aria-pressed={at === start} aria-label={`${timeOf(at)} to ${timeOf(at + mins)}`} style={{ '--tall': 1 } as React.CSSProperties}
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
                  <Tape taken={booking.busyOn(kind)} mine={start === null ? null : [start, start + mins]} />
                </>
              ) : (
                <div className="slots" aria-busy={!ready} onPointerLeave={() => setOver(null)}>
                  <Sky hour={shown} />
                  {parts.map(([name, from, to]) => (
                    <div key={name} className="slot-part" role="group" aria-label={name}>
                      <h3>{name}</h3>
                      <div>
                        {allHours.filter((hour) => hour >= from && hour < to).map((hour) => {
                          const state = ready ? stateOf(date, hour) : 'past'
                          const on = hours.includes(hour)
                          return (
                            <button key={hour} type="button" className="slot" data-state={state} aria-pressed={on} disabled={state !== 'open'} style={{ '--tall': priceOf(date, hour) / top } as React.CSSProperties}
                              onPointerDown={(event) => { if (event.pointerType === 'mouse') drag.current = { from: hour, moved: false } }}
                              onPointerEnter={(event) => event.pointerType === 'mouse' && stretch(hour)}
                              onFocus={() => setOver(hour)} onBlur={() => setOver(null)}
                              onClick={() => { if (drag.current?.moved) return; toggleHour(hour); setErrors({}) }}>
                              <b>{clock(hour)}</b>
                              <span>{!ready ? '…' : state === 'taken' ? 'Booked' : state === 'past' ? 'Over' : on ? 'Yours' : rupees(priceOf(date, hour))}</span>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {ready && !onNet && allHours.every((hour) => stateOf(date, hour) === 'past') && <p className="day-over">This day is over. Pick another one above.</p>}
              <p className="fine">{onNet ? `${kindNames[kind]}, the same price every day. The time includes ${venue.nets.change} minutes to change over.` : `${isWeekend(date) ? 'Weekend' : 'Weekday'} prices, per hour for the whole turf and all its nets.`}</p>
            </div>
            {begins !== null && (
              <div className="picked">
                <p><b>{span(begins, mins)}</b><span>{dayName(date, dates)}, {rupees(price)}</span></p>
                <button type="button" className="button" onClick={() => form.current?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}>Continue</button>
              </div>
            )}

            <form ref={form} className="slip pane" onSubmit={submit} onChange={() => Object.keys(errors).length && setErrors({})} noValidate>
              <div className="slip-top">
                <p>{longDate(date)}</p>
                {onNet && <p>{kindNames[kind]}</p>}
                <strong>{begins !== null ? span(begins, mins) : onNet ? 'No time picked yet' : 'No hour picked yet'}</strong>
                <div><span>{onNet || begins !== null ? size : 'Pick one from the list'}</span><b>{onNet || begins !== null ? rupees(price) : '—'}</b></div>
              </div>
              <div className="slip-form">
                <div className="pair even">
                <Field label="Your name" name="name" autoComplete="name" maxLength={60} error={errors.name} />
                <Field label="Mobile number" name="phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={20} error={errors.phone} hint="You need it to find or cancel your booking." />
                </div>
                <div className={onNet ? 'pair' : 'pair three'}>
                <Field label="Team name" name="team" optional maxLength={60} />
                  {!onNet && <div className="field">
                    <label htmlFor="format">Playing</label>
                    <select id="format" value={format} onChange={(event) => setFormat(event.target.value as Format)}>
                      {formats.filter((name) => name !== 'Net practice').map((name) => <option key={name}>{name}</option>)}
                    </select>
                  </div>}
                  <Field key={onNet ? 'net' : 'turf'} label="Players" name="players" type="number" inputMode="numeric" min={1} max={venue.maxPlayers} defaultValue={onNet ? 1 : 12} error={errors.players} />
                </div>
                {errors.all && <p className="problem" role="alert">{errors.all}</p>}
                <button className="button wide" disabled={busy}>{busy ? 'Booking…' : begins !== null ? `Book for ${rupees(price)}` : 'Book'}</button>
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
