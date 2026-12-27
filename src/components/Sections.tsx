import { useRef, useState } from 'react'
import { clock, kindNames, lengthOf, netMinutes, netPrice, overChoices, rupees, venue, type Net } from '../../shared/venue'
import net from '../assets/net.webp'
import { contact, netWords, online, showcase } from '../content/site'
import { goTo, type BookingState } from '../lib/useBooking'
import { calm, useStage } from '../lib/useStage'
import type { Coin } from '../scene/coin'
import { Brand } from './Mark'

const { ids, least, most, step } = venue.nets
/** Where the middle of each net is, on the plan of 340 by 200. */
const lanes: Record<Net, number> = { arm: 36, machine: 100, bowl: 164 }

/** Say how many you are and how many overs you want, and see the net, the time it takes and what it costs each. */
export function Planner({ booking }: { booking: BookingState }) {
  const [people, setPeople] = useState(4)
  const [net, setNet] = useState<Net>(ids[0])
  const [overs, setOvers] = useState(20)
  const total = netPrice(overs)
  const each = Math.ceil(total / people)
  const byHand = net === 'bowl'

  // One bats, one bowls when there is no machine, and the others wait behind the bowler
  const dots = Array.from({ length: venue.maxPlayers }, (_, i) => {
    const y = lanes[net]
    if (i >= people) return { x: 50, y, kind: 'none' }
    if (i === 0) return { x: 256, y: y + 9, kind: 'bat' }
    if (i === 1 && byHand) return { x: 74, y: y - 7, kind: 'bowl' }
    const place = i - (byHand ? 2 : 1)
    return { x: 50 - Math.floor(place / 3) * 11, y: y + [0, -13, 13][place % 3], kind: 'wait' }
  })

  return (
    <section id="play" className="play" aria-labelledby="play-title">
      <div className="wrap">
        <div className="planner">
          <div className="planner-ask">
            <h2 id="play-title">How many of you are coming?</h2>
            <div className="count">
              <output htmlFor="people">{people}</output>
              <input id="people" type="range" min={1} max={venue.maxPlayers} value={people} aria-labelledby="play-title" style={{ '--at': (people - 1) / (venue.maxPlayers - 1) } as React.CSSProperties} onChange={(event) => setPeople(Number(event.target.value))} />
            </div>
            <div className="chips" role="group" aria-label="Net">
              {ids.map((one) => <button key={one} type="button" aria-pressed={one === net} onClick={() => setNet(one)}>{kindNames[one]}</button>)}
            </div>
            <p className="planner-text" aria-live="polite">{netWords[net].text}</p>
          </div>
          <div className="planner-show">
          <figure className="plan">
            <svg viewBox="0 0 340 200" role="img" aria-label={`Three nets side by side, with ${people === 1 ? 'one person' : `${people} people`} on this one: ${kindNames[net]}`}>
              <defs>
                <radialGradient id="plan-light" cx="50%" cy="50%" r="62%"><stop offset="0" stopColor="#246a42" /><stop offset="1" stopColor="#0b1c14" /></radialGradient>
                <pattern id="plan-mown" width="42" height="200" patternUnits="userSpaceOnUse"><path d="M0 0h21v200H0Z" fill="#fff" fillOpacity=".035" /></pattern>
              </defs>
              <rect x="4" y="4" width="332" height="192" rx="10" fill="url(#plan-light)" />
              <rect x="4" y="4" width="332" height="192" rx="10" fill="url(#plan-mown)" stroke="#fff" strokeOpacity=".28" strokeWidth=".8" strokeDasharray="1.5 1.5" />
              <rect className="plan-lane" x="8" y="-28" width="324" height="56" rx="7" fill="#fff" fillOpacity=".1" stroke="#fff" strokeOpacity=".55" strokeWidth=".8" style={{ transform: `translateY(${lanes[net]}px)` }} />
              {ids.map((one) => (
                <g key={one} transform={`translate(0 ${lanes[one] - 100})`}>
                  <rect x="66" y="86" width="208" height="28" fill="#d6a468" fillOpacity={one === net ? 0.5 : 0.22} />
                  <path d="M82 86v28M94 86v28M258 86v28M246 86v28" stroke="#fff" strokeOpacity={one === net ? 0.75 : 0.3} strokeWidth=".7" />
                  <path d="M80 96v8M260 96v8" stroke="#ffd9a0" strokeOpacity={one === net ? 1 : 0.4} strokeWidth="1.8" />
                </g>
              ))}
              <path d="M4 68h332M4 132h332" stroke="#fff" strokeOpacity=".5" strokeWidth="1" strokeDasharray="2 2" />
              <rect className="plan-machine" x="68" y="-6" width="12" height="12" rx="2.5" data-off={byHand || undefined} style={{ transform: `translateY(${lanes[net]}px)` }} />
              {dots.map(({ x, y, kind }, i) => <circle key={i} r="4.4" data-kind={kind} style={{ transform: `translate(${x}px, ${y}px)`, transitionDelay: `${i * 18}ms` }} />)}
            </svg>
            <figcaption><span data-kind="bat">Batting</span><span data-kind="bowl">{byHand ? 'Bowling' : 'Machine'}</span><span data-kind="wait">Waiting, or on the PS</span></figcaption>
          </figure>
          <div className="bill">
            <p className="bill-each" aria-live="polite"><b key={each}>{rupees(each)}</b> {people === 1 ? 'for you' : 'each'}</p>
            <p className="bill-sum">{rupees(total)} for the net, {lengthOf(netMinutes(overs))}</p>
            <div className="bill-set">
              <div className="steps" role="group" aria-label="Overs">
                <button type="button" aria-label={`${step} overs less`} disabled={overs <= least} onClick={() => setOvers(overs - step)}>−</button>
                <span>{overs} overs</span>
                <button type="button" aria-label={`${step} overs more`} disabled={overs >= most} onClick={() => setOvers(overs + step)}>+</button>
              </div>
            </div>
            <button type="button" className="button" onClick={() => { booking.choose(net, overs); goTo('book') }}>Find a time</button>
          </div>
          </div>
        </div>
      </div>
    </section>
  )
}

