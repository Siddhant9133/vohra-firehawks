import {
  BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, Color, Euler, Group, Matrix4, Mesh,
  MeshPhysicalMaterial, Quaternion, RepeatWrapping, SRGBColorSpace, SphereGeometry, Vector3,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { PadPart, Surface } from './pad'

export const EMBER = '#ff4a1c'
export const PULSE = '#5b7cff'

const place = (geometry: BufferGeometry, x: number, y: number, z: number, turn = new Quaternion(), scale = 1) =>
  geometry.applyMatrix4(new Matrix4().compose(new Vector3(x, y, z), turn, new Vector3(scale, scale, scale)))

/** Repeatable noise, so that the leather looks the same on every visit. */
export function dice(seed: number) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function sheet(width: number, height: number, draw: (c: CanvasRenderingContext2D) => void, color: boolean) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d')!)
  const texture = new CanvasTexture(canvas)
  if (color) texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

/** A match ball of radius 1: lacquered leather, a raised seam with six rows of stitches, foil lettering. `detail` is 1 for a close look. */
export function makeBall(detail = 1) {
  const [W, H] = [Math.round(2048 * detail), Math.round(1024 * detail)]
  const ball = new Group()
  const random = dice(7)
  const leather = sheet(W, H, (c) => {
    c.scale(detail, detail)
    c.fillStyle = '#8d1410'
    c.fillRect(0, 0, 2048, 1024)
    for (let i = 0; i < 900; i++) {
      const r = 20 + random() * 120
      const x = random() * 2048
      const y = random() * 1024
      const g = c.createRadialGradient(x, y, 0, x, y, r)
      const tone = random() < 0.5 ? '40 0 0' : '200 40 26'
      g.addColorStop(0, `rgb(${tone} / .07)`)
      g.addColorStop(1, `rgb(${tone} / 0)`)
      c.fillStyle = g
      c.fillRect(x - r, y - r, r * 2, r * 2)
    }
    c.fillStyle = '#e2b36b'
    c.textAlign = 'center'
    for (const x of [512, 1536]) {
      c.font = "800 62px 'Archivo Variable', Arial, sans-serif"
      c.fillText('FIREHAWKS', x, 318)
      c.font = "600 26px 'Archivo Variable', Arial, sans-serif"
      c.fillText('V O H R A', x, 254)
    }
  }, true)
  const grain = sheet(W, H, (c) => {
    c.scale(detail, detail)
    c.fillStyle = '#808080'
    c.fillRect(0, 0, 2048, 1024)
    for (let i = 0; i < 15000 * detail; i++) {
      const v = random() < 0.5 ? 0 : 255
      c.fillStyle = `rgb(${v} ${v} ${v} / ${0.05 + random() * 0.11})`
      c.beginPath()
      c.ellipse(random() * 2048, random() * 1024, 2 + random() * 6, 1.5 + random() * 3.5, random() * 3, 0, 7)
      c.fill()
    }
    // Scuffs from hard surfaces
    c.lineCap = 'round'
    for (let i = 0; i < 90; i++) {
      const x = random() * 2048
      const y = random() * 1024
      c.strokeStyle = `rgb(0 0 0 / ${0.1 + random() * 0.22})`
      c.lineWidth = 0.8 + random() * 1.6
      c.beginPath()
      c.moveTo(x, y)
      c.lineTo(x + (random() - 0.5) * 90, y + (random() - 0.5) * 46)
      c.stroke()
    }
    // The quarter seams, pressed flat
    c.strokeStyle = 'rgb(0 0 0 / .8)'
    c.lineWidth = 3
    for (const x of [0, 1024, 2048]) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 512); c.stroke() }
    for (const x of [512, 1536]) { c.beginPath(); c.moveTo(x, 512); c.lineTo(x, 1024); c.stroke() }
  }, false)
  const skin = new SphereGeometry(1, Math.round(32 + 128 * detail), Math.round(24 + 72 * detail))
  const at = skin.attributes.position as BufferAttribute
  for (let i = 0; i < at.count; i++) {
    const y = at.getY(i)
    const lift = 1 + 0.02 * Math.exp(-((y / 0.1) ** 4)) - 0.012 * Math.exp(-((y / 0.008) ** 2))
    at.setXYZ(i, at.getX(i) * lift, y, at.getZ(i) * lift)
  }
  skin.computeVertexNormals()
  ball.add(new Mesh(skin, new MeshPhysicalMaterial({ map: leather, bumpMap: grain, bumpScale: 1.6, roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.24 })))

  const threads: BufferGeometry[] = []
  const rows = [-0.088, -0.056, -0.022, 0.022, 0.056, 0.088]
  rows.forEach((y, row) => {
    const count = detail < 0.5 ? 42 : 84
    for (let i = 0; i < count; i++) {
      const angle = ((i + (row % 2) * 0.5) / count) * Math.PI * 2
      const radius = Math.sqrt(1 - y * y) * 1.021
      const slant = (row % 2 ? 1 : -1) * 0.42
      const turn = new Quaternion().setFromEuler(new Euler(0, -angle, 0)).multiply(new Quaternion().setFromEuler(new Euler(Math.PI / 2 + slant, 0, 0)))
      threads.push(place(new CapsuleGeometry(0.0095, 0.036, detail < 0.5 ? 1 : 2, detail < 0.5 ? 4 : 6), Math.cos(angle) * radius, y, Math.sin(angle) * radius, turn))
    }
  })
  ball.add(new Mesh(mergeGeometries(threads), new MeshPhysicalMaterial({ color: '#efe3cb', roughness: 0.8 })))
  return ball
}

