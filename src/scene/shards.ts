import { Shape } from 'three'

/** Points in panel pixels, y down. Every shard is convex. */
export type Point = [x: number, y: number]
type Polygon = Point[]

/** Keeps the side of a polygon where p·u is at most c. */
function clip(polygon: Polygon, ux: number, uy: number, c: number): Polygon {
  const out: Polygon = []
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length]
    const da = a[0] * ux + a[1] * uy - c
    const db = b[0] * ux + b[1] * uy - c
    if (da <= 0) out.push(a)
    if (da * db < 0) out.push([a[0] + ((b[0] - a[0]) * da) / (da - db), a[1] + ((b[1] - a[1]) * da) / (da - db)])
  })
  return out
}

const area = (polygon: Polygon) => Math.abs(polygon.reduce((sum, [x, y], i) => {
  const [u, v] = polygon[(i + 1) % polygon.length]
  return sum + x * v - u * y
}, 0)) / 2

/** Moves every edge of a polygon inwards by d. */
export function inset(polygon: Polygon, d: number) {
  const cx = polygon.reduce((sum, p) => sum + p[0], 0) / polygon.length
  const cy = polygon.reduce((sum, p) => sum + p[1], 0) / polygon.length
  let out = polygon
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length]
    let nx = b[1] - a[1]
    let ny = a[0] - b[0]
    const length = Math.hypot(nx, ny)
    if (length < 1e-6) return
    const out1 = (cx - a[0]) * nx + (cy - a[1]) * ny > 0 ? -1 : 1
    nx *= out1 / length
    ny *= out1 / length
    out = clip(out, nx, ny, a[0] * nx + a[1] * ny - d)
  })
  return out
}

/** A crack runs out from the impact at each angle. `ring` breaks a shard once more, at that share of the panel height. */
export type Crack = { angle: number; ring: number }
const wide: Crack[] = [{ angle: -152, ring: 0.42 }, { angle: -98, ring: 0 }, { angle: -40, ring: 0.36 }, { angle: 18, ring: 0 }, { angle: 74, ring: 0.3 }, { angle: 147, ring: 0 }]
const tall: Crack[] = [{ angle: -160, ring: 0 }, { angle: -18, ring: 0 }, { angle: 38, ring: 0.2 }, { angle: 96, ring: 0 }, { angle: 146, ring: 0 }]

export function cracks(portrait: boolean, loose = 0): Crack[] {
  // The two that run towards the headline and the buttons may only turn away from them
  const turn = (angle: number) => (!portrait && Math.abs(angle) > 120 ? Math.random() * -0.35 * Math.sign(angle) : Math.random() - 0.5)
  return (portrait ? tall : wide).map(({ angle, ring }) => ({ angle: angle + turn(angle) * 34 * loose, ring: ring && ring * (1 + (Math.random() - 0.5) * 0.6 * loose) }))
}

export function shatter(width: number, height: number, [px, py]: Point, lines: Crack[], hole: number): Polygon[] {
  const shards: Polygon[] = []
  const rad = Math.PI / 180
  lines.forEach((line, i) => {
    const a = line.angle * rad
    const b = lines[(i + 1) % lines.length].angle * rad + (i === lines.length - 1 ? Math.PI * 2 : 0)
    let shard: Polygon = [[0, 0], [width, 0], [width, height], [0, height]]
    shard = clip(shard, Math.sin(a), -Math.cos(a), px * Math.sin(a) - py * Math.cos(a))
    shard = clip(shard, -Math.sin(b), Math.cos(b), -px * Math.sin(b) + py * Math.cos(b))
    const mx = Math.cos((a + b) / 2)
    const my = Math.sin((a + b) / 2)
    const from = px * mx + py * my
    // The missing piece in the middle, where the ball sits
    shard = clip(shard, -mx, -my, -(from + hole * Math.cos((b - a) / 2)))
    if (line.ring) {
      const ring = from + line.ring * height + hole * 0.4
      // Broken at a slant, because glass is never tidy
      const slant = ((i % 2 ? 1 : -1) * 0.16)
      const [sx, sy] = [mx - my * slant, my + mx * slant]
      const at = ring + slant * (-px * my + py * mx)
      const pieces = [clip(shard, sx, sy, at), clip(shard, -sx, -sy, -at)]
      // A sliver would look like a mistake, so such a shard stays whole
      shards.push(...(pieces.every((piece) => area(piece) > width * height * 0.012) ? pieces : [shard]))
    } else shards.push(shard)
  })
  return shards
}

/** A three.js outline of a polygon with soft corners, around (cx, cy) and with y up. */
export function outline(polygon: Polygon, cx: number, cy: number, radius: number) {
  const points = polygon.filter((p, i) => {
    const q = polygon[(i + 1) % polygon.length]
    return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1
  }).map(([x, y]) => [x - cx, cy - y])
  const shape = new Shape()
  points.forEach((p, i) => {
    const before = points[(i - 1 + points.length) % points.length]
    const after = points[(i + 1) % points.length]
    const l1 = Math.hypot(before[0] - p[0], before[1] - p[1])
    const l2 = Math.hypot(after[0] - p[0], after[1] - p[1])
    const r = Math.min(radius, l1 * 0.45, l2 * 0.45)
    const start = [p[0] + ((before[0] - p[0]) / l1) * r, p[1] + ((before[1] - p[1]) / l1) * r]
    const end = [p[0] + ((after[0] - p[0]) / l2) * r, p[1] + ((after[1] - p[1]) / l2) * r]
    if (i === 0) shape.moveTo(start[0], start[1])
    else shape.lineTo(start[0], start[1])
    shape.quadraticCurveTo(p[0], p[1], end[0], end[1])
  })
  shape.closePath()
  return shape
}