export function GoodToKnow() {
  const [open, setOpen] = useState(0)
  const [overs, setOvers] = useState(20)
  const answers = [
    ['How do I pay?', 'At the turf, before you play. You do not pay anything online when you book.'],
    ['How long do the nets take?', `Ten overs keep a net for ${lengthOf(netMinutes(10))} and twenty for ${lengthOf(netMinutes(20))}, with a few minutes to change over. The next player starts right after you, so nobody waits for the hour.`],
    ['Can I cancel?', `Yes. Cancel online for free until ${venue.cancelHours} hours before your start, using your booking reference and mobile number. The time opens up for someone else straight away.`],
    ['How far ahead can I book?', `Up to ${venue.daysAhead} days ahead, and up to ${most} overs at a time. For more, make a second booking right after the first.`],
    ['Does the price change with the number of players?', 'No. You pay for the overs, so it is the same whether you bat alone or share them.'],
    ['When should we arrive?', 'Ten minutes early is enough to pad up. Please finish on time, so the next player starts on time too.'],
    ['What should we wear?', 'Turf shoes or any flat-soled sports shoes. Metal spikes tear the surface, so please leave those at home.'],
  ]
  return (
    <section id="know" className="know" aria-labelledby="know-title">
      <div className="wrap">
        <div className="rates">
          <div className="rates-head"><h2 id="know-title">Pay for the overs you play</h2></div>
          <p className="rates-now" aria-hidden="true"><b>{rupees(netPrice(overs))}</b> for {overs} overs, {lengthOf(netMinutes(overs))}</p>
          <p className="rates-nets">The same on all three nets, on every day and at any time.</p>
          <div className="bars" aria-hidden="true">
            {overChoices.map((count, i) => <span key={count} data-on={count === overs || undefined} style={{ '--tall': netPrice(count) / netPrice(most), transitionDelay: `${i * 28}ms` } as React.CSSProperties} onPointerEnter={() => setOvers(count)} onPointerDown={() => setOvers(count)}><i /><small>{count}</small></span>)}
          </div>
          <table className="sr">
            <caption>Price of a net</caption>
            <thead><tr><th scope="col">Overs</th><th scope="col">Time</th><th scope="col">Price</th></tr></thead>
            <tbody>{overChoices.map((count) => <tr key={count}><th scope="row">{count} overs</th><td>{lengthOf(netMinutes(count))}</td><td>{rupees(netPrice(count))}</td></tr>)}</tbody>
          </table>
        </div>
        <div className="faq">
          <h3>Asked before every first visit</h3>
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
            <a href="#turf">The turf</a><a href="#lounge">PS lounge</a><a href="#nets">The nets</a><a href="#play">Plan your overs</a><a href="#know">Prices</a>
            {instagram && <a href={`https://www.instagram.com/${instagram}/`} target="_blank" rel="noopener">Instagram</a>}
            {!showcase && <a href={`${import.meta.env.BASE_URL}admin${online ? '/' : ''}`}>Owner sign in</a>}
          </nav>
          <small>© {new Date().getFullYear()} Vohra Firehawks</small>
        </footer>
      </div>
    </section>
  )
}
