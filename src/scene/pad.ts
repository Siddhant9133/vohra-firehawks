import { BufferGeometry, CapsuleGeometry, CylinderGeometry, ExtrudeGeometry, LatheGeometry, Path, Shape, TorusGeometry, Vector2 } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { box, meshOf, roundCone, smoothMax, smoothMin } from './sdf'

export type Surface = 'shell' | 'touch' | 'dark' | 'rubber' | 'key' | 'arrow' | 'well' | 'ink' | 'glow' | 'ink0' | 'ink1' | 'ink2' | 'ink3'
export type PadPart = { surface: Surface; name: string; position: Float32Array; normal: Float32Array; index: Uint32Array | null; shade: Float32Array | null; at: [number, number, number] }

const STICK = { x: 0.5, y: -0.3, r: 0.245 }
const KEYS = { x: 1.05, y: 0.24, out: 0.2, r: 0.088 }
const ARROW = { out: 0.165 }

/** The body before anything is cut into it. x is across, y is away from the player, z is up. */
function hull(px: number, y: number, z: number) {
  const x = Math.abs(px)
  // The grips fall away towards the player, and the far edge rolls down to the triggers
  const bend = z + 0.17 * Math.max(0, -y - 0.05) ** 1.7 + 0.5 * Math.max(0, y - 0.38) ** 2
  let d = box(x, y - 0.1, bend + 0.02, 0.96, 0.5, 0.2, 0.17)
  d = smoothMin(d, box(x - 0.98, y - 0.17, bend + 0.01, 0.52, 0.47, 0.245, 0.24), 0.22)
  // Each grip is a bent finger: full where the palm sits, slim at the end
  const grip = smoothMin(
    roundCone(x, y, bend, 1.12, 0.08, -0.07, 1.222, -0.42, -0.05, 0.385, 0.312),
    roundCone(x, y, bend, 1.222, -0.42, -0.05, 1.29, -0.92, 0.0, 0.312, 0.218), 0.03)
  d = smoothMin(d, grip, 0.26)
  // A low collar round each stick
  return smoothMin(d, smoothMax(Math.hypot(x - STICK.x, y - STICK.y) - 0.335, Math.abs(bend + 0.02) - 0.205, 0.1), 0.1)
}
const arrowShape = (u: number, v: number, w: number, grow = 0) =>
  // u points at the middle of the cross, v goes across it
  smoothMax(box(u, v, w, 0.102 + grow, 0.078 + grow, 0.05, 0.026), (v + u - 0.112 - grow * 1.4) * 0.7, 0.022)
const quarter = (i: number) => Math.PI / 2 - (i * Math.PI) / 2
const COS = [0, 1, 0, -1]
const SIN = [1, 0, -1, 0]

function wells(px: number, y: number) {
  let d = 9
  if (Math.hypot(Math.abs(px) - KEYS.x, y - KEYS.y) > 0.42) return d
  for (let i = 0; i < 4; i++) {
    const c = COS[i]
    const s = SIN[i]
    if (px > 0) d = Math.min(d, Math.hypot(px - KEYS.x - c * KEYS.out, y - KEYS.y - s * KEYS.out) - KEYS.r - 0.013)
    else {
      const [u, v] = [px + KEYS.x - c * ARROW.out, y - KEYS.y - s * ARROW.out]
      d = Math.min(d, arrowShape(-c * u - s * v, Math.abs(-s * u + c * v), 0, 0.011))
    }
  }
  return d
}
/** The body with the wells for the sticks and the keys. */
function body(px: number, y: number, z: number) {
  const x = Math.abs(px)
  let d = hull(px, y, z)
  const r = Math.hypot(x - STICK.x, y - STICK.y)
  if (r < 0.6) d = smoothMax(d, -Math.max(r - STICK.r, -0.03 - z), 0.035)
  if (z > 0) d = smoothMax(d, -Math.max(wells(px, y), 0.1 - z), 0.012)
  return d
}
/** The darker middle: round the sticks and down to the front edge. */
function middle(px: number, y: number) {
  const x = Math.abs(px)
  let d = smoothMin(Math.hypot(x - STICK.x, y - STICK.y) - 0.355, box(x, y + 0.34, 0, 0.5, 0.3, 9, 0.1), 0.12)
  d = smoothMin(d, box(x, y + 0.7, 0, 0.72, 0.3, 9, 0.1), 0.22)
  // It runs on down the inside of each grip and ends in a point
  d = smoothMin(d, smoothMax(x - 1.0 - (-y - 0.45) * 0.2, y + 0.3, 0.12), 0.16)
  return d
}
const touch = (x: number, y: number) => box(x, y - 0.4, 0, 0.56 - (0.66 - y) * 0.13, 0.265, 9, 0.075)

