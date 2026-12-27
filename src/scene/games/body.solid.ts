import { meshOf, roundCone, smoothMin } from '../sdf'

/** What a point of the body is made of; the kit gives each its colour. */
export const CLOTH = ['skin', 'shirt', 'trim', 'shorts', 'socks', 'boots', 'hair'] as const
export type Body = { position: Float32Array; normal: Float32Array; index: Uint32Array; cloth: Uint8Array; bone: Uint16Array; weight: Float32Array }

/** Joints of a footballer 1.8 m tall, standing at the origin and facing -z. `side` is +1 for the right. */
export const JOINT = {
  hips: [0, 0.95, 0], spine: [0, 1.06, 0], head: [0, 1.5, 0], shoulder: [0.185, 1.43, 0], elbow: [0.275, 1.16, 0], hand: [0.325, 0.88, -0.02], hip: [0.095, 0.93, 0], knee: [0.108, 0.5, -0.01], ankle: [0.112, 0.085, 0.01], toe: [0.12, 0.04, -0.16],
} as const
/** The order of the bones: hips, spine, head, then each limb left and right. */
export const BONES = ['hips', 'spine', 'head', 'armL', 'armR', 'foreL', 'foreR', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR'] as const

function regions(px: number, y: number, z: number): [number, number][] {
  const x = Math.abs(px)
  const chest = smoothMin(roundCone(x, y, z * 1.22, 0.085, 1.35, 0, 0.05, 1.0, 0, 0.118, 0.108), roundCone(x, y, z, 0.05, 1.42, 0.01, 0.18, 1.42, 0, 0.07, 0.062), 0.07)
  const sleeve = roundCone(x, y, z, 0.185, 1.42, 0, 0.242, 1.25, 0, 0.066, 0.068)
  const arm = smoothMin(roundCone(x, y, z, 0.235, 1.28, 0, 0.275, 1.16, 0, 0.044, 0.038), roundCone(x, y, z, 0.275, 1.16, 0, 0.318, 0.92, -0.015, 0.041, 0.027), 0.02)
  const hand = roundCone(x, y, z, 0.322, 0.895, -0.018, 0.33, 0.815, -0.03, 0.032, 0.024)
  const neck = roundCone(x, y, z, 0, 1.44, 0.012, 0, 1.56, 0, 0.062, 0.054)
  const head = smoothMin(roundCone(x, y, z, 0, 1.695, 0.008, 0, 1.605, -0.03, 0.098, 0.062), roundCone(x, y, z, 0, 1.655, -0.095, 0, 1.63, -0.105, 0.014, 0.017), 0.03)
  const hair = Math.max(roundCone(x, y, z, 0, 1.705, 0.014, 0, 1.64, 0.022, 0.104, 0.09), 1.672 - y - z * 1.1)
  const shorts = smoothMin(roundCone(x, y, z * 1.12, 0.055, 1.0, 0.005, 0.085, 0.9, 0.01, 0.112, 0.118), roundCone(x, y, z, 0.092, 0.9, 0.005, 0.118, 0.61, -0.004, 0.106, 0.096), 0.04)
  const leg = smoothMin(roundCone(x, y, z, 0.1, 0.72, 0, 0.108, 0.5, -0.008, 0.076, 0.052), roundCone(x, y, z, 0.108, 0.5, -0.008, 0.109, 0.42, 0, 0.052, 0.05), 0.02)
  const sock = smoothMin(roundCone(x, y, z, 0.109, 0.43, 0, 0.112, 0.1, 0.012, 0.052, 0.038), roundCone(x, y, z, 0.112, 0.35, 0.026, 0.112, 0.24, 0.018, 0.042, 0.03), 0.03)
  const boot = smoothMin(roundCone(x, y, z, 0.112, 0.055, 0.03, 0.119, 0.04, -0.15, 0.047, 0.036), roundCone(x, y, z, 0.112, 0.1, 0.012, 0.112, 0.05, 0.02, 0.043, 0.046), 0.03)
  return [[Math.min(arm, hand, smoothMin(neck, head, 0.03), leg), 0], [smoothMin(chest, sleeve, 0.045), 1], [shorts, 3], [sock, 4], [boot, 5], [hair, 6]]
}
const solid = (x: number, y: number, z: number) => regions(x, y, z).reduce((d, [one]) => smoothMin(d, one, 0.008), 9)

export function bodyMesh(): Body {
  const geometry = meshOf(solid, { x: 0.42, y0: -0.05, y1: 1.86, z: 0.26 }, 0.0165)
  const position = geometry.attributes.position.array as Float32Array
  const n = position.length / 3
  const cloth = new Uint8Array(n)
  const bone = new Uint16Array(n * 4)
  const weight = new Float32Array(n * 4)
  const way = (a: readonly number[], b: readonly number[], side = 0) => ({ a, b, side })
  const { hips, spine, head, shoulder, elbow, hand, hip, knee, ankle, toe } = JOINT
  const bones = [way(hips, spine), way(spine, [0, 1.42, 0]), way(head, [0, 1.75, 0]), ...([[shoulder, elbow], [elbow, hand], [hip, knee], [knee, ankle], [ankle, toe]] as const).flatMap(([a, b]) => [way(a, b, -1), way(a, b, 1)])]
  for (let i = 0; i < n; i++) {
    const [x, y, z] = position.subarray(i * 3, i * 3 + 3)
    const [, kind] = regions(x, y, z).reduce((best, one) => (one[0] < best[0] ? one : best))
    const ax = Math.abs(x)
    // A stripe down the side, the collar and the ends of the sleeves
    cloth[i] = kind === 1 && (y > 1.462 || (ax > 0.2 && y < 1.215) || (y < 1.3 && ax > 0.118 && ax < 0.165 && Math.abs(z) < 0.022)) ? 2 : kind
    const pull = bones.map(({ a, b, side }, which) => {
      if (side && side !== Math.sign(x)) return [0, which]
      const [bx, by, bz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
      const t = Math.max(0, Math.min(1, ((ax - a[0]) * bx + (y - a[1]) * by + (z - a[2]) * bz) / (bx * bx + by * by + bz * bz)))
      const d = Math.hypot(ax - a[0] - bx * t, y - a[1] - by * t, z - a[2] - bz * t)
      // The trunk is thicker than its bone
      return [1 / (Math.max(0, d - (which < 2 ? 0.07 : 0)) + 0.012) ** 5, which]
    }).sort((a, b) => b[0] - a[0]).slice(0, 4)
    const sum = pull.reduce((total, [w]) => total + w, 0)
    pull.forEach(([w, which], k) => { bone[i * 4 + k] = which; weight[i * 4 + k] = w / sum })
  }
  return { position, normal: geometry.attributes.normal.array as Float32Array, index: Uint32Array.from(geometry.index!.array), cloth, bone, weight }
}
