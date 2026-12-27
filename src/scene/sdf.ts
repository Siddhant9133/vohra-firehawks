import { BufferAttribute, BufferGeometry } from 'three'

/** Distance to a solid at a point: negative inside. Soft shapes are far easier to describe this way than with triangles. */
type Solid = (x: number, y: number, z: number) => number

export const smoothMin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k
  return Math.min(a, b) - h * h * k * 0.25
}
export const smoothMax = (a: number, b: number, k: number) => -smoothMin(-a, -b, k)

export function box(x: number, y: number, z: number, w: number, h: number, d: number, r: number) {
  const qx = Math.abs(x) - w + r
  const qy = Math.abs(y) - h + r
  const qz = Math.abs(z) - d + r
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r
}

/** Two balls of different size and the skin stretched between them. */
export function roundCone(x: number, y: number, z: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r1: number, r2: number) {
  const [dx, dy, dz] = [bx - ax, by - ay, bz - az]
  const [px, py, pz] = [x - ax, y - ay, z - az]
  const l2 = dx * dx + dy * dy + dz * dz
  const rr = r1 - r2
  const a2 = l2 - rr * rr
  const along = px * dx + py * dy + pz * dz
  const rest = along - l2
  const x2 = (px * l2 - dx * along) ** 2 + (py * l2 - dy * along) ** 2 + (pz * l2 - dz * along) ** 2
  const y2 = along * along * l2
  const z2 = rest * rest * l2
  const k = Math.sign(rr) * rr * rr * x2
  if (Math.sign(rest) * a2 * z2 > k) return Math.sqrt(x2 + z2) / l2 - r2
  if (Math.sign(along) * a2 * y2 < k) return Math.sqrt(x2 + y2) / l2 - r1
  return (Math.sqrt((x2 * a2) / l2) + along * rr) / l2 - r1
}

/** Turns a solid into triangles (surface nets), with normals taken from the solid itself. */
export function meshOf(solid: Solid, size: { x: number; y0: number; y1: number; z: number }, step: number) {
  const nx = Math.ceil((size.x * 2) / step) + 1
  const ny = Math.ceil((size.y1 - size.y0) / step) + 1
  const nz = Math.ceil((size.z * 2) / step) + 1
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k)
  const X = (i: number) => -size.x + i * step
  const Y = (j: number) => size.y0 + j * step
  const Z = (k: number) => -size.z + k * step

  // Most blocks are far from the surface: one sample in the middle settles all 216 points
  const field = new Float32Array(nx * ny * nz).fill(1)
  const B = 6
  const reach = step * B * 1.3
  for (let k = 0; k < nz; k += B)
    for (let j = 0; j < ny; j += B)
      for (let i = 0; i < nx; i += B) {
        const middle = solid(X(i + B / 2), Y(j + B / 2), Z(k + B / 2))
        const far = Math.abs(middle) > reach
        for (let c = k; c < Math.min(nz, k + B); c++)
          for (let b = j; b < Math.min(ny, j + B); b++)
            for (let a = i; a < Math.min(nx, i + B); a++) field[at(a, b, c)] = far ? middle : solid(X(a), Y(b), Z(c))
      }

  const vertex = new Int32Array(nx * ny * nz).fill(-1)
  const positions: number[] = []
  const triangles: number[] = []
  const corner = new Float32Array(8)
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let inside = 0
        for (let n = 0; n < 8; n++) if ((corner[n] = field[at(i + (n & 1), j + ((n >> 1) & 1), k + (n >> 2))]) < 0) inside++
        if (inside === 0 || inside === 8) continue
        let [sx, sy, sz, count] = [0, 0, 0, 0]
        for (let n = 0; n < 8; n++)
          for (const axis of [1, 2, 4]) {
            if (n & axis || corner[n] < 0 === corner[n | axis] < 0) continue
            const t = corner[n] / (corner[n] - corner[n | axis])
            sx += (n & 1) + (axis === 1 ? t : 0)
            sy += ((n >> 1) & 1) + (axis === 2 ? t : 0)
            sz += (n >> 2) + (axis === 4 ? t : 0)
            count++
          }
        vertex[at(i, j, k)] = positions.length / 3
        positions.push(X(i) + (sx / count) * step, Y(j) + (sy / count) * step, Z(k) + (sz / count) * step)
      }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return
    if (flip) triangles.push(a, c, b, b, c, d)
    else triangles.push(a, b, c, c, b, d)
  }
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const here = field[at(i, j, k)] < 0
        if (here !== field[at(i + 1, j, k)] < 0) quad(vertex[at(i, j - 1, k - 1)], vertex[at(i, j, k - 1)], vertex[at(i, j - 1, k)], vertex[at(i, j, k)], !here)
        if (here !== field[at(i, j + 1, k)] < 0) quad(vertex[at(i - 1, j, k - 1)], vertex[at(i, j, k - 1)], vertex[at(i - 1, j, k)], vertex[at(i, j, k)], here)
        if (here !== field[at(i, j, k + 1)] < 0) quad(vertex[at(i - 1, j - 1, k)], vertex[at(i, j - 1, k)], vertex[at(i - 1, j, k)], vertex[at(i, j, k)], !here)
      }

  const normals = new Float32Array(positions.length)
  const e = step * 0.35
  for (let n = 0; n < positions.length; n += 3) {
    // Two steps along the slope put every point exactly on the surface
    for (let pass = 0; pass < 3; pass++) {
      const [x, y, z] = [positions[n], positions[n + 1], positions[n + 2]]
      const gx = solid(x + e, y, z) - solid(x - e, y, z)
      const gy = solid(x, y + e, z) - solid(x, y - e, z)
      const gz = solid(x, y, z + e) - solid(x, y, z - e)
      const length = Math.hypot(gx, gy, gz) || 1
      normals.set([gx / length, gy / length, gz / length], n)
      if (pass === 2) break
      const d = Math.max(-step, Math.min(step, (solid(x, y, z) * 2 * e) / length))
      positions[n] -= (gx / length) * d
      positions[n + 1] -= (gy / length) * d
      positions[n + 2] -= (gz / length) * d
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('normal', new BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array((positions.length / 3) * 2), 2))
  geometry.setIndex(new BufferAttribute(new Uint32Array(triangles), 1))
  return geometry
}
