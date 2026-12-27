import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, Fog, Group, InstancedMesh, LatheGeometry,
  Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion, RepeatWrapping, Scene, ShaderMaterial, SphereGeometry, SpotLight,
  Sprite, SpriteMaterial, SRGBColorSpace, TorusGeometry, Vector2, Vector3,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { breathe } from '../lib/breathe'
import { EMBER, dice } from './props'

/** The ground in metres. The batter stands near z = 0 and looks towards -z. */
export const GROUND = { half: 8.5, back: -27, front: 4.5, height: 7.5, bowler: -18.4, crease: 0 } as const
const DEEP = GROUND.front - GROUND.back
const MIDDLE = (GROUND.front + GROUND.back) / 2

function sheet(width: number, height: number, draw: (c: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d')!)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 16
  if (repeat) {
    texture.wrapS = texture.wrapT = RepeatWrapping
    texture.repeat.set(...repeat)
  }
  return texture
}
const metal = (color: string, roughness = 0.45) => new MeshStandardMaterial({ color, roughness, metalness: 0.7 })
const plain = (color: string, roughness = 0.8) => new MeshStandardMaterial({ color, roughness })
export const boxAt = (w: number, h: number, d: number, x: number, y: number, z: number) => new BoxGeometry(w, h, d).translate(x, y, z)

/** A bar from one point to another. */
export function bar(a: Vector3, b: Vector3, radius: number, sides = 10) {
  const way = b.clone().sub(a)
  const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), way.clone().normalize())
  return new CylinderGeometry(radius, radius, way.length(), sides).applyMatrix4(new Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), turn, new Vector3(1, 1, 1)))
}

export type Arena = Awaited<ReturnType<typeof buildArena>>

