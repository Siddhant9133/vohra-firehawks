import { kindNames, lengthOf, netMinutes, netPrice, rupees, venue } from '../../shared/venue'
import tall from '../assets/nets-tall.webp'
import wide from '../assets/nets-wide.webp'
import { goTo, type BookingState } from '../lib/useBooking'

/** The batter's view down the pitch: a still picture, with the way to book beside it. */
export function Nets({ booking }: { booking: BookingState }) {
  return (
    <section id="nets" className="nets" aria-labelledby="nets-title">
      <div className="nets-stage">
        <picture>
          <source media="(max-aspect-ratio: 11 / 10)" srcSet={tall} width="1200" height="1600" />
          <img src={wide} alt="The view of a batter waiting for the ball, looking down a floodlit pitch with nets all around" width="2560" height="1280" loading="lazy" decoding="async" />
        </picture>
        <div className="nets-card pane">
          <h2 id="nets-title">Get your eye in</h2>
          <p>Pay for the overs you play, not for a whole hour. Pick a net, say how many overs, and it is yours for as long as they take.</p>
          <dl className="nets-prices">{[10, 20].map((overs) => <div key={overs}><dt>{overs} overs</dt><dd>{rupees(netPrice(overs))}<small>{lengthOf(netMinutes(overs))}</small></dd></div>)}</dl>
          <div className="nets-go">
            {venue.nets.ids.map((net) => <button key={net} type="button" className="button" onClick={() => { booking.choose(net); goTo('book') }}>{kindNames[net]}</button>)}
            <a className="hero-more" href="#play">Plan your overs</a>
          </div>
        </div>
      </div>
    </section>
  )
}
