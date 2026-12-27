import { useEffect, useRef, useState } from 'react'
import banner from '../assets/banner.webp'
import photo from '../assets/hall.webp'
import { features } from '../content/site'
import { calm, useStage } from '../lib/useStage'
import type { Tour as Scene } from '../scene/tour'

/** The first steps into the hall, taken by scrolling. The section is a little taller than the screen, and the view stays put while it goes by. */
export function Tour() {
  const [inside, setInside] = useState(false)
  const section = useRef<HTMLElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const progress = useRef(0)
  const { stage, live } = useStage<Scene>(canvas, async (element) => (await import('../scene/tour')).createTour(element, { calm: calm(), banner }), (made) => made.go(progress.current, true))

  useEffect(() => {
    let frame = 0
    // The place of the section only changes with the window, so scrolling never has to measure the page
    let [top, way] = [0, 1]
    const read = () => {
      frame = 0
      const at = Math.min(1, Math.max(0, (scrollY - top) / way))
      if (at === progress.current && at % 1 === 0) return
      progress.current = at
      stage.current?.go(at, calm())
      setInside(at > 0.45)
    }
    const measure = () => {
      const box = section.current!
      top = box.getBoundingClientRect().top + scrollY
      way = Math.max(1, box.offsetHeight - innerHeight)
      read()
    }
    const scroll = () => { frame ||= requestAnimationFrame(read) }
    const point = (event: PointerEvent) => event.pointerType === 'mouse' && stage.current?.point((event.clientX / innerWidth) * 2 - 1, 1 - (event.clientY / innerHeight) * 2)
    const size = new ResizeObserver(measure)
    size.observe(document.body)
    addEventListener('scroll', scroll, { passive: true })
    addEventListener('pointermove', point, { passive: true })
    measure()
    return () => { cancelAnimationFrame(frame); size.disconnect(); removeEventListener('scroll', scroll); removeEventListener('pointermove', point) }
  }, [stage])

  return (
    <section ref={section} id="turf" className="tour" aria-labelledby="turf-title">
      <div className="tour-view">
        <img src={photo} alt="A netted practice lane with green turf and yellow stumps under a blue roof, with the sun coming in from the left" width="1022" height="1536" loading="lazy" decoding="async" />
        <canvas ref={canvas} data-live={live || undefined} aria-hidden="true" />
        <div className="tour-title" data-gone={inside || undefined}>
          <h2 id="turf-title">Walk in. We’ll get the lights.</h2>
          <p>Scroll to step inside.</p>
        </div>
        <ul className="tour-notes" data-on={inside || undefined}>
          {features.map(({ title, text }) => <li key={title}><h3>{title}</h3><p>{text}</p></li>)}
        </ul>
      </div>
    </section>
  )
}
