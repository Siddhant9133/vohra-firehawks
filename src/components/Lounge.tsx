import { useState } from 'react'
import { venue, clock } from '../../shared/venue'
import cityTall from '../assets/lounge-city-tall.webp'
import city from '../assets/lounge-city.webp'
import footballTall from '../assets/lounge-football-tall.webp'
import football from '../assets/lounge-football.webp'
import questTall from '../assets/lounge-quest-tall.webp'
import quest from '../assets/lounge-quest.webp'
import { contact, lounge } from '../content/site'
import type { BookingState } from '../lib/useBooking'

const colors = { football: '#59d98a', city: '#ff5fa8', quest: '#ffb27a' }
const pictures = { football: [football, footballTall], city: [city, cityTall], quest: [quest, questTall] }
const GAMES = lounge.games

/** The PS lounge, seen from behind the chairs: one picture of the room for each title on its screen, and an upright one for phones. */
export function Lounge({ booking }: { booking: BookingState }) {
  const [game, setGame] = useState(0)

  const facts = [
    lounge.console && ['Console', lounge.console],
    lounge.stations && ['Setups', String(lounge.stations)],
    lounge.price && ['Price', lounge.price],
    lounge.hours && ['Hours', lounge.hours],
  ].filter(Boolean) as [string, string][]
  const next = booking.ready ? booking.openHours(booking.date)[0] : undefined
  const { name, line, film } = GAMES[game]
  const tabs = GAMES.map(({ name }, i) => <button key={name} type="button" aria-pressed={i === game} onClick={() => setGame(i)}>{name}</button>)

  return (
    <section id="lounge" className="lounge" aria-labelledby="lounge-title" style={{ '--tint': colors[film] } as React.CSSProperties}>
      <div className="room">
        {GAMES.map(({ name, film }, i) => (
          <picture key={name}>
            <source media="(max-aspect-ratio: 19 / 20)" srcSet={pictures[film][1]} width="1080" height="1920" />
            <img className="room-view" src={pictures[film][0]} alt={i === game ? `Two leather chairs in front of a big screen with ${film === 'football' ? 'a football match' : film === 'city' ? 'a driving game' : 'an adventure game'} on it` : ''} data-on={i === game || undefined} width="2400" height="1350" loading="lazy" decoding="async" />
          </picture>
        ))}
        <div className="room-words">
          <h2 id="lounge-title">Not your turn yet? Take a seat.</h2>
          <div className="switch room-tabs" role="group" aria-label="What is on the screen">{tabs}</div>
        </div>
      </div>
      <div className="wrap">
        <div className="shelf">
          <div className="shelf-games" role="group" aria-label="What is on the screen">{tabs}</div>
          <p className="shelf-line" aria-live="polite"><b>{name}.</b> {line}</p>
        </div>
        <div className="wait">
          <p className="wait-say">There is a PS lounge at Vohra Firehawks too. Play FIFA, GTA and many more until it is your turn on the turf.</p>
          <ol>
            <li><b>Come early</b><span>Your slot starts on the hour{next !== undefined ? `. The next free one is ${clock(next)}` : ''}.</span></li>
            <li><b>Pick up a controller</b><span>Ask the team for a free PS setup and choose a game.</span></li>
            <li><b>Walk out to bat</b><span>When your hour comes up, the turf is yours. Open {clock(venue.opens)} to {clock(venue.closes)}.</span></li>
          </ol>
          <div className="wait-more">
            {facts.length > 0 && <dl>{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
            <p>PS time is not part of online booking yet, so ask at the turf. The room and the pictures on its screen are drawn for this page; the real titles are on the console.</p>
            {contact.phone && <a className="button quiet" href={`https://wa.me/91${contact.phone}?text=${encodeURIComponent('Hi, is a PS setup free at Vohra Firehawks?')}`} target="_blank" rel="noopener">Ask on WhatsApp</a>}
          </div>
        </div>
      </div>
    </section>
  )
}
