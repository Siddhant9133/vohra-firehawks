import type { PadPart } from './pad'

let parts: Promise<PadPart[]> | undefined

/** The controller's geometry, worked out once and away from the page. */
export function loadPad() {
  parts ??= new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./pad.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (event: MessageEvent<PadPart[]>) => { resolve(event.data); worker.terminate() }
    worker.onerror = (event) => { reject(event); worker.terminate() }
  })
  return parts
}
