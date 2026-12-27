/** Tells the pane of glass under the pointer where the pointer is, so that its light can follow. */
export function followPointer() {
  if (!matchMedia('(hover: hover)').matches) return
  let frame = 0
  let last: PointerEvent | null = null
  const move = (event: PointerEvent) => {
    last = event
    frame ||= requestAnimationFrame(() => {
      frame = 0
      const pane = (last?.target as Element | null)?.closest?.<HTMLElement>('.pane')
      if (!pane || !last) return
      const box = pane.getBoundingClientRect()
      pane.style.setProperty('--x', `${last.clientX - box.left}px`)
      pane.style.setProperty('--y', `${last.clientY - box.top}px`)
    })
  }
  addEventListener('pointermove', move, { passive: true })
  return () => {
    cancelAnimationFrame(frame)
    removeEventListener('pointermove', move)
  }
}
