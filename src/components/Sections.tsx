import { useMemo, useRef, useState } from 'react'
import { allHours, clock, isWeekend, lengthOf, netMinutes, netPrice, rupees, venue, type Format } from '../../shared/venue'
import net from '../assets/net.webp'
import { contact, online, plays, showcase } from '../content/site'
import { goTo, type BookingState } from '../lib/useBooking'
import { calm, useStage } from '../lib/useStage'
import type { Coin } from '../scene/coin'
import { Brand } from './Mark'

const rate = (weekend: boolean, hour: number) => (weekend ? venue.rates.weekend : venue.rates.weekday).findLast(({ from }) => hour >= from)!.price
const ON_FIELD = 14
/** Everyone who is not on the field waits along the net. */
const bench = (i: number): [number, number] => [28 + (i % 13) * 23.5, i < 13 ? 214 : 226]

/** Say how many you are, and see the game, the time it takes and what it costs each. */
export function Planner({ booking }: { booking: BookingState }) {
  const [people, setPeople] = useState(12)
  const [chosen, setChosen] = useState<Format | null>(null)
  const [longer, setLonger] = useState<number | null>(null)
  const [weekend, setWeekend] = useState(false)
  const [evening, setEvening] = useState(true)
  const fits: Format = people <= 6 ? 'Net practice' : people <= 16 ? 'Friendly match' : people <= 26 ? 'Tournament' : 'Office or party game'
  const play = plays.find(({ format }) => format === (chosen ?? fits))!
  const hours = longer ?? play.hours
  // A few people do not need the whole turf: a net, by overs
  const onNet = play.format === 'Net practice'
  const overs = longer ?? 20
  const { least, most, step } = venue.nets
  const total = onNet ? netPrice(overs) : rate(weekend, evening ? 19 : 9) * hours
  const each = Math.ceil(total / people)

  // Two batters and a bowler first, then the field, then the bench
  const dots = useMemo(() => {
    const spots = [...play.dots, [176, 24, 'field'], [176, 176, 'field'], [310, 70, 'field'], [310, 130, 'field']] as typeof play.dots
    const seen = new Set<string>()
    const real = spots.filter(([x, y]) => !seen.has(`${x},${y}`) && seen.add(`${x},${y}`))
    return Array.from({ length: 40 }, (_, i) => {
      if (i >= people) return { x: 170, y: 250, kind: 'none' }
      if (i < Math.min(real.length, ON_FIELD)) return { x: real[i][0], y: real[i][1], kind: real[i][2] }
      const [x, y] = bench(i - Math.min(real.length, ON_FIELD))
      return { x, y, kind: 'wait' }
    })
  }, [people, play])

  const book = () => {
    if (onNet) booking.choose(booking.kind === 'turf' ? venue.nets.ids[0] : booking.kind, overs)
    else { booking.choose('turf'); booking.setFormat(play.format) }
    goTo('book')
  }
  return (
    <section id="play" className="play" aria-labelledby="play-title">
      <div className="wrap">
        <div className="planner">
          <div className="planner-ask">
            <h2 id="play-title">How many of you are playing?</h2>
            <div className="count">
              <output htmlFor="people">{people}</output>
              <input id="people" type="range" min={2} max={venue.maxPlayers} value={people} aria-labelledby="play-title" style={{ '--at': (people - 2) / (venue.maxPlayers - 2) } as React.CSSProperties} onChange={(event) => { setPeople(Number(event.target.value)); setChosen(null); setLonger(null) }} />
            </div>
            <div className="chips" role="group" aria-label="Kind of game">
              {plays.map(({ format, label }) => <button key={format} type="button" aria-pressed={format === play.format} onClick={() => { setChosen(format); setLonger(null) }}>{label}</button>)}
            </div>
            <p className="planner-text" aria-live="polite">{play.text}</p>
          </div>
          <div className="planner-show">
          <figure className="plan">
            <svg viewBox="0 0 340 236" role="img" aria-label={`Where ${people} people stand: ${play.label}`}>
              <defs>
                <radialGradient id="plan-light" cx="50%" cy="50%" r="62%"><stop offset="0" stopColor="#246a42" /><stop offset="1" stopColor="#0b1c14" /></radialGradient>
                <pattern id="plan-mown" width="42" height="200" patternUnits="userSpaceOnUse"><path d="M0 0h21v200H0Z" fill="#fff" fillOpacity=".035" /></pattern>
              </defs>
              <rect x="4" y="4" width="332" height="192" rx="10" fill="url(#plan-light)" />
              <rect x="4" y="4" width="332" height="192" rx="10" fill="url(#plan-mown)" stroke="#fff" strokeOpacity=".28" strokeWidth=".8" strokeDasharray="1.5 1.5" />
              <rect x="14" y="14" width="312" height="172" rx="46" fill="none" stroke="#fff" strokeOpacity=".5" strokeWidth=".8" />
              <rect x="66" y="86" width="208" height="28" fill="#d6a468" fillOpacity=".5" />
              <path d="M82 86v28M94 86v28M258 86v28M246 86v28" stroke="#fff" strokeOpacity=".75" strokeWidth=".7" />
              <path d="M80 96v8M260 96v8" stroke="#ffd9a0" strokeWidth="1.8" />
              {dots.map(({ x, y, kind }, i) => <circle key={i} r="4.4" data-kind={kind} style={{ transform: `translate(${x}px, ${y}px)`, transitionDelay: `${(i % 14) * 18}ms` }} />)}
            </svg>
            <figcaption><span data-kind="bat">Batting</span><span data-kind="bowl">Bowling</span><span data-kind="field">Fielding</span><span data-kind="wait">Waiting, or on the PS</span></figcaption>
          </figure>
          <div className="bill">
            <p className="bill-each" aria-live="polite"><b key={each}>{rupees(each)}</b> each</p>
            <p className="bill-sum">{onNet ? `${rupees(total)} for one net, about ${lengthOf(netMinutes(overs))}` : `${rupees(total)} for the whole turf, ${hours} ${hours === 1 ? 'hour' : 'hours'}`}</p>
            <div className="bill-set">
              {onNet ? <div className="steps" role="group" aria-label="Overs">
                <button type="button" aria-label={`${step} overs less`} disabled={overs <= least} onClick={() => setLonger(overs - step)}>−</button>
                <span>{overs} overs</span>
                <button type="button" aria-label={`${step} overs more`} disabled={overs >= most} onClick={() => setLonger(overs + step)}>+</button>
              </div> : <>
              <div className="steps" role="group" aria-label="Hours">
                <button type="button" aria-label="One hour less" disabled={hours <= 1} onClick={() => setLonger(hours - 1)}>−</button>
                <span>{hours} {hours === 1 ? 'hour' : 'hours'}</span>
                <button type="button" aria-label="One hour more" disabled={hours >= venue.maxHours} onClick={() => setLonger(hours + 1)}>+</button>
              </div>
              <div className="switch" role="group" aria-label="Day"><button type="button" aria-pressed={!weekend} onClick={() => setWeekend(false)}>Mon to Fri</button><button type="button" aria-pressed={weekend} onClick={() => setWeekend(true)}>Weekend</button></div>
              <div className="switch" role="group" aria-label="Time"><button type="button" aria-pressed={!evening} onClick={() => setEvening(false)}>Day</button><button type="button" aria-pressed={evening} onClick={() => setEvening(true)}>Evening</button></div>
              </>}
            </div>
            <button type="button" className="button" onClick={book}>{onNet ? 'Find a net' : 'Find a slot'} for {people}</button>
          </div>
          </div>
        </div>
      </div>
    </section>
  )
}

