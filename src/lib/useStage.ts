import { useEffect, useRef, useState, type RefObject } from 'react'

type Stage = { resize(): void; start(): void; stop(): void; dispose(): void }

/**
 * Runs a drawing on a canvas only while it is worth it: made when the visitor gets near, moving while on screen,
 * and thrown away when it is far behind, so that a phone never holds more than two or three of them.
 */
export function useStage<S extends Stage>(canvas: RefObject<HTMLCanvasElement | null>, make: (canvas: HTMLCanvasElement) => Promise<S>, ready?: (stage: S) => void) {
  const stage = useRef<S | null>(null)
  const [live, setLive] = useState(false)
  const latest = useRef({ make, ready })
  latest.current = { make, ready }

  useEffect(() => {
    const element = canvas.current!
    let near = false
    let inView = false
    let making = false
    const run = () => (inView && !document.hidden ? stage.current?.start() : stage.current?.stop())
    const size = new ResizeObserver(() => stage.current?.resize())
    size.observe(element)
    const wake = async () => {
      if (making || stage.current) return
      making = true
      try {
        const made = await latest.current.make(element)
        making = false
        if (!near) return made.dispose()
        stage.current = made
        made.resize()
        latest.current.ready?.(made)
        setLive(true)
        run()
      } catch (problem) {
        // The words around it say the same thing, so the page goes on without the picture
        making = false
        console.warn('A 3D view could not start', problem)
      }
    }
    const around = new IntersectionObserver(([entry]) => {
      near = entry.isIntersecting
      if (near) void wake()
      else if (stage.current) {
        stage.current.dispose()
        stage.current = null
        setLive(false)
      }
    }, { rootMargin: '1100px' })
    const sight = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; run() })
    around.observe(element)
    sight.observe(element)
    document.addEventListener('visibilitychange', run)
    return () => {
      near = false
      size.disconnect()
      around.disconnect()
      sight.disconnect()
      document.removeEventListener('visibilitychange', run)
      stage.current?.dispose()
      stage.current = null
    }
  }, [canvas])

  return { stage, live }
}
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
export const smallScreen = () => Math.min(innerWidth, innerHeight) < 700 || matchMedia('(hover: none)').matches
