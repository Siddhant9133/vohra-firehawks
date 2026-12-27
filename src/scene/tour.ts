import {
  ACESFilmicToneMapping, AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, CylinderGeometry, DirectionalLight, DoubleSide, Fog, HemisphereLight,
  MathUtils, Mesh, MeshBasicMaterial, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry, PointLight, Points,
  RepeatWrapping, Scene, ShaderMaterial, SphereGeometry, Sprite, SpriteMaterial, SRGBColorSpace, TextureLoader, Vector3, WebGLRenderer, type Material,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { breathe, prepare } from '../lib/breathe'
import { bar, boxAt } from './arena'
import { dice, makeBall } from './props'
import { keepUp, studio } from './studio'

export type Tour = Awaited<ReturnType<typeof createTour>>

/**
 * The hall as it is, measured from a photograph taken 1.5 m above the turf at z = 0, looking towards -z.
 * The nets stand 3.1 m apart with a post every 4.65 m, and the blue wall is 19 m away.
 */
const HALL = { lane: 1.55, top: 3.4, posts: [2.8, -1.85, -6.5, -11.15, -15.8], back: -19, front: 7, left: -6.6, right: 5.2, eave: 4.5, ridge: 6.3 } as const
const LONG = HALL.front - HALL.back
const MIDDLE = (HALL.front + HALL.back) / 2
const roofAt = (x: number) => HALL.ridge - (HALL.ridge - HALL.eave) * Math.min(1.15, Math.abs(x + 0.7) / 5.9)

function sheet(width: number, height: number, draw: (c: CanvasRenderingContext2D) => void, repeat: [number, number] = [1, 1], color = true) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d')!)
  const texture = new CanvasTexture(canvas)
  if (color) texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 8
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.repeat.set(...repeat)
  return texture
}

