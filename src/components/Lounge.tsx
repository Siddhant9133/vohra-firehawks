import { useCallback, useEffect, useRef, useState } from 'react'
import { venue, clock } from '../../shared/venue'
import lamps from '../assets/lounge-lamps.webp'
import left from '../assets/lounge-left.webp'
import right from '../assets/lounge-right.webp'
import quest from '../assets/quest.mp4'
import { contact, lounge } from '../content/site'
import { createSound, type Sound } from '../lib/sound'
import { calm, smallScreen, useStage } from '../lib/useStage'
import type { BookingState } from '../lib/useBooking'
import type { Room } from '../scene/room'
import type { Stage } from '../scene/stage'

const colors = { football: '#59d98a', city: '#ff5fa8', quest: '#ffb27a' }
const GAMES = lounge.games
/** What to do, for a finger and for a keyboard. The third title is a film, so there is nothing to play. */
const how = {
  football: { thing: 'goals', touch: 'Left stick runs. Hold a button on the right to charge your shot, and let go.', keys: ['Arrow keys', 'run', 'Space', 'hold, then let go to shoot'] },
  city: { thing: 'points', touch: 'Left stick steers, down brakes. Hold a button on the right for nitro.', keys: ['Arrow keys', 'steer', 'Space', 'nitro'] },
} as const
type Playable = keyof typeof how
const playable = (film: string): film is Playable => film in how
const KEYS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1], a: [-1, 0], d: [1, 0], w: [0, 1], s: [0, -1] }
const read = (key: string) => { try { return Number(localStorage.getItem(key)) || 0 } catch { return 0 } }

