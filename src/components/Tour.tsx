import { useEffect, useRef, useState } from 'react'
import { features } from '../content/site'
import { calm, smallScreen, useStage } from '../lib/useStage'
import type { Tour as Scene } from '../scene/tour'

/** Where along the walk each stop is. */
const STOPS = [0.2, 0.42, 0.68, 1]

/** The turf, walked by scrolling. The section is tall, and the view stays put while it goes by. */
export function Tour() {
  const [stop, setStop] = useState(-1)
  const section = useRef<HTMLElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const progress = useRef(0)
  const { stage, live } = useStage<Scene>(canvas, async (element) => (await import('../scene/tour')).createTour(element, { small: smallScreen(), calm: calm() }), (made) => made.go(progress.current, true))

  useEffect(() => {
    let frame = 0
    const read = () => {
      frame = 0
      const box = section.current!.getBoundingClientRect()
      const way = Math.min(1, Math.max(0, -box.top / (box.height - innerHeight)))
      progress.current = way
      stage.current?.go(way, calm())
      setStop(way < 0.03 ? -1 : STOPS.findIndex((at) => way <= at + 0.08))
    }
    const scroll = () => { frame ||= requestAnimationFrame(read) }
    const point = (event: PointerEvent) => event.pointerType === 'mouse' && stage.current?.point((event.clientX / innerWidth) * 2 - 1, 1 - (event.clientY / innerHeight) * 2)
    addEventListener('scroll', scroll, { passive: true })
    addEventListener('resize', scroll)
    addEventListener('pointermove', point, { passive: true })
    read()
    return () => { cancelAnimationFrame(frame); removeEventListener('scroll', scroll); removeEventListener('resize', scroll); removeEventListener('pointermove', point) }
  }, [stage])

  const visit = (index: number) => {
    const box = section.current!
    scrollTo({ top: box.offsetTop + (box.offsetHeight - innerHeight) * STOPS[index], behavior: calm() ? 'auto' : 'smooth' })
  }

  return (
    <section ref={section} id="turf" className="tour" aria-labelledby="turf-title">
      <div className="tour-view">
        <canvas ref={canvas} data-live={live || undefined} aria-hidden="true" />
        <div className="tour-title" data-gone={stop >= 0 || undefined}>
          <h2 id="turf-title">Walk in. We’ll get the lights.</h2>
          <p>Keep scrolling to look round the turf.</p>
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
