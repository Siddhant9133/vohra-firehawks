import { carParts } from './games/car.solid'
import { bodyMesh } from './games/body.solid'
import { padParts } from './pad'

/** The three things that are worked out as solids first. It takes a moment, so it happens away from the page. */
onmessage = ({ data }: MessageEvent<'pad' | 'padSmall' | 'body' | 'car'>) => {
  const made = data === 'body' ? bodyMesh() : data === 'car' ? carParts() : padParts(data === 'pad' ? 0.0195 : 0.025)
  const buffers = new Set<ArrayBufferLike>()
  for (const part of [made].flat()) for (const list of Object.values(part)) if (ArrayBuffer.isView(list)) buffers.add(list.buffer)
  postMessage(made, { transfer: [...buffers] as ArrayBuffer[] })
}