/** The fine tooth of moulded plastic: `coarse` for the rubber, finer for the shell. */
function tooth(coarse: boolean) {
  const random = dice(coarse ? 3 : 11)
  const texture = sheet(512, 512, (c) => {
    c.fillStyle = '#808080'
    c.fillRect(0, 0, 512, 512)
    for (let i = 0; i < (coarse ? 5200 : 15000); i++) {
      const v = random() < 0.5 ? 40 : 215
      c.fillStyle = `rgb(${v} ${v} ${v} / ${0.12 + random() * 0.3})`
      c.beginPath()
      c.arc(random() * 512, random() * 512, coarse ? 1.4 + random() * 2.4 : 0.7 + random() * 1.3, 0, 7)
      c.fill()
    }
  }, false)
  texture.wrapS = texture.wrapT = RepeatWrapping
  return texture
}

/** Puts the parts that the worker made together: a controller about 3.3 wide, face up along z. */
export function makePad(parts: PadPart[]) {
  const lit = (color: string, power: number) => new MeshPhysicalMaterial({ color: '#000', emissive: new Color(color), emissiveIntensity: power, roughness: 0.4 })
  const mark = (color: string) => new MeshPhysicalMaterial({ color, roughness: 0.35, clearcoat: 0.6 })
  const [fine, coarse] = [tooth(false), tooth(true)]
  const surfaces: Record<Surface, MeshPhysicalMaterial> = {
    shell: new MeshPhysicalMaterial({ color: '#cfd0d6', roughness: 0.5, bumpMap: fine, bumpScale: 0.22, vertexColors: true }),
    touch: new MeshPhysicalMaterial({ color: '#d6d7dc', roughness: 0.4, bumpMap: fine, bumpScale: 0.1 }),
    dark: new MeshPhysicalMaterial({ color: '#0d0e12', roughness: 0.56, bumpMap: fine, bumpScale: 0.2, clearcoat: 0.08, clearcoatRoughness: 0.5, vertexColors: true }),
    rubber: new MeshPhysicalMaterial({ color: '#17181c', roughness: 0.78, bumpMap: coarse, bumpScale: 0.5 }),
    key: new MeshPhysicalMaterial({ color: '#b9bcc6', roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.08 }),
    arrow: new MeshPhysicalMaterial({ color: '#b9bcc6', roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.15 }),
    well: new MeshPhysicalMaterial({ color: '#040405', roughness: 0.9 }),
    ink: new MeshPhysicalMaterial({ color: '#5a5d68', roughness: 0.5 }),
    glow: lit(PULSE, 6),
    ink0: mark('#17875f'), ink1: mark('#c93526'), ink2: mark('#2f52c9'), ink3: mark('#b23c8e'),
  }
  const pad = new Group()
  for (const { surface, name, position, normal, index, at, shade } of parts) {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(position, 3))
    geometry.setAttribute('normal', new BufferAttribute(normal, 3))
    // The grain is laid on from above, and from the side where the body turns away
    const uv = new Float32Array((position.length / 3) * 2)
    for (let i = 0, n = 0; n < position.length; i += 2, n += 3) {
      const steep = Math.abs(normal[n + 2]) < 0.45
      uv[i] = (steep ? position[n] + position[n + 2] : position[n]) * 2.6
      uv[i + 1] = position[n + 1] * 2.6
    }
    geometry.setAttribute('uv', new BufferAttribute(uv, 2))
    if (surfaces[surface].vertexColors) geometry.setAttribute('color', new BufferAttribute(shade ?? new Float32Array(position.length).fill(1), 3))
    if (index) geometry.setIndex(new BufferAttribute(index, 1))
    const mesh = new Mesh(geometry, surfaces[surface])
    mesh.name = name
    mesh.position.set(...at)
    pad.add(mesh)
  }
  return pad
}
