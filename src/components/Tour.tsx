import { useEffect, useRef, useState } from 'react'
import banner from '../assets/banner.webp'
import photo from '../assets/hall.webp'
import { features } from '../content/site'
import { calm, smallScreen, useStage } from '../lib/useStage'
import type { Tour as Scene } from '../scene/tour'

/** Where along the walk each stop is. */
const STOPS = [0.27, 0.44, 0.72, 1]

/** The hall, walked by scrolling. The section is tall, and the view stays put while it goes by. */
export function Tour() {
  const [stop, setStop] = useState(-1)
  const section = useRef<HTMLElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const progress = useRef(0)
  const { stage, live } = useStage<Scene>(canvas, async (element) => (await import('../scene/tour')).createTour(element, { small: smallScreen(), calm: calm(), banner }), (made) => made.go(progress.current, true))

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
      setStop(at < 0.05 ? -1 : STOPS.findIndex((one) => at <= one + 0.08))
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

  const visit = (index: number) => {
    const box = section.current!
    scrollTo({ top: box.offsetTop + (box.offsetHeight - innerHeight) * STOPS[index], behavior: calm() ? 'auto' : 'smooth' })
  }

  return (
    <section ref={section} id="turf" className="tour" aria-labelledby="turf-title">
      <div className="tour-view">
        <img src={photo} alt="A netted practice lane with green turf and yellow stumps under a blue roof, with the sun coming in from the left" width="1022" height="1536" loading="lazy" decoding="async" />
        <canvas ref={canvas} data-live={live || undefined} aria-hidden="true" />
        <div className="tour-title" data-gone={stop >= 0 || undefined}>
          <h2 id="turf-title">Walk in. We’ll get the lights.</h2>
          <p>Keep scrolling to walk down the nets.</p>
        </div>
        <ol className="tour-stops">
          {features.map(({ title, text }, i) => (
            <li key={title} data-on={i === stop || undefined}>
              <button type="button" onClick={() => visit(i)} aria-current={i === stop ? 'step' : undefined}>{title}</button>
              <p>{text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