/** A walk down the nets: `go(0…1)` moves the eye, the sun goes down on the way, and the lamps come on. */
export async function createTour(canvas: HTMLCanvasElement, { small, calm, banner }: { small: boolean; calm: boolean; banner: string }) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.15
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  // Nothing that throws a shadow ever moves, so they are worked out once
  renderer.shadowMap.autoUpdate = false
  const scene = new Scene()
  const random = dice(33)
  const haze = new Fog('#6b5a2c', 9, 46)
  scene.fog = haze
  const light = studio(renderer, [['#ffc873', 9, -7, 1.6, -2, 2, 5], ['#6fa8d8', 1.6, 0, 7, 0, 9, 9], ['#dff0ff', 2.2, 7, 2.5, -2, 1.5, 5]])
  scene.environment = light.texture
  await breathe()

  /* ---------- Surfaces ---------- */
  const lawn = sheet(1024, 1024, (c) => {
    c.fillStyle = '#5b7d28'
    c.fillRect(0, 0, 1024, 1024)
    for (let i = 0; i < 15000; i++) {
      const g = 62 + random() * 125
      c.strokeStyle = `rgb(${g * 0.72 + random() * 20} ${g} ${g * 0.26} / .75)`
      c.lineWidth = 1 + random() * 1.4
      const [x, y] = [random() * 1024, random() * 1024]
      c.beginPath()
      c.moveTo(x, y)
      c.lineTo(x + (random() - 0.5) * 10, y + (random() - 0.5) * 14)
      c.stroke()
    }
  }, [1, 1])
  await breathe()
  const ribs = sheet(64, 4, (c) => {
    // The slope of a corrugated sheet, as a normal map
    for (let x = 0; x < 64; x++) {
      c.fillStyle = `rgb(${128 + Math.cos((x / 64) * Math.PI * 2) * 92} 128 ${215})`
      c.fillRect(x, 0, 1, 4)
    }
  }, [1, 1], false)
  const soil = sheet(512, 512, (c) => {
    c.fillStyle = '#6d3f24'
    c.fillRect(0, 0, 512, 512)
    for (let i = 0; i < 3600; i++) {
      c.fillStyle = `rgb(${random() < 0.5 ? '40 20 10' : '170 110 70'} / ${0.08 + random() * 0.22})`
      c.beginPath()
      c.ellipse(random() * 512, random() * 512, 1 + random() * 5, 1 + random() * 3, random() * 3, 0, 7)
      c.fill()
    }
  }, [3, 9])
  const weave = sheet(256, 256, (c) => {
    c.clearRect(0, 0, 256, 256)
    c.lineCap = 'round'
    for (const [style, width] of [['rgb(8 74 60)', 26], ['rgb(38 190 150)', 15]] as const) {
      c.strokeStyle = style
      c.lineWidth = width
      for (const k of [-1, 0, 1]) { c.beginPath(); c.moveTo(-20 + k * 256, -20); c.lineTo(276 + k * 256, 276); c.moveTo(276 + k * 256, -20); c.lineTo(-20 + k * 256, 276); c.stroke() }
    }
    c.fillStyle = 'rgb(60 214 170)'
    for (const [x, y] of [[128, 128], [0, 0], [256, 0], [0, 256], [256, 256]]) { c.beginPath(); c.ellipse(x, y, 25, 20, 0.4, 0, 7); c.fill() }
  })
  await breathe()

  const corrugated = (color: string, roughness: number) => new MeshStandardMaterial({ color, roughness, metalness: 0.35, normalMap: ribs, side: DoubleSide })
  const scaled = (geometry: BufferGeometry, u: number, v: number) => {
    const uv = geometry.attributes.uv as BufferAttribute
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * u, uv.getY(i) * v)
    return geometry
  }
  const add = (geometry: BufferGeometry, material: Material, casts = false, takes = false) => {
    const mesh = new Mesh(geometry, material)
    mesh.castShadow = casts
    mesh.receiveShadow = takes
    scene.add(mesh)
    return mesh
  }

  /* ---------- Turf: a lighter mat down the lane, darker turf on either side, the seams between them ---------- */
  const mat = (x0: number, x1: number, tone: string, y = 0, z0: number = HALL.back, z1: number = HALL.front) => {
    const geometry = scaled(new PlaneGeometry(x1 - x0, z1 - z0, 6, 40), (x1 - x0) / 1.3, (z1 - z0) / 1.3).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, y, (z0 + z1) / 2)
    const at = geometry.attributes.position
    const shade = new Float32Array(at.count * 3)
    const base = new Color(tone)
    for (let i = 0; i < at.count; i++) {
      const [x, z] = [at.getX(i), at.getZ(i)]
      const worn = 1 + 0.14 * Math.sin(x * 2.3 + z * 0.9) * Math.sin(z * 1.7) + 0.05 * Math.sin(z * 5 + x * 3)
      base.clone().multiplyScalar(worn).toArray(shade, i * 3)
    }
    geometry.setAttribute('color', new BufferAttribute(shade, 3))
    return geometry
  }
  const turf = new MeshStandardMaterial({ map: lawn, bumpMap: lawn, bumpScale: 6, roughness: 0.86, vertexColors: true, envMapIntensity: 0.35 })
  // Fibres that catch the light: noise at three sizes, each gone before it would shimmer in the distance
  turf.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 ground;').replace('#include <begin_vertex>', '#include <begin_vertex>\nground = position.xz;')
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 ground;
      float hash(vec2 p){ p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
      float grain(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      float wide = max(length(dFdx(ground)), length(dFdy(ground)));
      float blades = (grain(ground * vec2(210., 120.)) - .5) * smoothstep(.009, .002, wide) + (grain(ground * vec2(62., 38.) + 9.) - .5) * smoothstep(.03, .006, wide) * .9 + (grain(ground * 9.) - .5) * .35;
      diffuseColor.rgb *= max(.12, 1. + blades * 1.25);`)
  }
  add(mergeGeometries([
    mat(-0.98, 0.98, '#a6d94e'), mat(-1.95, -0.98, '#74b83a'), mat(0.98, 1.72, '#6cab36'), mat(-4.9, -1.95, '#7db83a'), mat(HALL.left, -4.9, '#6cab36'),
    mat(-0.95, 0.95, '#7c8a52', 0.008, -17.6, -13.4),
  ]), turf, false, true)
  add(new PlaneGeometry(HALL.right - 1.72, LONG).rotateX(-Math.PI / 2).translate((HALL.right + 1.72) / 2, -0.03, MIDDLE), new MeshStandardMaterial({ map: soil, bumpMap: soil, bumpScale: 6, roughness: 1 }), false, true)
  const seams = [-1.95, -0.98, 0.98].map((x) => new PlaneGeometry(0.022, LONG).rotateX(-Math.PI / 2).translate(x, 0.004, MIDDLE))
  add(mergeGeometries(seams), new MeshStandardMaterial({ color: '#1c2a10', roughness: 1 }))
  add(boxAt(0.14, 0.1, LONG, 1.8, 0.0, MIDDLE), new MeshStandardMaterial({ color: '#8f8a7c', roughness: 0.95 }), false, true)

  await breathe()

  /* ---------- Roof, walls and steel ---------- */
  const slope = Math.hypot(5.9, HALL.ridge - HALL.eave) * 1.15
  const lean = Math.atan2(HALL.ridge - HALL.eave, 5.9)
  const half = (side: 1 | -1) => scaled(new PlaneGeometry(slope, LONG), 1, 1).rotateX(Math.PI / 2).translate((side * slope) / 2, 0, 0).rotateZ(-side * lean).translate(-0.7, HALL.ridge, MIDDLE)
  const roof = mergeGeometries([half(1), half(-1)])
  // The ribs of the roof run down the slope, so they repeat along the hall
  const roofUv = roof.attributes.uv as BufferAttribute
  for (let i = 0; i < roofUv.count; i++) roofUv.setXY(i, roofUv.getY(i) * LONG * 4.5, roofUv.getX(i))
  add(roof, corrugated('#1f6d9e', 0.5), true)
  const wall = (width: number, height: number, place: (g: BufferGeometry) => BufferGeometry) => place(scaled(new PlaneGeometry(width, height), width * 4.2, 1))
  add(mergeGeometries([
    wall(HALL.right - HALL.left, 4.25, (g) => g.translate((HALL.right + HALL.left) / 2, 2.12, HALL.back)),
    wall(LONG, 2.7, (g) => g.rotateY(-Math.PI / 2).translate(HALL.right, 1.35, MIDDLE)),
    wall(LONG, 1.5, (g) => g.rotateY(Math.PI / 2).translate(HALL.left, 0.75, MIDDLE)),
  ]), corrugated('#2b69a8', 0.46), false, true)

  const steel: BufferGeometry[] = []
  const rail = (a: [number, number, number], b: [number, number, number], r: number, sides = 6) => steel.push(bar(new Vector3(...a), new Vector3(...b), r, sides))
  for (const z of [6, 1.35, -3.3, -7.95, -12.6, -17.25]) {
    for (const side of [HALL.left + 0.1, HALL.right - 0.1]) rail([side, 0, z], [side, roofAt(side), z], 0.075, 8)
    rail([HALL.left, HALL.eave - 0.1, z], [HALL.right, HALL.eave - 0.1, z], 0.032)
    for (let x = HALL.left + 0.2; x < HALL.right - 0.4; x += 1.45) {
      rail([x, HALL.eave - 0.1, z], [x + 0.72, roofAt(x + 0.72) - 0.08, z], 0.018, 4)
      rail([x + 0.72, roofAt(x + 0.72) - 0.08, z], [x + 1.45, HALL.eave - 0.1, z], 0.018, 4)
      rail([x, roofAt(x) - 0.06, z], [x + 1.45, roofAt(x + 1.45) - 0.06, z], 0.03, 5)
    }
  }
  for (let x = HALL.left + 0.4; x < HALL.right; x += 1.62) rail([x, roofAt(x) - 0.03, HALL.back], [x, roofAt(x) - 0.03, HALL.front], 0.028, 4)
  add(mergeGeometries(steel), new MeshStandardMaterial({ color: '#1c4672', roughness: 0.5, metalness: 0.5 }), true)
  await breathe()

  const frame: BufferGeometry[] = []
  const pole = (a: [number, number, number], b: [number, number, number], r: number) => frame.push(bar(new Vector3(...a), new Vector3(...b), r, 10))
  for (const z of HALL.posts) {
    for (const x of [-4.95, -HALL.lane, HALL.lane]) pole([x, 0, z], [x + (random() - 0.5) * 0.05, HALL.top, z], 0.043)
    pole([-4.95, HALL.top, z], [HALL.lane, HALL.top + 0.02, z], 0.026)
  }
  for (const x of [-4.95, -HALL.lane, HALL.lane]) pole([x, HALL.top, HALL.posts[0]], [x, HALL.top, HALL.back], 0.028)
  add(mergeGeometries(frame), new MeshStandardMaterial({ color: '#5d4230', roughness: 0.62, metalness: 0.45 }), true, true)

  /* ---------- Nets: hung loosely between the posts, moving a little ---------- */
  const breeze = { value: 0 }
  const thump = { value: new Vector3(0, -50, 0) }
  const swell = { value: 0 }
  const cord = new MeshStandardMaterial({ map: weave, transparent: true, side: DoubleSide, depthWrite: false, roughness: 0.8, color: '#7fd0b4', opacity: 0.86, envMapIntensity: 0.5 })
  cord.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { breeze, thump, swell })
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float breeze, swell; uniform vec3 thump;').replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed.x += sin(breeze * 1.1 + position.z * 1.4 + position.y * .8) * .022 * smoothstep(3.4, 1.2, position.y);
      transformed.x += sign(thump.x) * exp(-dot(position - thump, position - thump) * 1.6) * swell;`)
  }
  const MESH = 21
  const hang = (x: number, z0: number, z1: number, belly: number) => {
    const g = new PlaneGeometry(Math.abs(z1 - z0), HALL.top, 18, 14)
    const [at, uv] = [g.attributes.position, g.attributes.uv]
    for (let i = 0; i < at.count; i++) {
      const along = (at.getX(i) / Math.abs(z1 - z0)) + 0.5
      const up = at.getY(i) / HALL.top + 0.5
      const slack = Math.sin(along * Math.PI)
      uv.setXY(i, along * Math.abs(z1 - z0) * MESH * 0.5, up * HALL.top * MESH * 0.5)
      const y = up * HALL.top - slack * up * 0.13
      at.setXYZ(i, x + slack * belly * (1 - up) * up * 2.4 + Math.sin(along * 23 + up * 4) * 0.018 + Math.sin(along * 9 + x) * 0.03 * (1 - up), Math.max(0.01, y), z0 + (z1 - z0) * along)
    }
    g.computeVertexNormals()
    return g
  }
  const curtains: BufferGeometry[] = []
  const ends = [...HALL.posts, HALL.back + 0.1]
  for (let i = 0; i < ends.length - 1; i++) {
    curtains.push(hang(HALL.lane, ends[i], ends[i + 1], 0.22), hang(-4.95, ends[i], ends[i + 1], -0.2))
    // The way in is on the left, where the net is pulled back and gathered at the post
    if (i !== 0) curtains.push(hang(-HALL.lane, ends[i], ends[i + 1], -0.24))
  }
  const ceiling = (x0: number, x1: number) => {
    const g = new PlaneGeometry(x1 - x0, HALL.posts[0] - HALL.back, 14, 40).rotateX(Math.PI / 2)
    const [at, uv] = [g.attributes.position, g.attributes.uv]
    for (let i = 0; i < at.count; i++) {
      const [x, z] = [at.getX(i), at.getZ(i)]
      const bay = Math.abs(Math.sin(((z + (HALL.posts[0] - HALL.back) / 2) / 4.65) * Math.PI))
      uv.setXY(i, x * MESH * 0.5, z * MESH * 0.5)
      at.setXYZ(i, x + (x0 + x1) / 2, HALL.top - bay * 0.24 * Math.cos((x / (x1 - x0)) * Math.PI), z + (HALL.posts[0] + HALL.back) / 2)
    }
    g.computeVertexNormals()
    return g
  }
  curtains.push(ceiling(-HALL.lane, HALL.lane), ceiling(-4.95, -HALL.lane))
  const nets = add(mergeGeometries(curtains), cord)
  nets.renderOrder = 3
  const gathered = new CylinderGeometry(0.1, 0.24, 2.3, 26, 26, true)
  const fold = gathered.attributes.position
  for (let i = 0; i < fold.count; i++) {
    const [x, y, z] = [fold.getX(i), fold.getY(i), fold.getZ(i)]
    const r = 1 + Math.sin(Math.atan2(z, x) * 7 + y * 3) * 0.26 - Math.exp(-(((y + 0.25) / 0.16) ** 2)) * 0.42
    fold.setXYZ(i, x * r - HALL.lane + 0.02 + Math.sin(y * 2.1) * 0.03, y + 1.12, z * r + HALL.posts[2] + 0.1)
  }
  gathered.computeVertexNormals()
  add(scaled(gathered, 22, 40), new MeshStandardMaterial({ map: weave, color: '#6fc4a8', alphaTest: 0.22, side: DoubleSide, roughness: 0.85 }), true)
  await breathe()

  /* ---------- Stumps on spring bases, the banner, a few things left lying about ---------- */
  const yellow = new MeshStandardMaterial({ color: '#ffb414', roughness: 0.36, emissive: '#ff8a00', emissiveIntensity: 0.06 })
  const stump = (x: number, z: number) => [new CylinderGeometry(0.019, 0.019, 0.7, 18).translate(x, 0.4, z), new SphereGeometry(0.019, 14, 8).translate(x, 0.75, z), new CylinderGeometry(0.027, 0.03, 0.09, 18).translate(x, 0.09, z)]
  const wicket = (x: number, z: number, n = 3) => [...(n === 1 ? [0] : [-0.095, 0, 0.095]).flatMap((dx) => stump(x + dx, z)), boxAt(0.32, 0.045, 0.1, x, 0.024, z), boxAt(0.09, 0.03, 0.16, x - 0.11, 0.016, z), boxAt(0.09, 0.03, 0.16, x + 0.11, 0.016, z)]
  add(mergeGeometries([...wicket(0, -6, 1), ...wicket(0.02, -16.9), ...wicket(-3.3, -13.2)].map((g) => g.index ? g.toNonIndexed() : g)), yellow, true, true)
  const lying: BufferGeometry[] = []
  for (const [x, z, turn] of [[-2.15, -4.2, 0.9], [-2.0, -5.0, 0.35]] as const) lying.push(new CylinderGeometry(0.019, 0.019, 0.72, 14).rotateZ(Math.PI / 2).rotateY(turn).translate(x, 0.03, z))
  add(mergeGeometries(lying), yellow, true)
  const balls = [[-1.72, -5.5], [-1.2, -5.7], [0.62, -13.3], [0.3, -14.6], [-3.7, -8.2]].map(([x, z]) => new SphereGeometry(0.036, 20, 14).translate(x, 0.036, z))
  add(mergeGeometries(balls), new MeshStandardMaterial({ color: '#e9e6dc', roughness: 0.55 }), true, true)

  const cloth = await new TextureLoader().loadAsync(banner)
  cloth.colorSpace = SRGBColorSpace
  const drape = new PlaneGeometry(1.24, 1.8, 14, 14)
  for (let i = 0; i < drape.attributes.position.count; i++) drape.attributes.position.setZ(i, Math.sin(drape.attributes.position.getX(i) * 6 + drape.attributes.position.getY(i) * 2.4) * 0.03)
  drape.computeVertexNormals()
  add(drape.translate(0.12, 1.5, HALL.back + 0.12), new MeshStandardMaterial({ map: cloth, roughness: 0.75, emissive: '#fff', emissiveMap: cloth, emissiveIntensity: 0.18 }))
  add(new PlaneGeometry(1.2, 1.7).translate(-3.3, 1.5, HALL.back + 0.1), new MeshStandardMaterial({ color: '#bfc5bb', roughness: 0.9 }))

  /* ---------- Sky, sun, and the light it throws through the open side ---------- */
  const night = { value: 0 }
  add(new SphereGeometry(70, 32, 16), new ShaderMaterial({
    side: DoubleSide, depthWrite: false, fog: false, uniforms: { night },
    vertexShader: 'varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform float night; varying vec3 p; void main(){
      float h = max(p.y, 0.); float sun = max(dot(p, normalize(vec3(-.6, .09, -.8))), 0.);
      vec3 day = mix(vec3(.78, .34, .09), vec3(.42, .44, .44), smoothstep(0., .5, h)) + vec3(1., .42, .1) * pow(sun, 12.) * .9;
      vec3 dark = mix(vec3(.05, .05, .13), vec3(.008, .012, .04), smoothstep(0., .4, h)) + vec3(.32, .1, .05) * pow(sun, 6.) * exp(-h * 9.);
      gl_FragColor = vec4(mix(day, dark, night), 1.);
      #include <colorspace_fragment>
    }`,
  }))
  const sun = new DirectionalLight('#ffbe62', 0)
  sun.position.set(-15, 5.6, -19)
  sun.target.position.set(0, 0.4, -7)
  sun.castShadow = true
  sun.shadow.mapSize.setScalar(2048)
  Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 7, bottom: -7, near: 1, far: 50 })
  sun.shadow.bias = -0.0012
  sun.shadow.normalBias = 0.02
  sun.shadow.radius = 4
  const air = new HemisphereLight('#7fb2cf', '#6c7a2c', 0)
  scene.add(sun, sun.target, air)

  const soft = sheet(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64)
    g.addColorStop(0, 'rgb(255 255 255 / 1)')
    g.addColorStop(0.12, 'rgb(255 255 255 / .5)')
    g.addColorStop(0.4, 'rgb(255 255 255 / .12)')
    g.addColorStop(1, 'rgb(255 255 255 / 0)')
    c.fillStyle = g
    c.fillRect(0, 0, 128, 128)
  })
  const flare = (color: string, size: number, at: Vector3) => {
    const sprite = new Sprite(new SpriteMaterial({ map: soft, color, blending: AdditiveBlending, transparent: true, depthWrite: false, fog: false, opacity: 0 }))
    sprite.scale.setScalar(size)
    sprite.position.copy(at)
    sprite.renderOrder = 5
    scene.add(sprite)
    return sprite
  }
  const glare = flare('#ff7414', 21, new Vector3(-7.4, 2.7, -12.5))
  const core = flare('#ffc68a', 5.5, new Vector3(-7.2, 2.6, -12.4))
  // Shafts of dusty light, falling in from the left
  const shafts = add(mergeGeometries([[-12.5, 2.6], [-9.8, 2.2], [-7.3, 1.7], [-4.6, 2.1]].map(([z, width]) => new PlaneGeometry(9.4, width, 1, 1).rotateX(-0.5).rotateY(-0.6).rotateZ(-0.27).translate(-2.7, 1.55, z))), new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, uniforms: { night, breeze },
    vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform float night, breeze; varying vec2 u; void main(){
      float edge = smoothstep(0., .5, u.y) * smoothstep(1., .5, u.y);
      float streak = .7 + .3 * sin(u.y * 19. + sin(u.x * 3. + breeze * .2) * 1.4);
      gl_FragColor = vec4(vec3(1., .6, .2) * edge * streak * pow(1. - u.x, 1.4) * smoothstep(0., .08, u.x) * .42 * (1. - night), 1.); }`,
  }))
  shafts.renderOrder = 4
  const motes = new BufferGeometry()
  motes.setAttribute('position', new BufferAttribute(new Float32Array(Array.from({ length: 220 }, () => [-4.5 + random() * 6, 0.2 + random() * 3, -14 + random() * 14]).flat()), 3))
  const moteLook = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { breeze, night },
    vertexShader: 'uniform float breeze; varying float a; void main(){ vec3 p = position + vec3(sin(breeze * .3 + position.y * 5.) * .2, sin(breeze * .22 + position.z * 3.) * .16, cos(breeze * .17 + position.x * 4.) * .2); vec4 m = modelViewMatrix * vec4(p, 1.); a = smoothstep(.2, 1., -m.z) * (.4 + .6 * sin(breeze * .8 + position.x * 40.)); gl_PointSize = 9. / -m.z + 1.; gl_Position = projectionMatrix * m; }',
    fragmentShader: 'uniform float night; varying float a; void main(){ float d = length(gl_PointCoord - .5); gl_FragColor = vec4(mix(vec3(1., .74, .4), vec3(.5, .6, .7), night) * smoothstep(.5, 0., d) * max(a, 0.) * .4, 1.); }',
  })
  const dust = new Points(motes, moteLook)
  dust.frustumCulled = false
  scene.add(dust)

  /* ---------- Lamps under the roof ---------- */
  const lamps = [-2.5, -6.3, -10.2, -14.2, -17.4].map((z, i) => {
    const pair = [0.75, -3.2].map((x) => {
      const y = HALL.eave - 0.36
      const shade = add(new CylinderGeometry(0.05, 0.21, 0.17, 26, 1, true).translate(x, y + 0.1, z), new MeshStandardMaterial({ color: '#c9d0d6', roughness: 0.35, metalness: 0.7, side: DoubleSide }))
      const bulb = new MeshBasicMaterial({ color: '#30383d', fog: false })
      add(new SphereGeometry(0.15, 22, 12).scale(1, 0.55, 1).translate(x, y, z), bulb)
      const glow = flare('#e6f4ff', 2.3, new Vector3(x, y - 0.05, z))
      return { shade, bulb, glow }
    })
    // Every second pair carries a real light; more would not be seen, only felt by a phone
    const point = i % 2 === 0 ? new PointLight('#e8f3ff', 0, 15, 1.5) : null
    if (point) { point.position.set(-0.9, HALL.eave - 0.7, z); scene.add(point) }
    return { pair, point }
  })
  const tint = new Color('#a8d4e6')
  const lit = new Color('#ffffff').multiplyScalar(1.7)
  const unlit = new Color('#30383d')

  const ball = makeBall(small ? 0.25 : 0.5)
  ball.scale.setScalar(0.045)
  scene.add(ball)

  const eyes = new CatmullRomCurve3([
    new Vector3(0, 1.5, 0), new Vector3(0.45, 1.56, -3.6), new Vector3(0.62, 1.6, -6.9), new Vector3(0.35, 1.5, -8.6), new Vector3(0.5, 0.62, -9.8), new Vector3(0.34, 0.27, -11.6), new Vector3(0.75, 1.1, -10.4), new Vector3(0.95, 1.72, -8.6),
  ], false, 'centripetal')
  const looks = new CatmullRomCurve3([
    new Vector3(-0.22, 1.08, -6), new Vector3(-0.9, 1.5, -9), new Vector3(-2.3, 1.55, -10.4), new Vector3(-0.7, 4.3, -14.5), new Vector3(0, 1.5, -17), new Vector3(0.02, 0.44, -16.9), new Vector3(-1.6, 0.9, -15.4), new Vector3(-3.3, 0.85, -13.2),
  ], false, 'centripetal')
  const camera = new PerspectiveCamera(50, 1, 0.05, 160)
  const look = new Vector3()
  const state = { want: 0, at: 0, time: 0, pointer: { x: 0, y: 0 }, turn: { x: 0, y: 0 } }
  const flight = { time: 9, v: new Vector3(), hit: false }
  const golden = new Color('#9a6c22')
  const dark = new Color('#0d2026')

  function step(dt: number) {
    state.time += dt
    state.at += (state.want - state.at) * (1 - Math.exp(-dt * 5.5))
    for (const axis of ['x', 'y'] as const) state.turn[axis] += (state.pointer[axis] - state.turn[axis]) * (1 - Math.exp(-dt * 3))
    const p = MathUtils.clamp(state.at, 0, 1)
    const late = MathUtils.smoothstep(p, 0.2, 0.48)
    night.value = late
    breeze.value = state.time
    // The lamps come on one pair after the other, from the door to the wall
    let power = 0
    lamps.forEach(({ pair, point }, i) => {
      const on = MathUtils.smoothstep(p, 0.25 + i * 0.032, 0.275 + i * 0.032)
      const stutter = on > 0.02 && on < 0.9 && !calm ? (Math.sin(state.time * 41 + i * 7) > -0.1 ? 1 : 0.3) : 1
      const now = on * stutter
      power += on / lamps.length
      for (const { bulb, glow } of pair) { bulb.color.copy(unlit).lerp(lit, now); glow.material.opacity = now * 0.75 }
      if (point) point.intensity = now * 17
    })
    sun.intensity = 15 * (1 - late)
    air.intensity = MathUtils.lerp(1.5, 0.75, late)
    air.color.set('#a9a56a').lerp(tint, power)
    scene.environmentIntensity = MathUtils.lerp(0.5, 0.2, late)
    glare.material.opacity = (1 - late) * 0.95
    core.material.opacity = 1 - late
    haze.color.copy(golden).lerp(dark, late)
    haze.near = MathUtils.lerp(9, 12, late)

    eyes.getPoint(p, camera.position)
    looks.getPoint(p, look)
    if (!calm) camera.position.y += Math.sin(state.time * 1.3) * 0.006
    camera.lookAt(look)
    camera.rotateY(-state.turn.x * 0.09)
    camera.rotateX(state.turn.y * 0.05)

    // Somebody is always batting in the next lane: the ball flies into the net between
    flight.time += dt
    if (flight.time > 3.4 && !calm) {
      flight.time = 0
      flight.hit = false
      ball.position.set(-3.2, 0.7, -13)
      flight.v.set(3.6 + Math.random() * 1.6, 3.2 + Math.random(), 4.5 + Math.random() * 4)
    }
    flight.v.y -= 9.81 * dt
    ball.position.addScaledVector(flight.v, dt)
    ball.rotation.x += dt * 9
    if (!flight.hit && ball.position.x > -HALL.lane - 0.09) {
      flight.hit = true
      thump.value.copy(ball.position)
      swell.value = 0.3
      flight.v.set(-0.5, 0, 0.2)
    }
    if (ball.position.y < 0.045) { ball.position.y = 0.045; flight.v.y = Math.abs(flight.v.y) * 0.4; flight.v.x *= 0.9; flight.v.z *= 0.9 }
    swell.value *= Math.exp(-dt * 3.6)
    renderer.render(scene, camera)
  }

  let frameId = 0
  let last = 0
  let sharp = Math.min(1.5, devicePixelRatio)
  const easy = keepUp((share) => { sharp = Math.max(0.75, sharp * share); renderer.setPixelRatio(sharp) })
  const loop = (now: number) => {
    frameId = requestAnimationFrame(loop)
    step(Math.max(0, Math.min(0.05, (now - last) / 1000)))
    easy(now - last)
    last = now
  }
  await prepare(renderer, scene, camera)
  renderer.shadowMap.needsUpdate = true
  return {
    resize() {
      const [w, h] = [canvas.clientWidth, canvas.clientHeight]
      if (!w || !h) return
      renderer.setPixelRatio(sharp)
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      // The photograph covers 65 degrees from top to bottom and 46 across
      camera.fov = w < h ? 68 : 52
      camera.updateProjectionMatrix()
      step(0)
    },
    go(to: number, jump = false) { state.want = to; if (jump) { state.at = to; step(0) } },
    point(x: number, y: number) { state.pointer = { x, y } },
    start() { if (!frameId) { last = performance.now(); frameId = requestAnimationFrame(loop) } },
    stop() { cancelAnimationFrame(frameId); frameId = 0 },
    dispose() {
      cancelAnimationFrame(frameId)
      scene.traverse((part) => {
        const { geometry, material } = part as Mesh
        geometry?.dispose()
        for (const one of [material].flat()) one?.dispose()
      })
      for (const texture of [lawn, ribs, soil, weave, soft, cloth]) texture.dispose()
      light.dispose()
      renderer.dispose()
    },
  }
}
