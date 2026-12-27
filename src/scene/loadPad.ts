import { smallScreen } from '../lib/useStage'
import type { Body } from './games/body.solid'
import type { CarPart } from './games/car.solid'
import type { PadPart } from './pad'

const made = new Map<string, Promise<unknown>>()
function solid<T>(name: string) {
  let one = made.get(name)
  if (!one) {
    one = new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./shapes.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = (event) => { resolve(event.data); worker.terminate() }
      worker.onerror = (event) => { made.delete(name); reject(event); worker.terminate() }
      worker.postMessage(name)
    })
    made.set(name, one)
  }
  return one as Promise<T>
}
/** Geometry worked out once and away from the page. */
export const loadPad = () => solid<PadPart[]>(smallScreen() ? 'padSmall' : 'pad')
export const loadBody = () => solid<Body>('body')
export const loadCar = () => solid<CarPart[]>('car')