export function GoodToKnow({ booking }: { booking: BookingState }) {
  const [weekend, setWeekend] = useState(() => isWeekend(booking.date))
  const [open, setOpen] = useState(0)
  const [hour, setHour] = useState(19)
  const top = Math.max(...[...venue.rates.weekday, ...venue.rates.weekend].map(({ price }) => price))
  const answers = [
    ['How do I pay?', 'At the turf, before you play. You do not pay anything online when you book.'],
    ['How long do the nets take?', `Ten overs keep a net for ${lengthOf(netMinutes(10))} and twenty for ${lengthOf(netMinutes(20))}, with a few minutes to change over. The next player starts right after you, so nobody waits for the hour.`],
    ['Can I cancel?', `Yes. Cancel online for free until ${venue.cancelHours} hours before your start, using your booking reference and mobile number. The slot opens up for another team straight away.`],
    ['How far ahead can I book?', `Up to ${venue.daysAhead} days ahead: the whole turf for up to ${venue.maxHours} hours in a row, or a net for up to ${venue.nets.most} overs. For anything longer, make a second booking next to the first.`],
    ['Does the price change with the number of players?', 'No. A match pays for the whole turf, so it is the same for six players or sixteen. A net pays for its overs.'],
    ['When should we arrive?', 'Ten minutes early is enough to pad up and pick sides. Please finish on time, so the next team starts on time too.'],
    ['What should we wear?', 'Turf shoes or any flat-soled sports shoes. Metal spikes tear the surface, so please leave those at home.'],
  ]
  return (
    <section id="know" className="know" aria-labelledby="know-title">
      <div className="wrap">
        <div className="rates">
          <div className="rates-head">
            <h2 id="know-title">One price for the whole turf</h2>
            <div className="switch" role="group" aria-label="Day"><button type="button" aria-pressed={!weekend} onClick={() => setWeekend(false)}>Mon to Fri</button><button type="button" aria-pressed={weekend} onClick={() => setWeekend(true)}>Sat and Sun</button></div>
          </div>
          <p className="rates-now" aria-hidden="true"><b>{rupees(rate(weekend, hour))}</b> an hour at {clock(hour)}</p>
          <p className="rates-nets">Only practising? A net is {rupees(netPrice(10))} for 10 overs and {rupees(netPrice(20))} for 20, at any time of the day.</p>
          <div className="bars" aria-hidden="true">
            {allHours.map((at) => <span key={at} data-on={at === hour || undefined} data-dear={rate(weekend, at) > Math.min(...allHours.map((one) => rate(weekend, one))) || undefined} style={{ '--tall': rate(weekend, at) / top, transitionDelay: `${(at - 6) * 14}ms` } as React.CSSProperties} onPointerEnter={() => setHour(at)} onPointerDown={() => setHour(at)}><i /><small>{at % 3 === 0 ? clock(at) : ''}</small></span>)}
          </div>
          <table className="sr">
            <caption>Price per hour, for the whole turf</caption>
            <thead><tr><th scope="col">Starts</th><th scope="col">Mon to Fri</th><th scope="col">Sat and Sun</th></tr></thead>
            <tbody>{venue.rates.weekday.map(({ from, price }, i) => <tr key={from}><th scope="row">{clock(from)} to {clock(venue.rates.weekday[i + 1]?.from ?? venue.closes)}</th><td>{rupees(price)}</td><td>{rupees(venue.rates.weekend[i].price)}</td></tr>)}</tbody>
          </table>
        </div>
        <div className="faq">
          <h3>Asked before every first game</h3>
          <ul>
            {answers.map(([question, answer], i) => (
              <li key={question} data-open={i === open || undefined}>
                <button type="button" aria-expanded={i === open} aria-controls={`answer-${i}`} onClick={() => setOpen(i === open ? -1 : i)}>{question}</button>
                <div id={`answer-${i}`} inert={i !== open}><p>{answer}</p></div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}

export function Visit() {
  const { phone, address, mapsUrl, instagram } = contact
  const [call, setCall] = useState<'heads' | 'tails' | null>(null)
  const [up, setUp] = useState<'heads' | 'tails' | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const { stage, live } = useStage<Coin>(canvas, async (element) => {
    await document.fonts.load("700 64px 'Archivo Variable'")
    return (await import('../scene/coin')).createCoin(element, calm())
  })
  const toss = (side: 'heads' | 'tails') => {
    setCall(side)
    setUp(null)
    stage.current?.flip((heads) => setUp(heads ? 'heads' : 'tails'))
  }
  return (
    <section id="visit" className="visit" aria-labelledby="visit-title" onPointerMove={(event) => event.pointerType === 'mouse' && stage.current?.point((event.clientX / innerWidth) * 2 - 1, 1 - (event.clientY / innerHeight) * 2)}>
      <img className="visit-net" src={net} alt="" width="960" height="1200" loading="lazy" />
      <div className="wrap">
        <div className="toss">
          <div>
            <h2 id="visit-title">See you at the toss</h2>
            <p className="toss-say" aria-live="polite">{up ? (up === call ? `${up === 'heads' ? 'Heads' : 'Tails'} it is. You won the toss, so you choose.` : `It is ${up}. The other captain chooses.`) : call ? 'Up it goes…' : 'Your call, captain.'}</p>
            <div className="toss-keys">
              <button type="button" className="button" disabled={!live || (call !== null && up === null)} onClick={() => toss('heads')}>Heads</button>
              <button type="button" className="button quiet" disabled={!live || (call !== null && up === null)} onClick={() => toss('tails')}>Tails</button>
            </div>
          </div>
          <canvas ref={canvas} data-live={live || undefined} aria-hidden="true" />
        </div>
        <dl className="find">
          <div><dt>Open</dt><dd>Every day<br />{clock(venue.opens)} to {clock(venue.closes)}</dd></div>
          <div><dt>Address</dt><dd>{address.length ? address.map((line) => <span key={line}>{line}<br /></span>) : 'Coming soon'}{mapsUrl && <a href={mapsUrl} target="_blank" rel="noopener">Open in Google Maps</a>}</dd></div>
          <div><dt>Call or WhatsApp</dt><dd>{phone ? <><a href={`tel:+91${phone}`}>+91 {phone.slice(0, 5)} {phone.slice(5)}</a><br /><a href={`https://wa.me/91${phone}`} target="_blank" rel="noopener">Message on WhatsApp</a></> : 'Coming soon'}</dd></div>
          <div><a className="button" href="#book">Book a slot</a></div>
        </dl>
        <footer>
          <Brand />
          <nav aria-label="Footer">
            <a href="#turf">The turf</a><a href="#lounge">PS lounge</a><a href="#nets">The nets</a><a href="#play">Plan a game</a><a href="#know">Prices</a>
            {instagram && <a href={`https://www.instagram.com/${instagram}/`} target="_blank" rel="noopener">Instagram</a>}
            {!showcase && <a href={`${import.meta.env.BASE_URL}admin${online ? '/' : ''}`}>Owner sign in</a>}
          </nav>
          <small>© {new Date().getFullYear()} Vohra Firehawks</small>
        </footer>
      </div>
    </section>
  )
}
