import { useCallback, useEffect, useRef, useState } from 'react'
import { venue, clock } from '../../shared/venue'
import city from '../assets/city.mp4'
import football from '../assets/football.mp4'
import lamps from '../assets/lounge-lamps.webp'
import left from '../assets/lounge-left.webp'
import right from '../assets/lounge-right.webp'
import quest from '../assets/quest.mp4'
import { contact, lounge } from '../content/site'
import { calm, useStage } from '../lib/useStage'
import type { BookingState } from '../lib/useBooking'
import type { Room } from '../scene/room'
import type { Stage } from '../scene/stage'

const films = { football, city, quest }
const colors = { football: '#59d98a', city: '#ff5fa8', quest: '#ffb27a' }
const GAMES = lounge.games

/** The PS lounge: the room, the screen, and a controller that works as its remote. */
export function Lounge({ booking }: { booking: BookingState }) {
  const [game, setGame] = useState(0)
  const [lit, setLit] = useState(true)
  const [touched, setTouched] = useState(false)
  const roomCanvas = useRef<HTMLCanvasElement>(null)
  const padCanvas = useRef<HTMLCanvasElement>(null)
  const videos = useRef<(HTMLVideoElement | null)[]>([])
  const now = useRef({ game: 0, inView: false })

  const play = useCallback((index: number) => {
    const next = (index + GAMES.length) % GAMES.length
    now.current.game = next
    setGame(next)
    videos.current.forEach((video, i) => {
      if (!video) return
      if (i !== next || !now.current.inView) return video.pause()
      video.currentTime = 0
      void video.play().catch(() => {})
    })
    const video = videos.current[next]
    if (video) room.current?.show(video)
    pad.current?.flash(colors[GAMES[next].film], 0.35)
  }, [])

  const { stage: room, live: roomLive } = useStage<Room>(roomCanvas, async (canvas) => (await import('../scene/room')).createRoom(canvas, { lamps, left, right }), (made) => {
    const video = videos.current[now.current.game]
    if (video) made.show(video)
  })
  const { stage: pad, live: padLive } = useStage<Stage>(padCanvas, async (canvas) => (await import('../scene/stage')).createStage(canvas, calm()))

  useEffect(() => { room.current?.mood(lit ? 1 : 0.12) }, [lit, roomLive, room])

  useEffect(() => {
    const element = roomCanvas.current!
    const sight = new IntersectionObserver(([entry]) => {
      now.current.inView = entry.isIntersecting
      const video = videos.current[now.current.game]
      if (entry.isIntersecting && !calm()) void video?.play().catch(() => {})
      else video?.pause()
    }, { threshold: 0.15 })
    sight.observe(element)
    const point = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return
      const [x, y] = [(event.clientX / innerWidth) * 2 - 1, 1 - (event.clientY / innerHeight) * 2]
      room.current?.point(x, y)
      pad.current?.point(x, y)
    }
    addEventListener('pointermove', point, { passive: true })
    // A real controller works too
    let held = ''
    const poll = setInterval(() => {
      if (!now.current.inView) return
      const real = navigator.getGamepads?.().find((one) => one?.connected)
      if (!real) return
      const side = (real.axes[0] ?? 0) > 0.6 || real.buttons[15]?.pressed ? 'next' : (real.axes[0] ?? 0) < -0.6 || real.buttons[14]?.pressed ? 'last' : ''
      if (side && !held) play(now.current.game + (side === 'next' ? 1 : -1))
      held = side
    }, 60)
    return () => { sight.disconnect(); removeEventListener('pointermove', point); clearInterval(poll) }
  }, [pad, play, room])

  const press = (x: number, y: number) => {
    const part = pad.current?.partAt(x, y)
    if (!part) return
    setTouched(true)
    pad.current?.push(part)
    const [kind, which] = part.split('-')
    if (kind === 'arrow') play(now.current.game + (which === '1' || which === '0' ? 1 : -1))
    else if (kind === 'key') { if (which === '0') setLit((on) => !on); else play(which === '3' ? now.current.game - 1 : now.current.game + 1) }
    else if (kind === 'touch' || kind === 'light') setLit((on) => !on)
  }

  const facts = [
    lounge.console && ['Console', lounge.console],
    lounge.stations && ['Setups', String(lounge.stations)],
    lounge.price && ['Price', lounge.price],
    lounge.hours && ['Hours', lounge.hours],
  ].filter(Boolean) as [string, string][]
  const next = booking.ready ? booking.openHours(booking.date)[0] : undefined
  const { name, line, film } = GAMES[game]

  return (
    <section id="lounge" className="lounge" aria-labelledby="lounge-title" style={{ '--tint': colors[film] } as React.CSSProperties}>
      <div className="room" data-dark={!lit || undefined}>
        <canvas ref={roomCanvas} className="room-view" data-live={roomLive || undefined} aria-hidden="true" />
        <div className="room-films" aria-hidden="true">
          {GAMES.map(({ film }, i) => <video key={i} ref={(video) => { videos.current[i] = video }} src={films[film]} muted loop playsInline preload={i === 0 ? 'auto' : 'metadata'} />)}
        </div>
        <div className="room-words">
          <h2 id="lounge-title">Not your turn yet? Take a seat.</h2>
        </div>
        <canvas ref={padCanvas} className="room-pad" data-live={padLive || undefined} aria-hidden="true" onPointerDown={(event) => {
          const area = event.currentTarget.getBoundingClientRect()
          press(event.clientX - area.left, event.clientY - area.top)
        }} />
        {padLive && !touched && <p className="room-hint" aria-hidden="true">Press the controller’s keys</p>}
      </div>
      <div className="wrap">
        <div className="shelf">
          <div className="shelf-games" role="group" aria-label="What is on the screen">
            {GAMES.map(({ name }, i) => <button key={name} type="button" aria-pressed={i === game} onClick={() => play(i)}>{name}</button>)}
          </div>
          <p className="shelf-line" aria-live="polite"><b>{name}.</b> {line}</p>
          <label className="lamp"><input type="checkbox" role="switch" checked={lit} onChange={(event) => setLit(event.target.checked)} /><span aria-hidden="true" />Room lights</label>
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
            <p>PS time is not part of online booking yet, so ask at the turf. The room shown here is an illustration.</p>
            {contact.phone && <a className="button quiet" href={`https://wa.me/91${contact.phone}?text=${encodeURIComponent('Hi, is a PS setup free at Vohra Firehawks?')}`} target="_blank" rel="noopener">Ask on WhatsApp</a>}
          </div>
        </div>
      </div>
    </section>
  )
}