/** The PS lounge: the room, a screen with two games on it, and the controller that plays them. */
export function Lounge({ booking }: { booking: BookingState }) {
  const [game, setGame] = useState(0)
  const [lit, setLit] = useState(true)
  const [playing, setPlaying] = useState(false)
  const [ready, setReady] = useState(false)
  const [quiet, setQuiet] = useState(false)
  const [result, setResult] = useState<{ words: string; best: number; record: boolean } | null>(null)
  const roomCanvas = useRef<HTMLCanvasElement>(null)
  const padCanvas = useRef<HTMLCanvasElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const sound = useRef<Sound | null>(null)
  const now = useRef({ game: 0, inView: false, playing: false, ended: -1e9 })
  /** Who is holding what: fingers by their number, the keyboard, and a real controller. */
  const hands = useRef({ keys: new Set<string>(), stick: null as { id: number; x: number; y: number; at: [number, number] } | null, arrow: null as { id: number; which: number } | null, fire: new Map<number, number>() })

  const { stage: pad, live: padLive } = useStage<Stage>(padCanvas, async (canvas) => (await import('../scene/stage')).createStage(canvas, calm()))
  const { stage: room, live: roomLive } = useStage<Room>(roomCanvas, async (canvas) => (await import('../scene/room')).createRoom(canvas, { lamps, left, right }, {
    small: smallScreen(),
    on: (noise) => {
      if (!now.current.playing && noise !== 'whistle') return
      sound.current?.game(noise)
      const { film } = GAMES[now.current.game]
      if (noise === 'goal') pad.current?.flash('#ffd9a0', 0.7)
      else if (noise === 'crash' || noise === 'tackle') { pad.current?.flash('#ff2a10', 1); navigator.vibrate?.(90) }
      else if (noise === 'kick' || noise === 'nitro') pad.current?.flash(colors[film], 0.3)
    },
    over: ({ score, words }) => {
      const key = `vf-best-${GAMES[now.current.game].film}`
      const before = read(key)
      if (score > before) try { localStorage.setItem(key, String(score)) } catch { /* A private window keeps nothing */ }
      now.current.ended = performance.now()
      setResult({ words, best: Math.max(before, score), record: score > before && score > 0 })
      halt()
    },
  }), () => show(now.current.game))

  const halt = useCallback(() => {
    now.current.playing = false
    setPlaying(false)
    const held = hands.current
    held.keys.clear(); held.fire.clear(); held.stick = null; held.arrow = null
    pad.current?.play(false)
    sound.current?.engine(0)
  }, [pad])

  const show = useCallback((index: number) => {
    const next = (index + GAMES.length) % GAMES.length
    const { film } = GAMES[next]
    if (now.current.playing) { room.current?.leave(); halt() }
    now.current.game = next
    setGame(next)
    setResult(null)
    setReady(false)
    pad.current?.flash(colors[film], 0.35)
    if (film !== 'quest') {
      video.current?.pause()
      void room.current?.show(film).then(() => { if (now.current.game === next) setReady(true) }).catch(() => {})
    } else if (video.current) {
      void room.current?.show(video.current)
      if (now.current.inView && !calm()) void video.current.play().catch(() => {})
    }
  }, [halt, pad, room])

  const begin = useCallback(() => {
    if (!playable(GAMES[now.current.game].film)) return
    sound.current ??= createSound()
    sound.current.mute(quiet)
    setResult(null)
    now.current.playing = true
    setPlaying(true)
    room.current?.begin()
    pad.current?.play(true)
    pad.current?.flash(colors[GAMES[now.current.game].film], 0.4)
    // The whole screen and the controller in view, wherever the page was
    document.querySelector('.room')?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' })
  }, [pad, quiet, room])
  const stop = useCallback(() => { room.current?.leave(); halt() }, [halt, room])

  useEffect(() => { room.current?.mood(lit ? 1 : 0.12) }, [lit, roomLive, room])
  useEffect(() => { if (!roomLive) { setReady(false); if (now.current.playing) halt() } }, [halt, roomLive])
  useEffect(() => () => sound.current?.dispose(), [])

  useEffect(() => {
    const sight = new IntersectionObserver(([entry]) => {
      now.current.inView = entry.isIntersecting
      const film = GAMES[now.current.game].film === 'quest'
      if (entry.isIntersecting && film && !calm()) void video.current?.play().catch(() => {})
      else video.current?.pause()
      if (!entry.isIntersecting && now.current.playing) stop()
    }, { threshold: 0.12 })
    sight.observe(roomCanvas.current!)
    const point = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || !now.current.inView) return
      const [x, y] = [(event.clientX / innerWidth) * 2 - 1, 1 - (event.clientY / innerHeight) * 2]
      room.current?.point(x, y)
      pad.current?.point(x, y)
    }
    const key = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      const name = event.key.length === 1 ? event.key.toLowerCase() : event.key
      if (!now.current.playing) {
        // Fingers are still on the keys when a round ends: that must not scroll the result away
        const since = performance.now() - now.current.ended
        if ((name in KEYS || name === ' ') && (since < 1500 || (event.repeat && since < 6000))) event.preventDefault()
        return
      }
      if (name === 'Escape') return stop()
      if (!(name in KEYS) && name !== ' ') return
      event.preventDefault()
      if (event.type === 'keydown') hands.current.keys.add(name)
      else hands.current.keys.delete(name)
    }
    const blur = () => hands.current.keys.clear()
    addEventListener('pointermove', point, { passive: true })
    addEventListener('keydown', key)
    addEventListener('keyup', key)
    addEventListener('blur', blur)

    // Everything that can steer comes together here, once a frame
    let frame = 0
    let held = { side: 0, start: false }
    let shown = ''
    const tick = () => {
      frame = requestAnimationFrame(tick)
      if (!now.current.inView || !room.current) return
      const { keys, stick, arrow, fire } = hands.current
      let [x, y] = [0, 0]
      for (const name of keys) if (name in KEYS) { x += KEYS[name][0]; y += KEYS[name][1] }
      if (stick) [x, y] = stick.at
      if (arrow) [x, y] = [[0, 1], [1, 0], [0, -1], [-1, 0]][arrow.which]
      let down = keys.has(' ') || fire.size > 0
      const real = navigator.getGamepads?.().find((one) => one?.connected)
      if (real) {
        const pressed = (i: number) => Boolean(real.buttons[i]?.pressed)
        const [ax, ay] = [real.axes[0] ?? 0, -(real.axes[1] ?? 0)]
        if (Math.hypot(ax, ay) > 0.16) [x, y] = [ax, ay]
        if (pressed(14) || pressed(15)) x = pressed(15) ? 1 : -1
        if (pressed(12) || pressed(13)) y = pressed(12) ? 1 : -1
        const start = pressed(0) || pressed(9)
        if (now.current.playing) down ||= [0, 1, 2, 3, 5, 7].some(pressed)
        else {
          const side = Math.abs(x) > 0.6 ? Math.sign(x) : 0
          if (side && !held.side) show(now.current.game + side)
          if (start && !held.start) begin()
          held = { side, start }
        }
      }
      const far = Math.max(1, Math.hypot(x, y))
      ;[x, y] = [x / far, y / far]
      if (!now.current.playing) return
      Object.assign(room.current.input, { x, y, fire: down })
      pad.current?.lean(arrow ? 0 : x, arrow ? 0 : y)
      const pressed = [...fire.values()].join() + (keys.has(' ') || (down && !fire.size)) + arrow?.which
      if (pressed !== shown) {
        shown = pressed
        for (let i = 0; i < 4; i++) { pad.current?.hold(`key-${i}`, [...fire.values()].includes(i) || (i === 2 && down && !fire.size)); pad.current?.hold(`arrow-${i}`, arrow?.which === i) }
      }
      sound.current?.engine(room.current.engine())
    }
    frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
      sight.disconnect()
      removeEventListener('pointermove', point)
      removeEventListener('keydown', key)
      removeEventListener('keyup', key)
      removeEventListener('blur', blur)
    }
  }, [begin, pad, room, show, stop])

  /* Fingers on the controller: the left half is the stick, wherever the thumb lands, and the right half is the button */
  const press = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const [x, y] = [event.clientX - box.left, event.clientY - box.top]
    const part = pad.current?.partAt(x, y) ?? null
    if (!now.current.playing) {
      if (part?.kind === 'arrow') { pad.current?.push(`arrow-${part.which}`); show(now.current.game + (part.which < 2 ? 1 : -1)) }
      else if (part?.kind === 'touch') setLit((on) => !on)
      else if (part && playable(GAMES[now.current.game].film) && ready) { if (part.kind === 'key') pad.current?.push(`key-${part.which}`); begin() }
      return
    }
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const held = hands.current
    if (part?.kind === 'arrow') held.arrow = { id: event.pointerId, which: part.which }
    else if (x < box.width / 2) held.stick = { id: event.pointerId, x: event.clientX, y: event.clientY, at: [0, 0] }
    else held.fire.set(event.pointerId, part?.kind === 'key' ? part.which : 2)
  }
  const drag = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const { stick } = hands.current
    if (stick?.id !== event.pointerId) return
    const reach = Math.min(46, event.currentTarget.clientWidth * 0.11)
    const [x, y] = [(event.clientX - stick.x) / reach, (stick.y - event.clientY) / reach]
    const far = Math.max(1, Math.hypot(x, y))
    stick.at = [x / far, y / far]
  }
  const release = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const held = hands.current
    held.fire.delete(event.pointerId)
    if (held.stick?.id === event.pointerId) held.stick = null
    if (held.arrow?.id === event.pointerId) held.arrow = null
  }

  const facts = [
    lounge.console && ['Console', lounge.console],
    lounge.stations && ['Setups', String(lounge.stations)],
    lounge.price && ['Price', lounge.price],
    lounge.hours && ['Hours', lounge.hours],
  ].filter(Boolean) as [string, string][]
  const next = booking.ready ? booking.openHours(booking.date)[0] : undefined
  const { name, line, film } = GAMES[game]
  const tabs = GAMES.map(({ name }, i) => <button key={name} type="button" aria-pressed={i === game} onClick={() => show(i)}>{name}</button>)

  return (
    <section id="lounge" className="lounge" aria-labelledby="lounge-title" style={{ '--tint': colors[film] } as React.CSSProperties}>
      <div className="room" data-dark={!lit || undefined} data-playing={playing || undefined}>
        <canvas ref={roomCanvas} className="room-view" data-live={roomLive || undefined} aria-hidden="true" />
        <video ref={video} className="room-film" src={quest} muted loop playsInline preload="none" aria-hidden="true" />
        <div className="room-words">
          <h2 id="lounge-title">Not your turn yet? Take a seat.</h2>
          <div className="switch room-tabs" role="group" aria-label="What is on the screen">{tabs}</div>
        </div>
        {roomLive && !playing && playable(film) && (
          <div className="room-start">
            {result && <p className="room-result" role="status"><b>{result.words}</b><span>{result.record ? 'That is your best so far' : `Your best is ${result.best.toLocaleString('en-IN')} ${how[film].thing}`}</span></p>}
            <button type="button" className="button" disabled={!ready} onClick={begin}>{!ready ? 'Loading the game…' : result ? 'Play again' : film === 'football' ? 'Score some goals' : 'Take the wheel'}</button>
          </div>
        )}
        <div className="room-floor" aria-hidden="true" />
        <canvas ref={padCanvas} className="room-pad" data-live={padLive || undefined} aria-hidden="true" onPointerDown={press} onPointerMove={drag} onPointerUp={release} onPointerCancel={release} onContextMenu={(event) => event.preventDefault()} />
        {playable(film) && (
          <p className="room-how">
            <span className="for-touch">{how[film].touch}</span>
            <span className="for-keys"><kbd>{how[film].keys[0]}</kbd> {how[film].keys[1]}<br /><kbd>{how[film].keys[2]}</kbd> {how[film].keys[3]}<br />Or drag the stick and press a button.</span>
          </p>
        )}
        {playing && (
          <div className="room-keys">
            <button type="button" onClick={stop}>Stop</button>
            <button type="button" aria-pressed={quiet} onClick={() => { setQuiet(!quiet); sound.current?.mute(!quiet) }}>{quiet ? 'Sound off' : 'Sound on'}</button>
          </div>
        )}
      </div>
      <div className="wrap">
        <div className="shelf">
          <div className="shelf-games" role="group" aria-label="What is on the screen">{tabs}</div>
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
            <p>PS time is not part of online booking yet, so ask at the turf. The room and the two small games here are made for this page; the real titles are on the console.</p>
            {contact.phone && <a className="button quiet" href={`https://wa.me/91${contact.phone}?text=${encodeURIComponent('Hi, is a PS setup free at Vohra Firehawks?')}`} target="_blank" rel="noopener">Ask on WhatsApp</a>}
          </div>
        </div>
      </div>
    </section>
  )
}
