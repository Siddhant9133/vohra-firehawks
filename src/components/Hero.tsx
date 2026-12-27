import { useEffect, useRef, useState } from 'react'
import { kindNames, netPrice, rupees, timeOf, venue } from '../../shared/venue'
import lounge from '../assets/hero-lounge.webp'
import turf from '../assets/hero-turf.webp'
import loungeTall from '../assets/lounge-city-tall.webp'
import { dayName, goTo, type BookingState } from '../lib/useBooking'
import type { Glass, Realm } from '../scene/glass'

const words: Record<Realm, { lines: [string, string]; text: string; book: [id: string, label: string]; more: [id: string, label: string] }> = {
  turf: {
    lines: ['Play under', 'the lights.'],
    text: 'Three cricket nets on floodlit turf. Pick a net, say how many overs, and book your time in a minute.',
    book: ['book', 'Book a net'],
    more: ['turf', 'See the turf'],
  },
  lounge: {
    lines: ['Sit back.', 'Press start.'],
    text: 'There is a PlayStation setup here too. Stay on after your overs, or come in just to play.',
    book: ['book-ps', 'Book the PS'],
    more: ['lounge', 'See the PS lounge'],
  },
}

export function Hero({ booking }: { booking: BookingState }) {
  const [realm, setRealm] = useState<Realm>('turf')
  const [thrown, setThrown] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const glass = useRef<Glass | null>(null)
  const wanted = useRef(realm)
  const [live, setLive] = useState(false)
  const { lines, text, book, more } = words[realm]

  useEffect(() => {
    wanted.current = realm
    glass.current?.setRealm(realm)
    glass.current?.print()
  }, [realm])

  useEffect(() => {
    const element = canvas.current!
    const pane = panel.current!
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    let gone = false
    let inView = true
    const run = () => (inView && !document.hidden ? glass.current?.start() : glass.current?.stop())
    const size = new ResizeObserver(() => glass.current?.resize())
    const sight = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; run() })
    const point = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return
      const box = element.getBoundingClientRect()
      const [x, y] = [event.clientX - box.left, event.clientY - box.top]
      glass.current?.point(x, y, y >= 0 && y <= box.height)
    }
    const leave = () => glass.current?.point(0, 0, false)
    // The page is readable before the 3D code arrives, and stays so without WebGL
    void Promise.all([import('../scene/glass'), document.fonts.load("500 90px 'Archivo Variable'"), document.fonts.load("800 62px 'Archivo Variable'")])
      .then(async ([{ createGlass }]) => {
        if (gone) return
        const made = await createGlass(element, pane, { turf, lounge, loungeTall }, calm)
        if (gone) return made.dispose()
        glass.current = made
        glass.current.resize()
        glass.current.setRealm(wanted.current)
        await glass.current.warm()
        if (gone) return
        size.observe(element)
        size.observe(pane)
        sight.observe(element)
        document.addEventListener('visibilitychange', run)
        addEventListener('pointermove', point, { passive: true })
        document.documentElement.addEventListener('pointerleave', leave)
        setLive(true)
      })
      .catch((problem) => console.warn('The glass could not start', problem))
    return () => {
      gone = true
      size.disconnect()
      sight.disconnect()
      document.removeEventListener('visibilitychange', run)
      removeEventListener('pointermove', point)
      document.documentElement.removeEventListener('pointerleave', leave)
      glass.current?.dispose()
      glass.current = null
    }
  }, [])

  const { dates, next, pickNext } = booking
  const day = next && dayName(next.date, dates)

  return (
    <section id="top" className="hero" data-live={live || undefined} data-realm={realm} onClick={(event) => {
      if (realm !== 'turf' || (event.target as Element).closest('a, button') || getSelection()?.toString()) return
      const box = canvas.current!.getBoundingClientRect()
      glass.current?.throwAt(event.clientX - box.left, event.clientY - box.top)
      setThrown(true)
    }}>
      <canvas ref={canvas} aria-hidden="true" />
      <div ref={panel} className="hero-panel">
        <div className="hero-words">
          <h1><span data-print>{lines[0]}</span> <span data-print>{lines[1]}</span></h1>
          <p>{text}</p>
          <div className="hero-actions">
            <a className="button" href={`#${book[0]}`}>{book[1]}</a>
            <a className="hero-more" href={`#${more[0]}`}>{more[1]}</a>
          </div>
        </div>
        <div className="hero-foot">
          <div className="switch" role="group" aria-label="What to look at">
            <button type="button" aria-pressed={realm === 'turf'} onClick={() => setRealm('turf')}>Turf</button>
            <button type="button" aria-pressed={realm === 'lounge'} onClick={() => setRealm('lounge')}>PS lounge</button>
          </div>
          {live && !thrown && realm === 'turf' && <p className="hero-hint">Tap the glass to bowl one</p>}
          {/* The free time and its price are for a net */}
          {realm === 'turf' && next && day && (
            <button type="button" className="hero-next" aria-label={`Next free: ${day}, ${timeOf(next.at)}, ${venue.nets.least} overs ${rupees(netPrice(venue.nets.least))}, ${kindNames[next.net]}`} onClick={() => { pickNext(); goTo('book') }}>
              <span>Next free</span> <b>{day === 'Today' || day === 'Tomorrow' ? day : longDay(day)}, {timeOf(next.at)}</b> <span>{venue.nets.least} overs {rupees(netPrice(venue.nets.least))}</span>
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
const longDay = (day: string) => day.slice(0, 3)
