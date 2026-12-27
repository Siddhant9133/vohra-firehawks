import { useEffect, useRef, useState, type RefObject } from 'react'

type Stage = { resize(): void; start(): void; stop(): void; dispose(): void }

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
export const smallScreen = () => Math.min(innerWidth, innerHeight) < 700 || matchMedia('(hover: none)').matches

/** Drawings are made one after the other: two at once would be felt while scrolling. */
let line: Promise<unknown> = Promise.resolve()
function inTurn<T>(work: () => Promise<T>) {
  const mine = line.then(work)
  line = mine.catch(() => {})
  return mine
}

/**
 * Runs a drawing on a canvas only while it is worth it: made when the visitor gets near and moving while on screen.
 * A computer keeps it from then on. A phone, which has less memory, lets go of the ones that are far away.
 */
export function useStage<S extends Stage>(canvas: RefObject<HTMLCanvasElement | null>, make: (canvas: HTMLCanvasElement) => Promise<S>, ready?: (stage: S) => void) {
  const stage = useRef<S | null>(null)
  const [live, setLive] = useState(false)
  const latest = useRef({ make, ready })
  latest.current = { make, ready }

  useEffect(() => {
    const element = canvas.current!
    let wanted = false
    let gone = false
    let inView = false
    let making = false
    const run = () => (inView && !document.hidden ? stage.current?.start() : stage.current?.stop())
    const drop = () => { stage.current?.dispose(); stage.current = null }
    const size = new ResizeObserver(() => stage.current?.resize())
    size.observe(element)
    const wake = () => {
      if (making || stage.current) return
      making = true
      inTurn(async () => {
        if (!wanted || gone) return
        const made = await latest.current.make(element)
        if (!wanted || gone) return made.dispose()
        stage.current = made
        made.resize()
        latest.current.ready?.(made)
        setLive(true)
        run()
      }).catch((problem) => {
        // The words around it say the same thing, so the page goes on without the picture
        console.warn('A 3D view could not start', problem)
      }).finally(() => { making = false })
    }
    const around = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { wanted = true; wake() } }, { rootMargin: '1200px' })
    const far = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting || !wanted) return
      wanted = false
      drop()
      setLive(false)
    }, { rootMargin: '4200px' })
    const sight = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; run() })
    around.observe(element)
    if (smallScreen()) far.observe(element)
    sight.observe(element)
    document.addEventListener('visibilitychange', run)
    return () => {
      gone = true
      for (const one of [size, around, far, sight]) one.disconnect()
      document.removeEventListener('visibilitychange', run)
      drop()
    }
  }, [canvas])

  return { stage, live }
}