export function top(x: number, y: number, solid = hull) {
  let z = 0.45
  for (let i = 0; i < 240; i++) {
    const d = solid(x, y, z)
    if (d < 0.0004) break
    z -= Math.max(0.0005, d * 0.4)
  }
  return z
}

/** Every part of the controller. `step` is the fineness in the same units as its size. */
export function padParts(step = 0.0165): PadPart[] {
  const parts: PadPart[] = []
  const add = (surface: Surface, geometry: BufferGeometry, name = '', at: [number, number, number] = [0, 0, 0], shaded = false) => {
    const position = geometry.attributes.position.array as Float32Array
    const normal = geometry.attributes.normal.array as Float32Array
    let shade: Float32Array | null = null
    if (shaded) {
      // How open each point is to the room: seams, wells and the roots of the grips go darker
      shade = new Float32Array(position.length)
      for (let n = 0; n < position.length; n += 3) {
        let closed = 0
        for (const [reach, weight] of [[0.02, 0.5], [0.05, 0.42], [0.11, 0.3], [0.2, 0.18]]) {
          const d = body(position[n] + normal[n] * reach, position[n + 1] + normal[n + 1] * reach, position[n + 2] + normal[n + 2] * reach)
          closed += weight * Math.max(0, 1 - Math.max(0, d) / reach)
        }
        shade.fill(Math.max(0.12, 1 - closed) ** 1.25, n, n + 3)
      }
    }
    parts.push({ surface, name, at, position, normal, index: geometry.index ? Uint32Array.from(geometry.index.array) : null, shade })
  }
  const size = { x: 1.75, y0: -1.38, y1: 0.86, z: 0.5 }
  const groove = 0.004
  add('shell', meshOf((x, y, z) => {
    const cut = smoothMax(body(x, y, z), groove - middle(x, y), 0.03)
    return z > 0 ? smoothMax(cut, groove - touch(x, y), 0.014) : cut
  }, size, step), '', [0, 0, 0], true)
  add('dark', meshOf((x, y, z) => smoothMax(body(x, y, z) + 0.008, middle(x, y), 0.03), size, step), '', [0, 0, 0], true)
  add('touch', meshOf((x, y, z) => smoothMax(smoothMax(hull(x, y, z) - 0.006, touch(x, y) + 0.016, 0.018), 0.02 - z, 0.01), { x: 0.66, y0: 0.08, y1: 0.74, z: 0.4 }, step), 'touch')
  // The light sits under the edge of the touch surface
  add('glow', meshOf((x, y, z) => Math.max(hull(x, y, z) + 0.016, touch(x, y) - 0.004, 0.08 - z), { x: 0.68, y0: 0.06, y1: 0.76, z: 0.4 }, step), 'light')
  // The floor of the wells
  const floors: BufferGeometry[] = []
  for (const side of [-1, 1]) floors.push(new CylinderGeometry(0.33, 0.33, 0.02, 48).rotateX(Math.PI / 2).translate(side * KEYS.x, KEYS.y, 0.1))

  for (const side of [-1, 1]) {
    const at: [number, number, number] = [side * STICK.x, STICK.y, 0.02]
    const name = side < 0 ? 'stick-left' : 'stick-right'
    const turned = (points: [number, number][], n = 72) => new LatheGeometry(points.map(([r, z]) => new Vector2(r, z)), n).rotateX(Math.PI / 2)
    // The dome that closes the well, and the neck
    add('dark', turned([[0.226, -0.04], [0.222, 0.02], [0.2, 0.065], [0.16, 0.098], [0.1, 0.115], [0.085, 0.13], [0.078, 0.165], [0.1, 0.2]]), name, at)
    // The cap: a hollow in the middle and a rim to push against
    add('rubber', turned([[0.09, 0.197], [0.15, 0.205], [0.17, 0.217], [0.176, 0.237], [0.172, 0.258], [0.158, 0.269], [0.142, 0.267], [0.126, 0.256], [0.07, 0.248], [0, 0.246]]), name, at)
    const grip: BufferGeometry[] = []
    for (let i = 0; i < 64; i++) {
      const angle = (i / 64) * Math.PI * 2
      grip.push(new CapsuleGeometry(0.0042, 0.026, 2, 6).rotateZ(Math.PI / 2).translate(0.153, 0, 0.2675).rotateZ(angle))
      grip.push(new CapsuleGeometry(0.005, 0.02, 2, 6).rotateX(Math.PI / 2).translate(0.1755, 0, 0.238).rotateZ(angle))
    }
    add('rubber', mergeGeometries(grip), name, at)

    // Shoulder button and trigger
    const shoulder = { x: 1.75, y0: 0.4, y1: 1.02, z: 0.5 }
    add('dark', meshOf((x, y, z) => box(x - side * 1.02, y - 0.66 + (Math.abs(x) - 0.98) ** 2 * 0.42, z - 0.045, 0.31, 0.075, 0.065, 0.05), shoulder, step))
    add('dark', meshOf((x, y, z) => box(x - side * 1.03, y - 0.68 - Math.max(0, -z - 0.05) * 0.5 + (Math.abs(x) - 0.98) ** 2 * 0.42, z + 0.19, 0.27, 0.15, 0.13, 0.09), shoulder, step))
    const s = top(side * 0.735, 0.5)
    add('key', mergeGeometries([new CapsuleGeometry(0.021, 0.085, 6, 18)]).rotateZ(side * -0.13).translate(side * 0.725, 0.5, s - 0.004))
    const lines = [-0.018, 0, 0.018].map((y) => new CapsuleGeometry(0.0028, 0.03, 2, 5).rotateZ(Math.PI / 2).translate(side * 0.71, 0.64 + y, top(side * 0.71, 0.64 + y)))
    add('ink', mergeGeometries(lines))
  }

  glyphs().forEach((glyph, i) => {
    const angle = quarter(i)
    const [x, y] = [KEYS.x + Math.cos(angle) * KEYS.out, KEYS.y + Math.sin(angle) * KEYS.out]
    const z = top(x, y)
    const name = `key-${i}`
    const r = KEYS.r
    add('key', new LatheGeometry(([[r, -0.12], [r, 0.022], [r * 0.965, 0.036], [r * 0.88, 0.045], [r * 0.6, 0.051], [0, 0.054]] as const).map(([a, b]) => new Vector2(a, b)), 56).rotateX(Math.PI / 2), name, [x, y, z])
    add(`ink${i}` as Surface, glyph.translate(0, 0, 0.05), name, [x, y, z])
    // And the four arrows on the other side
    const [c, s] = [Math.cos(angle), Math.sin(angle)]
    const [ax, ay] = [-KEYS.x + c * ARROW.out, KEYS.y + s * ARROW.out]
    const az = top(ax, ay)
    add('arrow', meshOf((u, v, w) => arrowShape(-c * u - s * v, Math.abs(-s * u + c * v), w), { x: 0.15, y0: -0.15, y1: 0.15, z: 0.08 }, 0.0075), `arrow-${i}`, [ax, ay, az - 0.012])
    const mark = new Shape([new Vector2(-0.02, -0.012), new Vector2(0.02, -0.012), new Vector2(0, 0.018)])
    add('ink', new ExtrudeGeometry(mark, { depth: 0.002, bevelEnabled: false }).rotateZ(angle - Math.PI / 2).translate(c * 0.035, s * 0.035, 0.0385), `arrow-${i}`, [ax, ay, az])
  })
  add('well', mergeGeometries(floors))

  // Speaker holes, the bird as the home key, and the mute key under it
  const holes: BufferGeometry[] = []
  for (const [row, count] of [[0, 7], [1, 8], [2, 7]] as const)
    for (let i = 0; i < count; i++) {
      const [x, y] = [(i - (count - 1) / 2) * 0.034, 0.045 - row * 0.03]
      holes.push(new CylinderGeometry(0.0082, 0.0082, 0.004, 12).rotateX(Math.PI / 2).translate(x, y, top(x, y) - (middle(x, y) < 0 ? 0.007 : 0) + 0.0005))
    }
  add('well', mergeGeometries(holes))
  add('key', new CylinderGeometry(0.066, 0.07, 0.014, 48).rotateX(Math.PI / 2).translate(0, -0.2, top(0, -0.2) - 0.004))
  add('ink', bird(0.0044).translate(0, -0.2, top(0, -0.2) + 0.0035))
  add('key', new CapsuleGeometry(0.013, 0.06, 4, 12).rotateZ(Math.PI / 2).translate(0, -0.35, top(0, -0.35) - 0.01))
  return parts
}