/** `blades` is how many tufts of real grass stand near the batter. */
export async function buildArena({ blades, shadows }: { blades: number; shadows: boolean }) {
  const scene = new Scene()
  const random = dice(21)
  scene.fog = new Fog('#060917', 30, 130)

  // The sky just after sunset, with the town's glow along the bottom
  const sky = new Mesh(new SphereGeometry(140, 32, 20), new ShaderMaterial({
    side: DoubleSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 p;
      float hash(vec3 q){ return fract(sin(dot(q, vec3(12.99, 78.23, 37.7))) * 43758.5); }
      void main(){
        float h = max(p.y, 0.);
        vec3 c = mix(vec3(.016, .022, .066), vec3(.002, .003, .012), smoothstep(0., .5, h));
        c += vec3(.36, .12, .055) * exp(-h * 17.) * (.55 + .45 * p.x);
        c += vec3(.03, .036, .11) * exp(-h * 7.);
        vec3 cell = floor(p * 190.);
        float star = step(.9982, hash(cell)) * smoothstep(.12, .4, h);
        c += star * .35 * hash(cell + 3.);
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  }))
  scene.add(sky)

  // Turf: two greens from the mower, blades in every direction
  const grass = sheet(1024, 1024, (c) => {
    c.fillStyle = '#1f4a22'
    c.fillRect(0, 0, 1024, 1024)
    for (let i = 0; i < 22000; i++) {
      const [x, y] = [random() * 1024, random() * 1024]
      const g = 44 + random() * 78
      c.strokeStyle = `rgb(${g * 0.5 + random() * 22} ${g} ${g * 0.36} / .55)`
      c.lineWidth = 0.8 + random()
      c.beginPath()
      c.moveTo(x, y)
      c.lineTo(x + (random() - 0.5) * 13, y - 4 - random() * 11)
      c.stroke()
    }
  }, [6, 11])
  const mown = sheet(64, 512, (c) => {
    for (let i = 0; i < 8; i++) {
      c.fillStyle = i % 2 ? '#ffffff' : '#a3b09e'
      c.fillRect(0, i * 64, 64, 64)
    }
  })
  const turf = new MeshStandardMaterial({ map: grass, roughness: 0.92 })
  turf.onBeforeCompile = (shader) => {
    shader.uniforms.mown = { value: mown }
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 whole;').replace('#include <uv_vertex>', '#include <uv_vertex>\nwhole = uv;')
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 whole; uniform sampler2D mown;').replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= mix(vec3(.8), texture2D(mown, whole).rgb, .7) * vec3(.92, .9, .8);')
  }
  const floor = new Mesh(new PlaneGeometry(GROUND.half * 2, DEEP).rotateX(-Math.PI / 2).translate(0, 0, MIDDLE), turf)
  floor.receiveShadow = shadows
  const outside = new Mesh(new PlaneGeometry(260, 260).rotateX(-Math.PI / 2).translate(0, -0.04, 0), plain('#0b1016', 1))
  scene.add(floor, outside)

  await breathe()

  // The pitch: a rolled strip, scuffed on a length, with painted creases
  const strip = sheet(512, 2048, (c) => {
    c.fillStyle = '#6d5b41'
    c.fillRect(0, 0, 512, 2048)
    for (let i = 0; i < 12000; i++) {
      const v = random()
      c.fillStyle = v < 0.5 ? `rgb(70 48 24 / ${0.05 + random() * 0.12})` : `rgb(206 186 150 / ${0.03 + random() * 0.07})`
      c.beginPath()
      c.ellipse(random() * 512, random() * 2048, 0.6 + random() * 2.6, 0.8 + random() * 6, 0, 0, 7)
      c.fill()
    }
    for (let i = 0; i < 240; i++) {
      const y = 1250 + (random() + random() - 1) * 420
      const g = c.createRadialGradient(256, y, 0, 256, y, 40)
      const x = 256 + (random() - 0.5) * 300
      g.addColorStop(0, 'rgb(60 40 20 / .1)')
      g.addColorStop(1, 'rgb(60 40 20 / 0)')
      c.save()
      c.translate(x - 256, 0)
      c.fillStyle = g
      c.fillRect(0, y - 40, 512, 80)
      c.restore()
    }
    c.strokeStyle = 'rgb(40 30 20 / .22)'
    c.lineWidth = 1
    for (let i = 0; i < 14; i++) {
      let [x, y] = [random() * 512, random() * 2048]
      c.beginPath()
      c.moveTo(x, y)
      for (let k = 0; k < 6; k++) c.lineTo((x += (random() - 0.5) * 40), (y += (random() - 0.5) * 50))
      c.stroke()
    }
  })
  const pitch = new Mesh(new PlaneGeometry(3.05, 21.6).rotateX(-Math.PI / 2).translate(0, 0.006, -9), new MeshStandardMaterial({ map: strip, roughness: 0.95 }))
  pitch.receiveShadow = shadows
  scene.add(pitch)
  const chalk = new MeshStandardMaterial({ color: '#f4f4ee', roughness: 0.9, transparent: true, opacity: 0.88, depthWrite: false })
  const lines: BufferGeometry[] = []
  const line = (w: number, d: number, x: number, z: number) => lines.push(new PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(x, 0.012, z))
  for (const [end, way] of [[0.35, -1], [-18.2, 1]] as const) {
    line(2.9, 0.055, 0, end)
    line(3.6, 0.055, 0, end + way * 1.22)
    for (const x of [-1.32, 1.32]) line(0.055, 2.4, x, end + way * 0.35)
  }
  scene.add(new Mesh(mergeGeometries(lines), chalk))

  await breathe()

  // The cage
  const posts: BufferGeometry[] = []
  const h = GROUND.height
  const zs = Array.from({ length: 7 }, (_, i) => GROUND.back + (DEEP * i) / 6)
  for (const z of zs) {
    for (const x of [-GROUND.half, GROUND.half]) posts.push(bar(new Vector3(x, 0, z), new Vector3(x, h, z), 0.055))
    posts.push(bar(new Vector3(-GROUND.half, h, z), new Vector3(GROUND.half, h, z), 0.03, 6))
  }
  for (const x of [-GROUND.half, GROUND.half]) for (const y of [h, 1.1]) posts.push(bar(new Vector3(x, y, GROUND.back), new Vector3(x, y, GROUND.front), 0.035, 8))
  for (const x of [-GROUND.half / 3, GROUND.half / 3]) posts.push(bar(new Vector3(x, 0, GROUND.back), new Vector3(x, h, GROUND.back), 0.05))
  const frame = new Mesh(mergeGeometries(posts), metal('#59606c', 0.4))
  scene.add(frame)

  const mesh = sheet(256, 256, (c) => {
    c.clearRect(0, 0, 256, 256)
    c.strokeStyle = 'rgb(214 224 255 / .85)'
    c.lineWidth = 7
    c.strokeRect(0, 0, 256, 256)
  }, [1, 1])
  const net = (width: number, height: number, place: (g: BufferGeometry) => BufferGeometry) => {
    const geometry = new PlaneGeometry(width, height, 24, 12)
    const uv = geometry.attributes.uv as BufferAttribute
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * width * 4.4, uv.getY(i) * height * 4.4)
    return place(geometry)
  }
  const cord = new MeshBasicMaterial({ map: mesh, transparent: true, opacity: 0.5, side: DoubleSide, depthWrite: false, color: '#8fa0d0' })
  const thump = { value: new Vector3(0, -50, 0) }
  const swell = { value: 0 }
  // The net gives where the ball lands in it
  cord.onBeforeCompile = (shader) => {
    shader.uniforms.thump = thump
    shader.uniforms.swell = swell
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 thump; uniform float swell;').replace('#include <begin_vertex>', `#include <begin_vertex>
      float near = exp(-dot(position - thump, position - thump) * .45);
      transformed += normalize(thump - vec3(0., 2., -6.)) * near * swell;`)
  }
  const nets = new Mesh(mergeGeometries([
    net(DEEP, h, (g) => g.rotateY(Math.PI / 2).translate(-GROUND.half, h / 2, MIDDLE)),
    net(DEEP, h, (g) => g.rotateY(-Math.PI / 2).translate(GROUND.half, h / 2, MIDDLE)),
    net(GROUND.half * 2, h, (g) => g.translate(0, h / 2, GROUND.back)),
    net(GROUND.half * 2, DEEP, (g) => g.rotateX(Math.PI / 2).translate(0, h, MIDDLE)),
  ]), cord)
  nets.renderOrder = 3
  scene.add(nets)

  await breathe()

  // Padding along the foot of the net
  const pads = sheet(2048, 128, (c) => {
    c.fillStyle = '#10131f'
    c.fillRect(0, 0, 2048, 128)
    c.fillStyle = EMBER
    c.fillRect(0, 0, 2048, 7)
    c.font = "700 62px 'Archivo Variable', Arial, sans-serif"
    c.textBaseline = 'middle'
    c.fillStyle = 'rgb(236 236 240 / .92)'
    for (const x of [90, 1114]) c.fillText('VOHRA FIREHAWKS', x, 70)
  }, [1, 1])
  const board = (width: number, place: (g: BufferGeometry) => BufferGeometry) => {
    const geometry = new PlaneGeometry(width, 1.02)
    const uv = geometry.attributes.uv as BufferAttribute
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (width / 16.4))
    return place(geometry)
  }
  const boards = new Mesh(mergeGeometries([
    board(DEEP, (g) => g.rotateY(Math.PI / 2).translate(-GROUND.half + 0.07, 0.53, MIDDLE)),
    board(DEEP, (g) => g.rotateY(-Math.PI / 2).translate(GROUND.half - 0.07, 0.53, MIDDLE)),
    board(GROUND.half * 2, (g) => g.translate(0, 0.53, GROUND.back + 0.07)),
  ]), new MeshStandardMaterial({ map: pads, roughness: 0.62 }))
  scene.add(boards)

  await breathe()

  // Floodlight towers
  const glow = sheet(256, 256, (c) => {
    const g = c.createRadialGradient(128, 128, 0, 128, 128, 128)
    g.addColorStop(0, 'rgb(255 255 255 / 1)')
    g.addColorStop(0.08, 'rgb(236 240 255 / .62)')
    g.addColorStop(0.25, 'rgb(170 190 255 / .17)')
    g.addColorStop(1, 'rgb(90 120 255 / 0)')
    c.fillStyle = g
    c.fillRect(0, 0, 256, 256)
  })
  const towers = ([[-1, GROUND.back - 2.5], [1, GROUND.back - 2.5], [-1, -3], [1, -3]] as const).map(([side, z], index) => {
    const tower = new Group()
    const x = side * (GROUND.half + 3.2)
    const y = 12.5
    const legs = [-0.28, 0.28].flatMap((u) => [-0.28, 0.28].map((v) => bar(new Vector3(x + u, 0, z + v), new Vector3(x + u * 0.7, y, z + v * 0.7), 0.045, 6)))
    for (let i = 0; i < 11; i++) legs.push(bar(new Vector3(x - 0.27, i * 1.12, z + 0.27), new Vector3(x + 0.27, (i + 1) * 1.12, z + 0.27), 0.022, 5))
    tower.add(new Mesh(mergeGeometries(legs), metal('#2c313b')))
    const head = new Group()
    head.position.set(x, y + 0.6, z)
    head.lookAt(0, 0, index < 2 ? -13 : -11)
    const lamps: BufferGeometry[] = []
    const cans: BufferGeometry[] = []
    for (let row = 0; row < 3; row++) for (let i = 0; i < 5; i++) {
      const [u, v] = [(i - 2) * 0.62, (row - 1) * 0.6]
      lamps.push(new CylinderGeometry(0.21, 0.21, 0.03, 24).rotateX(Math.PI / 2).translate(u, v, 0.14))
      cans.push(new CylinderGeometry(0.26, 0.18, 0.26, 20, 1, true).rotateX(Math.PI / 2).translate(u, v, 0))
    }
    cans.push(boxAt(3.3, 0.06, 0.06, 0, -0.3, -0.16), boxAt(3.3, 0.06, 0.06, 0, 0.3, -0.16))
    const lampMaterial = new MeshBasicMaterial({ color: '#15171d', fog: false })
    const can = metal('#1b1e26', 0.5)
    can.side = DoubleSide
    head.add(new Mesh(mergeGeometries(cans), can), new Mesh(mergeGeometries(lamps), lampMaterial))
    const flare = new Sprite(new SpriteMaterial({ map: glow, blending: AdditiveBlending, depthWrite: false, transparent: true, opacity: 0, fog: false }))
    flare.scale.setScalar(15)
    flare.position.set(0, 0, 0.6)
    flare.renderOrder = 5
    head.add(flare)
    tower.add(head)

    // Light hanging in the evening air
    const beam = new Mesh(new CylinderGeometry(1.5, 7.5, 21, 40, 1, true).translate(0, -10.5, 0).rotateX(-Math.PI / 2), new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, uniforms: { power: { value: 0 } },
      vertexShader: 'varying vec3 n; varying vec3 e; varying float far; void main(){ n = normalMatrix * normal; vec4 m = modelViewMatrix * vec4(position, 1.); e = -m.xyz; far = position.z / 21.; gl_Position = projectionMatrix * m; }',
      fragmentShader: 'uniform float power; varying vec3 n; varying vec3 e; varying float far; void main(){ float edge = pow(abs(dot(normalize(n), normalize(e))), 2.6); gl_FragColor = vec4(vec3(.62, .72, 1.) * edge * pow(1. - far, 1.7) * smoothstep(0., .06, far) * power * .017, 1.); }',
    }))
    beam.position.copy(head.position)
    beam.quaternion.copy(head.quaternion)
    beam.renderOrder = 4
    tower.add(beam)

    const light = new SpotLight('#f1f4ff', 0, 70, 0.72, 0.75, 1.35)
    light.position.copy(head.position)
    light.target.position.set(side * -1, 0, index < 2 ? -13 : -8)
    if (shadows && index === 3) {
      light.castShadow = true
      light.shadow.mapSize.set(2048, 2048)
      light.shadow.camera.near = 6
      light.shadow.camera.far = 40
      light.shadow.bias = -0.0004
      light.shadow.radius = 3
    }
    scene.add(tower, light, light.target)
    return { power: 0, set(power: number) {
      this.power = power
      light.intensity = power * 150
      flare.material.opacity = Math.min(1, power)
      lampMaterial.color.set('#15171d').lerp(new Color('#ffffff').multiplyScalar(1.6), Math.min(1, power * 1.2))
      ;(beam.material as ShaderMaterial).uniforms.power.value = power
    } }
  })

  await breathe()

  // The dugout, with a strip of ember light under its roof
  const dugout = new Group()
  dugout.position.set(-GROUND.half - 2.1, 0, -10.5)
  dugout.rotation.y = Math.PI / 2
  dugout.add(new Mesh(mergeGeometries([
    boxAt(6.4, 0.09, 2.2, 0, 2.5, -0.1), boxAt(6.4, 2.5, 0.08, 0, 1.25, -1.1), boxAt(0.08, 2.5, 1.9, -3.2, 1.25, -0.2), boxAt(0.08, 2.5, 1.9, 3.2, 1.25, -0.2),
  ]), plain('#171b27', 0.55)))
  const seats: BufferGeometry[] = []
  for (let i = 0; i < 9; i++) seats.push(boxAt(0.46, 0.07, 0.44, (i - 4) * 0.62, 0.46, -0.45), boxAt(0.46, 0.5, 0.06, (i - 4) * 0.62, 0.76, -0.68))
  dugout.add(new Mesh(mergeGeometries(seats), plain('#c93a14', 0.5)))
  dugout.add(new Mesh(boxAt(6.1, 0.035, 0.05, 0, 2.43, 0.86), new MeshBasicMaterial({ color: new Color(EMBER).multiplyScalar(2) })))
  const bench = new SpotLight(EMBER, 0, 9, 1.25, 1, 1.4)
  bench.position.set(0, 2.4, 0.6)
  bench.target.position.set(0, 0, -0.5)
  dugout.add(bench, bench.target)
  scene.add(dugout)

  await breathe()

  // Roofs and windows of the town behind
  const town: BufferGeometry[] = []
  const windows: number[] = []
  for (let i = 0; i < 130; i++) {
    const angle = (i / 130) * Math.PI * 2
    const r = 74 + random() * 30
    const [w, tall, d] = [5 + random() * 9, 2 + random() ** 4 * 9, 5 + random() * 6]
    const [x, z] = [Math.sin(angle) * r, Math.cos(angle) * r]
    town.push(boxAt(w, tall, d, x, tall / 2, z))
    for (let k = 0; k < 9; k++) if (random() < 0.6) windows.push(x * 0.93 + (random() - 0.5) * w, random() * tall * 0.8 + 0.7, z * 0.93 + (random() - 0.5) * 3)
  }
  scene.add(new Mesh(mergeGeometries(town), new MeshBasicMaterial({ color: '#05070e' })))
  const pane = new InstancedMesh(new PlaneGeometry(0.34, 0.42), new MeshBasicMaterial({ color: '#ffbf7a', side: DoubleSide, transparent: true, opacity: 0.65 }), windows.length / 3)
  const at = new Matrix4()
  for (let i = 0; i < windows.length / 3; i++) {
    const p = new Vector3(windows[i * 3], windows[i * 3 + 1], windows[i * 3 + 2])
    at.lookAt(p, new Vector3(0, p.y, 0), new Vector3(0, 1, 0)).setPosition(p)
    pane.setMatrixAt(i, at)
  }
  scene.add(pane)

  // Standing grass, only where the eye is close
  if (blades) {
    await breathe()
    const blade = new BufferGeometry()
    blade.setAttribute('position', new BufferAttribute(new Float32Array([-0.004, 0, 0, 0.004, 0, 0, 0.003, 0.017, 0.004, -0.003, 0.017, 0.004, 0.001, 0.034, 0.014]), 3))
    blade.setAttribute('normal', new BufferAttribute(new Float32Array(Array.from({ length: 5 }, () => [0, 1, 0]).flat()), 3))
    // Both ways round, so that either side is lit from above
    blade.setIndex([0, 1, 2, 0, 2, 3, 3, 2, 4, 2, 1, 0, 3, 2, 0, 4, 2, 3])
    const lawn = new InstancedMesh(blade, new MeshLambertMaterial({ color: '#fff' }), blades)
    const tint = new Color()
    const [where, size, up, turned] = [new Vector3(), new Vector3(), new Vector3(0, 1, 0), new Quaternion()]
    for (let i = 0; i < blades; i++) {
      if (i % 2500 === 2499) await breathe()
      const z = 0.4 - random() ** 1.8 * 11
      const x = (random() < 0.5 ? -1 : 1) * (1.5 + random() ** 1.5 * 4.6)
      at.compose(where.set(x, 0, z), turned.setFromAxisAngle(up, random() * 7), size.set(1.3 + random() * 1.3, 0.7 + random() * 0.9, 1 + random()))
      lawn.setMatrixAt(i, at)
      lawn.setColorAt(i, tint.setHSL(0.29 + random() * 0.05, 0.42 + random() * 0.12, 0.03 + random() * 0.035))
    }
    lawn.receiveShadow = shadows
    scene.add(lawn)
  }

  return {
    scene, towers,
    bench(power: number) { bench.intensity = power * 60 },
    /** The net moves where something hits it; `power` fades to zero by itself through settle(). */
    hitNet(x: number, y: number, z: number, power: number) { thump.value.set(x, y, z); swell.value = power },
    settle(dt: number, time: number) { swell.value *= Math.exp(-dt * 4.2) * (0.985 + 0.015 * Math.cos(time * 40)) },
    dispose() {
      scene.traverse((part) => {
        const { geometry, material } = part as Mesh
        geometry?.dispose()
        for (const one of [material].flat()) if (one) { (one as MeshStandardMaterial).map?.dispose(); one.dispose() }
      })
      mown.dispose()
    },
  }
}

/** Three stumps and two bails as separate parts, so that they can fly. */
export function makeStumps() {
  const wood = new MeshStandardMaterial({ color: '#d9a566', roughness: 0.42 })
  const band = new MeshStandardMaterial({ color: EMBER, roughness: 0.4, emissive: EMBER, emissiveIntensity: 0.25 })
  const profile = [[0, 0], [0.0175, 0.002], [0.019, 0.05], [0.019, 0.66], [0.0175, 0.7], [0.0165, 0.71], [0.0165, 0.712], [0, 0.706]].map(([r, y]) => new Vector2(r, y))
  const group = new Group()
  const stumps = [-0.095, 0, 0.095].map((x) => {
    const stump = new Group()
    stump.position.set(x, 0, 0)
    stump.add(new Mesh(new LatheGeometry(profile, 24), wood), new Mesh(new CylinderGeometry(0.0196, 0.0196, 0.05, 24, 1, true).translate(0, 0.6, 0), band), new Mesh(new CylinderGeometry(0.0196, 0.0196, 0.014, 24, 1, true).translate(0, 0.54, 0), band))
    group.add(stump)
    return stump
  })
  const bails = [-0.048, 0.048].map((x) => {
    const bail = new Group()
    bail.position.set(x, 0.718, 0)
    bail.add(new Mesh(new LatheGeometry([[0, -0.054], [0.005, -0.053], [0.006, -0.03], [0.0095, -0.018], [0.0095, 0.018], [0.006, 0.03], [0.005, 0.053], [0, 0.054]].map(([r, y]) => new Vector2(r, y)), 14).rotateZ(Math.PI / 2), wood))
    group.add(bail)
    return bail
  })
  group.traverse((part) => { part.castShadow = true })
  return { group, stumps, bails }
}

/** The bowling machine: a tripod, two spinning wheels and a chute between them. */
export function makeMachine() {
  const group = new Group()
  const dark = metal('#20232c', 0.42)
  const legs = [0, 1, 2].map((i) => {
    const angle = (i / 3) * Math.PI * 2 + Math.PI / 6
    return bar(new Vector3(0, 1.45, 0), new Vector3(Math.sin(angle) * 0.62, 0, Math.cos(angle) * 0.62), 0.028)
  })
  group.add(new Mesh(mergeGeometries([...legs, new CylinderGeometry(0.075, 0.095, 0.5, 20).translate(0, 1.42, 0)]), dark))
  const head = new Group()
  head.position.y = 1.86
  head.add(new Mesh(mergeGeometries([boxAt(0.2, 0.3, 0.52, 0, 0, -0.16), boxAt(0.92, 0.07, 0.3, 0, -0.2, 0), boxAt(0.92, 0.07, 0.3, 0, 0.2, 0)]), dark))
  head.add(new Mesh(mergeGeometries([boxAt(0.24, 0.05, 0.46, 0, 0.27, -0.14), boxAt(0.03, 0.34, 0.44, -0.12, 0, -0.18), boxAt(0.03, 0.34, 0.44, 0.12, 0, -0.18)]), new MeshStandardMaterial({ color: EMBER, roughness: 0.4, metalness: 0.2 })))
  head.add(new Mesh(new CylinderGeometry(0.052, 0.058, 0.3, 28, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.12), new MeshStandardMaterial({ color: '#0b0c10', roughness: 0.5, side: DoubleSide })))
  const wheels = [-0.26, 0.26].map((x) => {
    const wheel = new Group()
    wheel.position.set(x, 0, 0.02)
    wheel.add(
      new Mesh(new TorusGeometry(0.135, 0.052, 18, 48).rotateX(Math.PI / 2), plain('#14151a', 0.7)),
      new Mesh(mergeGeometries([new CylinderGeometry(0.05, 0.05, 0.12, 20), ...[0, 1, 2, 3, 4].map((i) => boxAt(0.2, 0.05, 0.028, 0, 0, 0).rotateY((i / 5) * Math.PI))]), metal('#c9ced8', 0.25)),
    )
    head.add(wheel)
    return wheel
  })
  const lamp = new Mesh(new SphereGeometry(0.03, 18, 12).translate(0, 0.34, 0.06), new MeshBasicMaterial({ color: '#ff2a10' }))
  head.add(lamp)
  group.add(head)
  group.traverse((part) => { part.castShadow = true })
  return { group, head, wheels, lamp }
}
