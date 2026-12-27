/** Tells each pane of glass on screen where the pointer is, so that its light can follow. */
export function followPointer() {
  if (!matchMedia('(hover: hover)').matches) return
  let frame = 0
  let at = { x: 0, y: 0 }
  const move = (event: PointerEvent) => {
    at = { x: event.clientX, y: event.clientY }
    frame ||= requestAnimationFrame(() => {
      frame = 0
      for (const pane of document.querySelectorAll<HTMLElement>('.pane')) {
        const box = pane.getBoundingClientRect()
        if (box.bottom < -400 || box.top > innerHeight + 400) continue
        pane.style.setProperty('--x', `${at.x - box.left}px`)
        pane.style.setProperty('--y', `${at.y - box.top}px`)
      }
    })
  }
  addEventListener('pointermove', move, { passive: true })
  return () => {
    cancelAnimationFrame(frame)
    removeEventListener('pointermove', move)
  }
}