/** The firehawk from Mark.tsx, as a flat plate. */
function bird(scale: number) {
  const paths = [
    'M1 5c15 0 25 6 31 17l-1 9C22 23 13 20 6 21 3 16 1 11 1 5Z', 'M8 26c9-1 17 3 23 10l-2 7c-6-5-11-6-17-5-2-4-4-8-4-12Z', 'M15 43c5-1 9 0 13 4l-6 8c-3-3-6-7-7-12Z',
    'M35 14c9-6 20-4 26 5l3 9c-3-1-5-2-7-2-3 0-5 2-7 5-3 13-13 24-31 29 9-8 13-15 14-24 0-8-3-15 2-22Z',
  ]
  const shapes = paths.map((path) => {
    const shape = new Shape()
    let [x, y] = [0, 0]
    for (const [, kind, list] of path.matchAll(/([McClLZ])([^McClLZ]*)/g)) {
      const n = (list.match(/-?\d+/g) ?? []).map(Number)
      const many = kind === 'c' || kind === 'C' ? 6 : 2
      for (let i = 0; i < n.length; i += many) {
        const [ox, oy] = kind === 'c' || kind === 'l' ? [x, y] : [0, 0]
        const p = n.slice(i, i + many).map((value, k) => value + (k % 2 ? oy : ox))
        x = p[many - 2]
        y = p[many - 1]
        if (kind === 'M') shape.moveTo(x, -y)
        else if (many === 2) shape.lineTo(x, -y)
        else shape.bezierCurveTo(p[0], -p[1], p[2], -p[3], x, -y)
      }
    }
    return shape
  })
  shapes[3].holes.push(new Path([new Vector2(48, -19), new Vector2(52.5, -18), new Vector2(57, -21)]))
  return new ExtrudeGeometry(shapes, { depth: 0.6, bevelEnabled: false, curveSegments: 8 }).translate(-32, 32, 0).scale(scale * 0.42, scale * 0.42, 0.004)
}

/** Triangle, circle, cross and square, drawn as thin rounded lines. */
function glyphs() {
  const r = 0.05
  const t = 0.0062
  const bar = (length: number, x: number, y: number, angle: number) => new CapsuleGeometry(t, length, 3, 8).rotateZ(angle).translate(x, y, 0)
  const side = r * 1.6
  const middle = (side * Math.sqrt(3)) / 4
  return [
    mergeGeometries([bar(side, 0, -middle / 1.5, Math.PI / 2), bar(side, side / 4, middle / 3, Math.PI / 6), bar(side, -side / 4, middle / 3, -Math.PI / 6)]),
    new TorusGeometry(r * 0.85, t, 8, 36),
    mergeGeometries([bar(r * 1.9, 0, 0, Math.PI / 4), bar(r * 1.9, 0, 0, -Math.PI / 4)]),
    mergeGeometries([bar(r * 1.5, 0, r * 0.75, Math.PI / 2), bar(r * 1.5, 0, -r * 0.75, Math.PI / 2), bar(r * 1.5, r * 0.75, 0, 0), bar(r * 1.5, -r * 0.75, 0, 0)]),
  ]
}
