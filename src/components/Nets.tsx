import tall from '../assets/nets-tall.webp'
import wide from '../assets/nets-wide.webp'

/** The batter's view down the pitch: a still picture, with the way to book beside it. */
export function Nets() {
  return (
    <section id="nets" className="nets" aria-labelledby="nets-title">
      <div className="nets-stage">
        <picture>
          <source media="(max-aspect-ratio: 11 / 10)" srcSet={tall} width="1200" height="1600" />
          <img src={wide} alt="The view of a batter waiting for the ball, looking down a floodlit pitch with nets all around" width="2560" height="1280" loading="lazy" decoding="async" />
        </picture>
        <div className="nets-card pane">
          <h2 id="nets-title">Get your eye in</h2>
          <p>Book an hour of net practice for two to six of you. One bats, the rest bowl, and everyone gets a proper go.</p>
          <div className="nets-go">
            <a className="button" href="#book">Book a slot</a>
            <a className="hero-more" href="#play">Plan a game</a>
          </div>
        </div>
      </div>
    </section>
  )
}
