import {
  ACESFilmicToneMapping, BufferAttribute, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, CylinderGeometry, DirectionalLight, DoubleSide, Fog, HemisphereLight,
  MathUtils, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry,
  RepeatWrapping, Scene, ShaderMaterial, SphereGeometry, SRGBColorSpace, TextureLoader, Vector3, WebGLRenderer, type Material,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { breathe, prepare } from '../lib/breathe'
import { bar, boxAt } from './arena'
import { dice } from './props'
import { keepUp, studio } from './studio'

export type Tour = Awaited<ReturnType<typeof createTour>>

/**
 * The hall as it is, measured from a photograph taken 1.5 m above the turf at z = 0, looking towards -z.
 * The nets stand 3.1 m apart with a post every 4.65 m, and the blue wall is 19 m away.
 */
const HALL = { lane: 1.55, top: 3.4, posts: [2.8, -1.85, -6.5, -11.15, -15.8], back: -19, front: 7, left: -6.6, right: 5.2, eave: 4.5, ridge: 6.3 } as const
const LONG = HALL.front - HALL.back
const MIDDLE = (HALL.front + HALL.back) / 2
/** The middle of each lane, half the width of its mat, and where the stumps stand at either end. */
const LANES = [-3.25, 0, 3.4]
const MAT = 0.98
const WICKETS = { near: -7.4, far: -16.9 } as const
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

/** A few steps into the nets, in soft evening light: `go(0…1)` moves the eye. */
export async function createTour(canvas: HTMLCanvasElement, { calm, banner }: { calm: boolean; banner: string }) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.15
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  // Nothing that throws a shadow ever moves, so they are worked out once
  renderer.shadowMap.autoUpdate = false
  const scene = new Scene()
  const random = dice(33)
  const haze = new Fog('#b9793a', 12, 62)
  scene.fog = haze
  const light = studio(renderer, [['#ffd9a0', 3.2, -7, 2.5, -2, 2, 5], ['#c9c2b4', 1.5, 0, 7, 0, 9, 9], ['#ffe9cc', 2, 7, 2.5, -2, 1.5, 5]])
  scene.environment = light.texture
  scene.environmentIntensity = 0.5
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

  /* ---------- Turf: three lanes, each with a lighter mat down the middle, darker turf on either side, and the seams between them ---------- */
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
  // Hardly any shine: light at a low angle would wash the green out
  const turf = new MeshPhysicalMaterial({ specularIntensity: 0.12, map: lawn, bumpMap: lawn, bumpScale: 6, roughness: 0.86, vertexColors: true, envMapIntensity: 0.35 })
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
  const edges = [HALL.left, ...LANES.flatMap((x) => [x - MAT, x + MAT]), HALL.right]
  add(mergeGeometries(edges.slice(1).map((x, i) => mat(edges[i], x, i % 2 ? '#a6d94e' : '#6fb038'))), turf, false, true)
  const flat = (width: number, length: number, x: number, y: number, z: number) => new PlaneGeometry(width, length).rotateX(-Math.PI / 2).translate(x, y, z)
  add(mergeGeometries(edges.slice(1, -1).map((x) => flat(0.022, LONG, x, 0.004, MIDDLE))), new MeshStandardMaterial({ color: '#1c2a10', roughness: 1 }))
  // Creases at both ends of every lane: one through the stumps, one 1.22 m in front of them, and the two short ones at the sides
  const creases = LANES.flatMap((x) => ([[WICKETS.near, -1], [WICKETS.far, 1]] as const).flatMap(([z, ahead]) => [
    flat(MAT * 2 - 0.1, 0.05, x, 0.008, z), flat(MAT * 2 - 0.1, 0.05, x, 0.008, z + ahead * 1.22),
    ...[-1, 1].map((side) => flat(0.05, 1.22, x + side * (MAT - 0.15), 0.009, z + ahead * 0.61)),
  ]))
  add(mergeGeometries(creases), new MeshStandardMaterial({ color: '#f1f3e6', roughness: 0.9 }), false, true)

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
  const cord = new MeshStandardMaterial({ map: weave, transparent: true, side: DoubleSide, depthWrite: false, roughness: 0.8, color: '#7fd0b4', opacity: 0.86, envMapIntensity: 0.5 })
  cord.onBeforeCompile = (shader) => {
    shader.uniforms.breeze = breeze
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float breeze;').replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed.x += sin(breeze * 1.1 + position.z * 1.4 + position.y * .8) * .022 * smoothstep(3.4, 1.2, position.y);`)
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
    curtains.push(hang(HALL.lane, ends[i], ends[i + 1], 0.22), hang(-HALL.lane, ends[i], ends[i + 1], -0.22), hang(-4.95, ends[i], ends[i + 1], -0.2))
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
  await breathe()

  /* ---------- Stumps on spring bases with the bails on, set for a game in every lane, and the banner ---------- */
  const yellow = new MeshStandardMaterial({ color: '#ffb414', roughness: 0.36, emissive: '#ff8a00', emissiveIntensity: 0.06 })
  const stump = (x: number, z: number) => [new CylinderGeometry(0.019, 0.019, 0.7, 18).translate(x, 0.4, z), new SphereGeometry(0.019, 14, 8).translate(x, 0.75, z), new CylinderGeometry(0.027, 0.03, 0.09, 18).translate(x, 0.09, z)]
  const bail = (x: number, z: number) => new CylinderGeometry(0.009, 0.009, 0.092, 12).rotateZ(Math.PI / 2).translate(x, 0.775, z)
  const wicket = (x: number, z: number) => [
    ...[-0.095, 0, 0.095].flatMap((dx) => stump(x + dx, z)), bail(x - 0.0475, z), bail(x + 0.0475, z),
    boxAt(0.32, 0.045, 0.1, x, 0.024, z), boxAt(0.09, 0.03, 0.16, x - 0.11, 0.016, z), boxAt(0.09, 0.03, 0.16, x + 0.11, 0.016, z),
  ]
  add(mergeGeometries(LANES.flatMap((x) => [...wicket(x, WICKETS.near), ...wicket(x, WICKETS.far)]).map((g) => g.index ? g.toNonIndexed() : g)), yellow, true, true)

  const cloth = await new TextureLoader().loadAsync(banner)
  cloth.colorSpace = SRGBColorSpace
  const drape = new PlaneGeometry(1.24, 1.8, 14, 14)
  for (let i = 0; i < drape.attributes.position.count; i++) drape.attributes.position.setZ(i, Math.sin(drape.attributes.position.getX(i) * 6 + drape.attributes.position.getY(i) * 2.4) * 0.03)
  drape.computeVertexNormals()
  add(drape.translate(0.12, 1.5, HALL.back + 0.12), new MeshStandardMaterial({ map: cloth, roughness: 0.75, emissive: '#fff', emissiveMap: cloth, emissiveIntensity: 0.18 }))
  add(new PlaneGeometry(1.2, 1.7).translate(-3.3, 1.5, HALL.back + 0.1), new MeshStandardMaterial({ color: '#bfc5bb', roughness: 0.9 }))

  /* ---------- A warm evening sky with no sun in it, and an even light with soft shadows ---------- */
  add(new SphereGeometry(70, 32, 16), new ShaderMaterial({
    side: DoubleSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 p; void main(){
      vec3 low = mix(vec3(.5, .23, .11), vec3(.86, .42, .12), smoothstep(.1, 1., dot(p, normalize(vec3(-.75, 0., -.65)))));
      gl_FragColor = vec4(mix(low, vec3(.2, .15, .17), smoothstep(0., .42, max(p.y, 0.))), 1.);
      #include <colorspace_fragment>
    }`,
  }))
  const sun = new DirectionalLight('#ffb765', 7)
  sun.position.set(-15, 9, -9)
  sun.target.position.set(0, 0.4, -7)
  sun.castShadow = true
  sun.shadow.mapSize.setScalar(2048)
  Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 7, bottom: -7, near: 1, far: 50 })
  sun.shadow.bias = -0.0012
  sun.shadow.normalBias = 0.02
  sun.shadow.radius = 4
  const air = new HemisphereLight('#ffdcae', '#8a7440', 1.9)
  scene.add(sun, sun.target, air)

  /* ---------- Lamps under the roof ---------- */
  const [shade, bulb] = [new MeshStandardMaterial({ color: '#c9d0d6', roughness: 0.35, metalness: 0.7, side: DoubleSide }), new MeshBasicMaterial({ color: '#30383d', fog: false })]
  for (const z of [-2.5, -6.3, -10.2, -14.2, -17.4]) for (const x of [0.75, -3.2]) {
    const y = HALL.eave - 0.36
    add(new CylinderGeometry(0.05, 0.21, 0.17, 26, 1, true).translate(x, y + 0.1, z), shade)
    add(new SphereGeometry(0.15, 22, 12).scale(1, 0.55, 1).translate(x, y, z), bulb)
  }

  const eyes = new CatmullRomCurve3([new Vector3(0, 1.5, 0), new Vector3(0.45, 1.56, -3.6), new Vector3(0.62, 1.6, -6.9)], false, 'centripetal')
  const looks = new CatmullRomCurve3([new Vector3(-0.22, 1.08, -6), new Vector3(-0.9, 1.5, -9), new Vector3(-2.3, 1.55, -10.4)], false, 'centripetal')
  /** How far along that line the visitor stops: just inside, with the whole lane still ahead */
  const HERE = 0.23
  const camera = new PerspectiveCamera(50, 1, 0.05, 160)
  const look = new Vector3()
  const state = { want: 0, at: 0, time: 0, pointer: { x: 0, y: 0 }, turn: { x: 0, y: 0 } }

  function step(dt: number) {
    state.time += dt
    state.at += (state.want - state.at) * (1 - Math.exp(-dt * 5.5))
    for (const axis of ['x', 'y'] as const) state.turn[axis] += (state.pointer[axis] - state.turn[axis]) * (1 - Math.exp(-dt * 3))
    const p = MathUtils.clamp(state.at, 0, 1) * HERE
    breeze.value = state.time
    eyes.getPoint(p, camera.position)
    looks.getPoint(p, look)
    if (!calm) camera.position.y += Math.sin(state.time * 1.3) * 0.006
    camera.lookAt(look)
    camera.rotateY(-state.turn.x * 0.09)
    camera.rotateX(state.turn.y * 0.05)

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
      for (const texture of [lawn, ribs, weave, cloth]) texture.dispose()
      light.dispose()
      renderer.dispose()
    },
  }
}
