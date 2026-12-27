import { padParts } from './pad'

const parts = padParts()
const buffers = new Set<ArrayBufferLike>()
for (const part of parts) for (const list of [part.position, part.normal, part.index]) if (list) buffers.add(list.buffer)
postMessage(parts, { transfer: [...buffers] as ArrayBuffer[] })
