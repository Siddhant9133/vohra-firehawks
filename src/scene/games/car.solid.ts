import { box, meshOf, smoothMax, smoothMin } from '../sdf'

export type CarPart = { surface: 'paint' | 'glass' | 'under'; position: Float32Array; normal: Float32Array; index: Uint32Array }

const AXLES = [-1.37, 1.33]
/** A low two-door in metres: x across, y up, the nose at -z. */
const step = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t) }

function cabin(x: number, y: number, z: number) {
  let d = box(x, y - 0.86, z - 0.28, 0.8, 0.375, 1.75, 0.16)
  d = smoothMax(d, (x + (y - 0.86) * 0.52 - 0.735) * 0.88, 0.09)
  d = smoothMax(d, (y - 0.84) * 0.86 - (z + 1.02) * 0.5, 0.1)
  d = smoothMax(d, (y - 1.26) * 0.93 + (z - 0.42) * 0.31, 0.24)
  return smoothMax(d, y - 1.225, 0.1)
}
function lower(x: number, y: number, z: number) {
  const pinch = 0.075 * Math.abs(z / 2.2) ** 5 + 0.045 * (1 - step(0.25, 0.6, y)) - 0.03 * step(0.5, 1.6, z)
  let d = box(x + pinch, y - 0.5, z, 0.94, 0.33, 2.24, 0.15)
  // The bonnet falls away to the nose, and the tail ends in a sharp lip
  const top = 0.6 + 0.2 * step(-2.3, -0.7, z) + 0.075 * step(1.0, 2.2, z)
  d = smoothMax(d, (y - top) * 0.95, 0.07)
  for (const at of AXLES) {
    const arch = Math.max(Math.hypot((y - 0.36) * 1.02, z - at) - 0.5, Math.abs(x) - 0.965, 0.42 - x)
    d = smoothMin(d, smoothMax(arch, y - 0.82, 0.08), 0.11)
  }
  // Deep sides, drawn in between the wheels
  d = smoothMax(d, -box(x - 1.06, y - 0.4, z + 0.05, 0.13, 0.14, 0.82, 0.1), 0.12)
  return d
}
function cut(x: number, y: number, z: number, d: number) {
  for (const at of AXLES) d = smoothMax(d, -Math.max(Math.hypot(y - 0.345, z - at) - 0.392, 0.56 - x), 0.018)
  // The recess across the tail, where the lights sit
  return smoothMax(d, -box(x, y - 0.67, z - 2.27, 0.8, 0.062, 0.075, 0.02), 0.012)
}
const glassy = (y: number, z: number) => Math.max(0.875 - y, y - 1.135 - 0.05 * step(0.6, -0.5, z))

export function carParts(): CarPart[] {
  const size = { x: 1.02, y0: 0.08, y1: 1.32, z: 2.36 }
  const part = (surface: CarPart['surface'], solid: (x: number, y: number, z: number) => number, fine: number): CarPart => {
    const g = meshOf(solid, size, fine)
    return { surface, position: g.attributes.position.array as Float32Array, normal: g.attributes.normal.array as Float32Array, index: Uint32Array.from(g.index!.array) }
  }
  return [
    part('paint', (px, y, z) => { const x = Math.abs(px); return smoothMax(cut(x, y, z, smoothMin(lower(x, y, z), cabin(x, y, z), 0.05)), 0.185 - y, 0.03) }, 0.034),
    part('glass', (px, y, z) => { const x = Math.abs(px); return smoothMax(cabin(x, y, z) - 0.006, glassy(y, z), 0.012) }, 0.034),
    part('under', (px, y, z) => { const x = Math.abs(px); return Math.max(cut(x, y, z, box(x, y - 0.24, z, 0.88, 0.12, 2.2, 0.04))) }, 0.045),
  ]
}
