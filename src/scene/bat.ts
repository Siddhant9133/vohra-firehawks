import {
  CanvasTexture, CapsuleGeometry, CylinderGeometry, ExtrudeGeometry, Group, LatheGeometry, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Shape,
  SphereGeometry, SRGBColorSpace, TorusGeometry, Vector2, Vector3, type BufferGeometry,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { EMBER, dice } from './props'

/** The blade's front: straight willow grain, the toe worn a little, a sticker below the shoulders. */
function willow() {
  const random = dice(5)
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 2048
  const c = canvas.getContext('2d')!
  c.fillStyle = '#d9b787'
  c.fillRect(0, 0, 512, 2048)
  for (let i = 0; i < 11; i++) {
    const x = 20 + i * 47 + random() * 8
    c.strokeStyle = 'rgb(150 98 48 / .55)'
    c.lineWidth = 2.5 + random() * 2
    c.beginPath()
    c.moveTo(x, 0)
    for (let y = 0; y <= 2048; y += 128) c.lineTo(x + Math.sin(y / 500 + i) * 5 + (random() - 0.5) * 3, y)
    c.stroke()
  }
  for (let i = 0; i < 4200; i++) {
    c.fillStyle = `rgb(${random() < 0.5 ? '120 74 34' : '250 226 184'} / ${0.04 + random() * 0.1})`
    c.fillRect(random() * 512, random() * 2048, 1 + random(), 20 + random() * 120)
  }
  // Marks left by the ball
  for (let i = 0; i < 26; i++) {
    const [x, y] = [256 + (random() - 0.5) * 300, 1250 + (random() - 0.5) * 620]
    const g = c.createRadialGradient(x, y, 4, x, y, 34)
    g.addColorStop(0, 'rgb(150 34 20 / .28)')
    g.addColorStop(1, 'rgb(150 34 20 / 0)')
    c.fillStyle = g
    c.fillRect(x - 40, y - 40, 80, 80)
  }
  c.fillStyle = '#111318'
  c.beginPath()
  c.moveTo(0, 250); c.lineTo(512, 150); c.lineTo(512, 760); c.lineTo(0, 860)
  c.fill()
  c.fillStyle = EMBER
  c.beginPath()
  c.moveTo(0, 890); c.lineTo(512, 790); c.lineTo(512, 850); c.lineTo(0, 950)
  c.fill()
  c.save()
  c.translate(256, 505)
  c.rotate(-Math.PI / 2 - 0.0)
  c.fillStyle = '#f2f2f4'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.font = "800 92px 'Archivo Variable', Arial, sans-serif"
  c.fillText('FIREHAWKS', 0, 20, 500)
  c.fillStyle = '#ff7a45'
  c.font = "600 44px 'Archivo Variable', Arial, sans-serif"
  c.fillText('V O H R A', 0, -70)
  c.restore()
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

/** A bat and two gloved hands. The origin is between the hands, the blade hangs along -y and its face looks to -z. */
export function makeBat() {
  const bat = new Group()
  const wide = 0.054
  const outline = new Shape()
  outline.moveTo(-0.017, -0.13)
  outline.bezierCurveTo(-0.022, -0.175, -wide, -0.165, -wide, -0.215)
  outline.lineTo(-wide, -0.66)
  outline.bezierCurveTo(-wide, -0.7, -0.034, -0.712, 0, -0.712)
  outline.bezierCurveTo(0.034, -0.712, wide, -0.7, wide, -0.66)
  outline.lineTo(wide, -0.215)
  outline.bezierCurveTo(wide, -0.165, 0.022, -0.175, 0.017, -0.13)
  const blade = new ExtrudeGeometry(outline, { depth: 0.022, bevelThickness: 0.005, bevelSize: 0.0045, bevelSegments: 5, curveSegments: 20, steps: 1 }).translate(0, 0, -0.018)
  const at = blade.attributes.position
  const uv = blade.attributes.uv
  for (let i = 0; i < at.count; i++) {
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)]
    // The back swells to a spine, most of all where the ball should meet it
    if (z > 0) at.setZ(i, z + 0.026 * Math.max(0, 1 - Math.abs(x) / wide) * Math.exp(-(((y + 0.5) / 0.2) ** 2)))
    uv.setXY(i, 0.5 - x / (wide * 2.2), 1 + (y + 0.13) / 0.6)
  }
  blade.computeVertexNormals()
  bat.add(new Mesh(blade, new MeshPhysicalMaterial({ map: willow(), roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.5 })))
  const ribs: Vector2[] = []
  for (let i = 0; i <= 90; i++) ribs.push(new Vector2(0.0165 + Math.abs(Math.sin(i * 0.9)) * 0.0016, -0.15 + (i / 90) * 0.32))
  bat.add(new Mesh(new LatheGeometry([...ribs, new Vector2(0.019, 0.172), new Vector2(0, 0.176)], 28), new MeshStandardMaterial({ color: '#c93a12', roughness: 0.82 })))

  const leather = new MeshStandardMaterial({ color: '#dcdde2', roughness: 0.62 })
  const accent = new MeshStandardMaterial({ color: '#15171f', roughness: 0.7 })
  const hands = [0.082, -0.045].map((y, which) => {
    const hand = new Group()
    hand.position.y = y
    const side = which ? 1 : -1
    const white: BufferGeometry[] = []
    const black: BufferGeometry[] = []
    for (let finger = 0; finger < 4; finger++) {
      const height = 0.036 - finger * 0.0245
      // Each finger is three padded rolls wrapped round the handle
      for (let k = 0; k < 4; k++) {
        const angle = side * (-0.75 + k * 0.78) - Math.PI / 2
        const r = 0.034 + (k === 1 ? 0.004 : 0)
        const roll = new CapsuleGeometry(0.0125, 0.014, 5, 12).rotateZ(Math.PI / 2).rotateY(-angle + Math.PI / 2)
        ;(k === 3 ? black : white).push(roll.translate(Math.cos(angle) * r, height, Math.sin(angle) * r))
      }
    }
    // Back of the hand, thumb, and the cuff with its strap
    white.push(new SphereGeometry(1, 24, 16).scale(0.03, 0.05, 0.041).translate(side * 0.043, 0, 0.012))
    white.push(new CapsuleGeometry(0.0145, 0.036, 6, 14).rotateX(0.5).translate(side * -0.022, 0.048, -0.02))
    for (const v of [-0.024, 0, 0.024]) white.push(new CapsuleGeometry(0.0105, 0.045, 5, 12).rotateX(Math.PI / 2).translate(side * 0.068, v, 0.022))
    black.push(new TorusGeometry(0.03, 0.006, 8, 24).translate(side * 0.045, 0, 0.055))
    hand.add(new Mesh(mergeGeometries(white), leather), new Mesh(mergeGeometries(black), accent))
    bat.add(hand)
    // The sleeve stays in the world, not on the bat, and is laid between wrist and elbow every frame
    const sleeve = new Group()
    sleeve.add(
      new Mesh(new CylinderGeometry(0.043, 0.085, 1, 24, 1).translate(0, 0.5, 0), new MeshStandardMaterial({ color: '#12141c', roughness: 0.88 })),
      new Mesh(new CylinderGeometry(0.0405, 0.0425, 0.07, 24, 1, true).translate(0, 0.045, 0), new MeshStandardMaterial({ color: EMBER, roughness: 0.7 })),
    )
    return { hand, sleeve, wrist: new Vector3(side * 0.045, 0, 0.045), elbow: new Vector3(side * 0.44, 0.72, 0.42) }
  })
  bat.traverse((part) => { part.castShadow = true })
  return { bat, hands }
}
