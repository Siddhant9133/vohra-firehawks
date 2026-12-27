import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide, Group, HemisphereLight, InstancedMesh, MathUtils, Matrix4, Mesh,
  MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Quaternion, Scene, ShaderMaterial, SphereGeometry, Sprite, SpriteMaterial, SRGBColorSpace, TorusGeometry, Vector3, type Material, type Texture,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { breathe } from '../../lib/breathe'
import { loadCar } from '../loadPad'
import { EMBER, dice } from '../props'
import { font, plate, shout, type Game, type Hooks, type Input } from './game'

const LANES = [-4.95, -1.65, 1.65, 4.95]
const EDGE = 6.1
/** The street repeats after this many metres. */
const LOOP = 240
const LIVES = 3

export async function createDrive(environment: Texture, { on, over, small }: Hooks): Promise<Game> {
  const parts = await loadCar()
  const random = dice(17)
  const scene = new Scene()
  scene.environment = environment
  scene.environmentIntensity = 0.55
  const camera = new PerspectiveCamera(56, 16 / 9, 0.2, 700)

  /* The road bends in the eye of the camera, so everything on it bends along without being moved */
  const bend = { value: 0 }
  const hill = { value: 0 }
  const haze = 'vec3 hazeOf(float far){ return mix(vec3(.045, .012, .042), vec3(.4, .1, .085), smoothstep(40., 330., far)); }'
  const warp = '{ float far = max(0., -mvPosition.z - 6.); mvPosition.x += bend * far * far; mvPosition.y += hill * far * far; }'
  const bent = <M extends Material>(material: M) => {
    const before = material.onBeforeCompile
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer)
      Object.assign(shader.uniforms, { bend, hill })
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float bend, hill; varying float farAway;').replace('#include <project_vertex>', `#include <project_vertex>\n${warp}\nfarAway = -mvPosition.z; gl_Position = projectionMatrix * mvPosition;`)
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying float farAway;\n${haze}`).replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb = mix(gl_FragColor.rgb, hazeOf(farAway), 1. - exp(-farAway * .0052));')
    }
    return material
  }
  const street = new Group()
  scene.add(street)

  /* ---------- Sky and sea ---------- */
  const sky = new Mesh(new SphereGeometry(500, 32, 20), new ShaderMaterial({
    side: DoubleSide, depthWrite: false, uniforms: { bend },
    vertexShader: 'varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform float bend; varying vec3 p;
      float h1(vec2 q){ return fract(sin(dot(q, vec2(12.99, 78.2))) * 43758.5); }
      float n(vec2 q){ vec2 i = floor(q), f = fract(q); f = f * f * (3. - 2. * f); return mix(mix(h1(i), h1(i + vec2(1., 0.)), f.x), mix(h1(i + vec2(0., 1.)), h1(i + 1.), f.x), f.y); }
      void main(){
        vec3 q = p; q.x -= bend * 260.;
        float h = max(q.y, 0.);
        vec3 c = mix(vec3(1., .36, .16), vec3(.52, .1, .3), smoothstep(0., .16, h));
        c = mix(c, vec3(.09, .035, .19), smoothstep(.12, .5, h));
        vec3 way = normalize(vec3(-.1, .085, -1.));
        float d = distance(normalize(q), way);
        c += vec3(1., .55, .2) * smoothstep(.078, .072, d) * 1.6 + vec3(1., .3, .12) * exp(-d * 6.) * .75;
        float cloud = n(vec2(atan(q.x, -q.z) * 5., h * 34.)) * .6 + n(vec2(atan(q.x, -q.z) * 13., h * 80.)) * .4;
        c = mix(c, vec3(.32, .06, .2) + vec3(.9, .3, .16) * exp(-d * 3.) * .8, smoothstep(.52, .8, cloud) * smoothstep(.02, .1, h) * smoothstep(.45, .2, h) * .8);
        gl_FragColor = vec4(pow(c, vec3(1.7)) * .78, 1.);
      }`,
  }))
  scene.add(sky)
  const run = { value: 0 }
  const water = new Mesh(new PlaneGeometry(300, 420, 30, 60).rotateX(-Math.PI / 2).translate(-162, -1.1, -190), new ShaderMaterial({
    uniforms: { bend, hill, run },
    vertexShader: `uniform float bend, hill; varying vec3 w; varying float far0; void main(){ w = position; vec4 mvPosition = modelViewMatrix * vec4(position, 1.); ${warp} far0 = -mvPosition.z; gl_Position = projectionMatrix * mvPosition; }`,
    fragmentShader: `uniform float run; varying vec3 w; varying float far0; ${haze}
      float h1(vec2 q){ return fract(sin(dot(q, vec2(12.99, 78.2))) * 43758.5); }
      float n(vec2 q){ vec2 i = floor(q), f = fract(q); f = f * f * (3. - 2. * f); return mix(mix(h1(i), h1(i + vec2(1., 0.)), f.x), mix(h1(i + vec2(0., 1.)), h1(i + 1.), f.x), f.y); }
      void main(){ vec2 q = vec2(w.x * .22, (w.z - run) * .5);
        float wave = n(q) * .6 + n(q * 2.7 + run * .1) * .4;
        vec3 c = mix(vec3(.012, .008, .035), vec3(.8, .26, .1), pow(wave, 4.) * 2.2 * smoothstep(20., 260., far0) + .12);
        gl_FragColor = vec4(mix(c, hazeOf(far0), 1. - exp(-far0 * .0036)), 1.); }`,
  }))
  scene.add(water)

  /* ---------- Road ---------- */
  const tarmac = new Mesh(new PlaneGeometry(13.8, 420, 4, 120).rotateX(-Math.PI / 2).translate(0, 0, -190), new ShaderMaterial({
    uniforms: { bend, hill, run },
    vertexShader: `uniform float bend, hill; varying vec3 w; varying float far0; void main(){ w = position; vec4 mvPosition = modelViewMatrix * vec4(position, 1.); ${warp} far0 = -mvPosition.z; gl_Position = projectionMatrix * mvPosition; }`,
    fragmentShader: `uniform float run; varying vec3 w; varying float far0; ${haze}
      float h1(vec2 q){ q = fract(q * vec2(.1031, .1030)); q += dot(q, q.yx + 33.33); return fract((q.x + q.y) * q.x); }
      float n(vec2 q){ vec2 i = floor(q), f = fract(q); f = f * f * (3. - 2. * f); return mix(mix(h1(i), h1(i + vec2(1., 0.)), f.x), mix(h1(i + vec2(0., 1.)), h1(i + 1.), f.x), f.y); }
      void main(){
        vec2 q = vec2(w.x, w.z - run);
        float px = fwidth(w.x) + .004; float pz = fwidth(w.z);
        float rough = n(q * vec2(7., 2.2)) * .5 + n(q * .55) * .5;
        vec3 c = vec3(.032, .026, .042) * (.7 + rough * .7);
        // Still damp: the sky lies in it, more so far away and where it is smooth
        float wet = smoothstep(.62, .3, rough) * .7 + .3;
        c += vec3(.95, .3, .16) * exp(-abs(w.x + far0 * .085) * .16) * wet * smoothstep(4., 90., far0) * .42;
        // Pools of light under the lamps, every 40 metres on both sides
        float lamp = abs(fract(q.y / 40. + .5) - .5) * 40.;
        c += vec3(1., .62, .3) * exp(-lamp * lamp * .02) * exp(-pow(abs(abs(w.x) - 5.2), 2.) * .1) * (.09 + wet * .1);
        float lane = min(min(abs(w.x), abs(w.x - 3.3)), abs(w.x + 3.3));
        float dash = smoothstep(px + .07, .07, lane) * smoothstep(.0, .02 + pz * .06, .36 - abs(fract(q.y / 12.) - .5));
        float side = smoothstep(px + .08, .08, abs(abs(w.x) - 6.45));
        c = mix(c, vec3(.78, .74, .72) * (.6 + rough * .4), max(dash, side) * .8);
        gl_FragColor = vec4(mix(c, hazeOf(far0), 1. - exp(-far0 * .0052)), 1.);
      }`,
  }))
  scene.add(tarmac)
  await breathe()

  const place = new Matrix4()
  const upright = new Vector3(0, 1, 0)
  const each = <G extends BufferGeometry>(geometry: G, material: Material, list: { x: number; y?: number; z: number; turn?: number; size?: [number, number, number] }[], parent: Group = street) => {
    // Twice, so that the end of the loop never comes into view
    const all = [0, -LOOP].flatMap((shift) => list.map((one) => ({ ...one, z: one.z + shift })))
    const many = new InstancedMesh(geometry, material, all.length)
    all.forEach(({ x, y = 0, z, turn = 0, size = [1, 1, 1] }, i) => many.setMatrixAt(i, place.compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(upright, turn), new Vector3(...size))))
    many.frustumCulled = false
    parent.add(many)
    return many
  }
  /* ---------- Kerbs, the rail along the sea, lamps ---------- */
  const steps = Array.from({ length: LOOP / 20 }, (_, i) => -i * 20)
  each(mergeGeometries([new BoxGeometry(2.4, 0.18, 20.02, 1, 1, 6).translate(-8.1, 0.05, -10), new BoxGeometry(5.4, 0.18, 20.02, 1, 1, 6).translate(9.6, 0.05, -10)]), bent(new MeshStandardMaterial({ color: '#4a3b45', roughness: 0.85 })), steps.map((z) => ({ x: 0, z: z + 12 })))
  const rail = mergeGeometries([new BoxGeometry(0.07, 0.07, 10.02, 1, 1, 3).translate(0, 0.98, -5), new BoxGeometry(0.05, 0.05, 10.02, 1, 1, 3).translate(0, 0.6, -5), new CylinderGeometry(0.05, 0.05, 1, 8).translate(0, 0.5, 0), new CylinderGeometry(0.05, 0.05, 1, 8).translate(0, 0.5, -5)])
  each(rail, bent(new MeshStandardMaterial({ color: '#8f8794', roughness: 0.4, metalness: 0.7 })), Array.from({ length: LOOP / 10 }, (_, i) => ({ x: -9.2, y: 0.1, z: 12 - i * 10 })))
  const lampSpots = Array.from({ length: LOOP / 40 }, (_, i) => [-1, 1].map((side) => ({ x: side * 7.5, z: -i * 40, turn: side > 0 ? Math.PI : 0 }))).flat()
  each(mergeGeometries([new CylinderGeometry(0.06, 0.1, 7.2, 8).translate(0, 3.6, 0), new BoxGeometry(2.5, 0.08, 0.1).translate(1.2, 7.16, 0), new BoxGeometry(0.75, 0.1, 0.24).translate(2.3, 7.1, 0)]), bent(new MeshStandardMaterial({ color: '#1d1822', roughness: 0.5, metalness: 0.6 })), lampSpots)
  each(new BoxGeometry(0.66, 0.05, 0.2).translate(2.3, 7.03, 0), bent(new MeshBasicMaterial({ color: new Color('#ffcf94').multiplyScalar(3) })), lampSpots)

  /* ---------- Palms ---------- */
  const frond = (angle: number, droop: number, long: number) => {
    const g = new PlaneGeometry(0.62, long, 2, 7)
    const at = g.attributes.position
    for (let i = 0; i < at.count; i++) {
      const t = at.getY(i) / long + 0.5
      const wide = Math.sin(Math.min(1, t * 1.08) * Math.PI) * 0.9 + 0.1
      const x = at.getX(i) * wide
      at.setXYZ(i, x, Math.sin(t * 1.5) * 0.75 - t * t * droop - Math.abs(x) * 0.6, t * long)
    }
    return g.rotateY(angle)
  }
  const trunk = new CylinderGeometry(0.12, 0.21, 7, 8, 8)
  for (let i = 0; i < trunk.attributes.position.count; i++) { const y = trunk.attributes.position.getY(i) + 3.5; trunk.attributes.position.setX(i, trunk.attributes.position.getX(i) + (y / 7) ** 2 * 0.7) }
  trunk.translate(0, 3.5, 0)
  const leaves = mergeGeometries(Array.from({ length: 15 }, (_, i) => frond(i * 2.4, 0.7 + (i % 4) * 0.55, 2.5 + (i % 3) * 0.35)))
  leaves.translate(0.7, 6.9, 0)
  leaves.computeVertexNormals()
  const palms = Array.from({ length: 16 }, (_, i) => ({ x: i % 2 ? 9.6 + random() * 1.4 : -8.3, z: -i * 15 - 7, turn: random() * 7, size: [1, 0.85 + random() * 0.45, 1] as [number, number, number] }))
  each(trunk, bent(new MeshStandardMaterial({ color: '#3a2a2c', roughness: 0.95 })), palms)
  each(leaves, bent(new MeshStandardMaterial({ color: '#1f3a30', roughness: 0.7, side: DoubleSide })), palms)
  await breathe()

  /* ---------- The town: lit windows, and a line of neon along some of the roofs ---------- */
  const blocks = Array.from({ length: 30 }, (_, i) => {
    const row = i % 2
    return { x: 19 + row * 13 + random() * 4, z: -Math.floor(i / 2) * 16 - random() * 4, size: [9 + random() * 3, (row ? 16 : 7) + random() * (row ? 30 : 12), 11 + random() * 3] as [number, number, number] }
  })
  const front = bent(new MeshStandardMaterial({ color: '#33253a', roughness: 0.8 }))
  const inner = front.onBeforeCompile
  front.onBeforeCompile = (shader, renderer) => {
    inner.call(front, shader, renderer)
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 room; varying vec3 facing; varying float which;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec3 grown = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); room = position * grown; facing = normal; which = float(gl_InstanceID % 30);')
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 room; varying vec3 facing; varying float which; float hw(vec3 p){ return fract(sin(dot(p, vec3(12.99, 78.23, 37.7))) * 43758.5); }')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec2 wall = abs(facing.x) > .5 ? vec2(room.z, room.y) : vec2(room.x, room.y);
        vec2 grid = wall / vec2(1.5, 2.1); vec2 f = fract(grid); float soft = fwidth(grid.x) + fwidth(grid.y);
        float pane = smoothstep(0., .08 + soft, min(f.x - .2, .8 - f.x)) * smoothstep(0., .08 + soft, min(f.y - .25, .8 - f.y));
        float dice = hw(vec3(floor(grid), floor(which + .5))); float lamp = step(.56, dice);
        vec3 tone = mix(vec3(1., .62, .3), dice > .9 ? vec3(.35, .8, 1.) : vec3(1., .42, .62), step(.8, dice));
        if (abs(facing.y) < .5) totalEmissiveRadiance += mix(vec3(.02, .015, .05), tone * .85, lamp) * pane;`)
  }
  each(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), front, blocks)
  const neon = blocks.filter((_, i) => i % 3 === 0)
  const signs = each(new BoxGeometry(1.02, 0.22, 1.02), bent(new MeshBasicMaterial({ color: '#ffffff' })), neon.map(({ x, z, size }) => ({ x, z, y: size[1], size: [size[0], 1, size[2]] })))
  for (let i = 0; i < signs.count; i++) signs.setColorAt(i, new Color(['#ff3f8e', '#38d6ff', '#ff7a3a'][i % 3]).multiplyScalar(1.8))

  /* ---------- Cars ---------- */
  const solids = Object.fromEntries(parts.map(({ surface, position, normal, index }) => {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(position, 3))
    g.setAttribute('normal', new BufferAttribute(normal, 3))
    g.setIndex(new BufferAttribute(index, 1))
    return [surface, g]
  })) as Record<'paint' | 'glass' | 'under', BufferGeometry>
  const tail = mergeGeometries([new BoxGeometry(1.52, 0.035, 0.03).translate(0, 0.695, 2.215), new BoxGeometry(0.4, 0.05, 0.03).translate(-0.56, 0.65, 2.215), new BoxGeometry(0.4, 0.05, 0.03).translate(0.56, 0.65, 2.215)])
  const nose = mergeGeometries([new BoxGeometry(0.42, 0.045, 0.05).rotateY(0.2).translate(-0.62, 0.58, -2.2), new BoxGeometry(0.42, 0.045, 0.05).rotateY(-0.2).translate(0.62, 0.58, -2.2)])
  const tyre = mergeGeometries([new TorusGeometry(0.262, 0.088, 12, 32).scale(1, 1, 1.45).rotateY(Math.PI / 2), new CylinderGeometry(0.29, 0.29, 0.22, 28, 1, true).rotateZ(Math.PI / 2)])
  const spokes = mergeGeometries([new TorusGeometry(0.235, 0.018, 8, 30).rotateY(Math.PI / 2).translate(0.1, 0, 0), new CylinderGeometry(0.045, 0.045, 0.2, 14).rotateZ(Math.PI / 2), ...[0, 1, 2, 3, 4].map((i) => new BoxGeometry(0.03, 0.23, 0.042).translate(0.1, 0.12, 0).rotateX((i / 5) * Math.PI * 2))])
  const wheelSpots = [[-1, -1.37], [1, -1.37], [-1, 1.33], [1, 1.33]] as const
  const allFour = (g: BufferGeometry) => mergeGeometries(wheelSpots.map(([side, z]) => g.clone().rotateY(side < 0 ? Math.PI : 0).translate(side * 0.83, 0.345, z)))

  const paint = bent(new MeshPhysicalMaterial({ color: '#c81e0c', roughness: 0.3, metalness: 0.45, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.5 }))
  const glass = bent(new MeshPhysicalMaterial({ color: '#07070b', roughness: 0.06, metalness: 0.2, clearcoat: 1, envMapIntensity: 1.7 }))
  const black = bent(new MeshStandardMaterial({ color: '#0a0a0d', roughness: 0.6 }))
  const rubber = bent(new MeshStandardMaterial({ color: '#0c0c0e', roughness: 0.85 }))
  const alloy = bent(new MeshStandardMaterial({ color: '#c3c6ce', roughness: 0.25, metalness: 0.9 }))
  const red = bent(new MeshBasicMaterial({ color: new Color('#ff1a0c').multiplyScalar(2.4) }))
  const white = bent(new MeshBasicMaterial({ color: new Color('#fff1d8').multiplyScalar(2.5) }))
  const car = new Group()
  const shell = new Group()
  shell.add(new Mesh(solids.paint, paint), new Mesh(solids.glass, glass), new Mesh(solids.under, black), new Mesh(tail, red), new Mesh(nose, white))
  // A small wing, a dark tail panel with a plate, and two pipes
  shell.add(new Mesh(mergeGeometries([new BoxGeometry(1.5, 0.025, 0.24).rotateX(0.12).translate(0, 1.02, 2.02), new BoxGeometry(0.03, 0.17, 0.12).translate(-0.52, 0.93, 2.02), new BoxGeometry(0.03, 0.17, 0.12).translate(0.52, 0.93, 2.02), new BoxGeometry(1.2, 0.16, 0.06).translate(0, 0.3, 2.2), ...[-0.3, -0.1, 0.1, 0.3].map((x) => new BoxGeometry(0.02, 0.14, 0.2).translate(x, 0.24, 2.2))]), black))
  shell.add(new Mesh(mergeGeometries([new CylinderGeometry(0.055, 0.055, 0.12, 18, 1, true).rotateX(Math.PI / 2).translate(-0.5, 0.3, 2.26), new CylinderGeometry(0.055, 0.055, 0.12, 18, 1, true).rotateX(Math.PI / 2).translate(0.5, 0.3, 2.26)]), bent(new MeshStandardMaterial({ color: '#d8d8de', metalness: 1, roughness: 0.2, side: DoubleSide }))))
  const plateSheet = document.createElement('canvas')
  plateSheet.width = 256
  plateSheet.height = 64
  const pc = plateSheet.getContext('2d')!
  plate(pc, 0, 0, 256, 64, '#f4f1e6', 8)
  pc.font = font(42, 800)
  pc.fillStyle = '#17171c'
  pc.textAlign = 'center'
  pc.textBaseline = 'middle'
  pc.fillText('FIREHAWK', 128, 35, 236)
  const plateMap = new CanvasTexture(plateSheet)
  plateMap.colorSpace = SRGBColorSpace
  const number = new Mesh(new PlaneGeometry(0.44, 0.11).translate(0, 0.51, 2.262), bent(new MeshStandardMaterial({ map: plateMap, roughness: 0.5, emissive: '#fff', emissiveMap: plateMap, emissiveIntensity: 0.25 })))
  shell.add(number)
  const wheels = wheelSpots.map(([side, z]) => {
    const steer = new Group()
    steer.position.set(side * 0.83, 0.345, z)
    const roll = new Group()
    roll.rotation.y = side < 0 ? Math.PI : 0
    const spin = new Group()
    spin.add(new Mesh(tyre, rubber), new Mesh(spokes, alloy))
    roll.add(spin)
    steer.add(roll)
    car.add(steer)
    return { steer, spin, side, front: z < 0 }
  })
  const shade = new Mesh(new PlaneGeometry(2.7, 5.3).rotateX(-Math.PI / 2).translate(0, 0.015, 0), bent(underside()))
  car.add(shell, shade)
  scene.add(car)
  const puff = document.createElement('canvas')
  puff.width = puff.height = 64
  const gc = puff.getContext('2d')!
  const gg = gc.createRadialGradient(32, 32, 0, 32, 32, 32)
  gg.addColorStop(0, '#fff'); gg.addColorStop(0.3, 'rgb(255 255 255 / .45)'); gg.addColorStop(1, 'rgb(255 255 255 / 0)')
  gc.fillStyle = gg
  gc.fillRect(0, 0, 64, 64)
  const soft = new CanvasTexture(puff)
  const sprite = (color: string, x: number, y: number, z: number, size: number) => {
    const one = new Sprite(new SpriteMaterial({ map: soft, color, blending: AdditiveBlending, transparent: true, depthWrite: false }))
    one.position.set(x, y, z)
    one.scale.setScalar(size)
    car.add(one)
    return one
  }
  const brakes = [sprite('#ff2412', -0.6, 0.68, 2.3, 0.9), sprite('#ff2412', 0.6, 0.68, 2.3, 0.9)]
  const flames = [-0.5, 0.5].map((x) => {
    const flame = new Mesh(new ConeGeometry(0.075, 1.1, 14, 1, true).rotateX(Math.PI / 2).translate(x, 0.3, 2.85), new MeshBasicMaterial({ color: new Color('#5aa8ff').multiplyScalar(2.2), transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, side: DoubleSide }))
    car.add(flame)
    return { flame, glow: sprite('#6ab4ff', x, 0.3, 2.5, 0.8) }
  })
  await breathe()

  const COUNT = small ? 7 : 9
  const looks = ['#e6e6ea', '#1b2c55', '#15161b', '#c7a14a', '#5d6470', '#2f6f63', '#8a1f3f', '#dcdfe6', '#33363f']
  const paintOther = bent(new MeshStandardMaterial({ color: '#fff', roughness: 0.3, metalness: 0.4, envMapIntensity: 1.3 }))
  const fleet = ([[solids.paint, paintOther], [solids.glass, glass], [solids.under, black], [tail, red], [allFour(tyre), rubber], [allFour(spokes), alloy], [shade.geometry, shade.material]] as [BufferGeometry, Material][]).map(([g, m]) => {
    const many = new InstancedMesh(g, m, COUNT)
    many.frustumCulled = false
    scene.add(many)
    return many
  })
  for (let i = 0; i < COUNT; i++) fleet[0].setColorAt(i, new Color(looks[i % looks.length]))
  type Other = { lane: number; x: number; z: number; speed: number; tall: number; passed: boolean; kick: number; spin: number }
  const others: Other[] = Array.from({ length: COUNT }, () => ({ lane: 0, x: 0, z: 0, speed: 0, tall: 1, passed: false, kick: 0, spin: 0 }))

  const sun = new DirectionalLight('#ff9a5a', 2.6)
  sun.position.set(-20, 16, -60)
  const fill = new DirectionalLight('#8f9dff', 1.1)
  fill.position.set(10, 14, 24)
  scene.add(sun, fill, new HemisphereLight('#c06a86', '#241a2e', 0.75))

  const s = { playing: false, x: 0, vx: 0, speed: 34, distance: 0, near: 0, boost: 1, boosting: false, lives: LIVES, safe: 0, shake: 0, time: 0, turn: 0, over: 0, note: '', noteFor: 0, turnTo: 0, next: 3 }
  const bot = { lane: 1 }
  const free = (z: number, lane: number) => others.every((one) => one.lane !== lane || Math.abs(one.z - z) > 15)
  function send(one: Other, far: number) {
    let lane = Math.floor(Math.random() * 4)
    for (let i = 0; i < 4 && !free(far, lane); i++) lane = (lane + 1) % 4
    // There is always a way through: never all four lanes side by side
    if (others.filter((other) => other !== one && Math.abs(other.z - far) < 24).length > 2) far -= 40
    Object.assign(one, { lane, x: LANES[lane], z: far, speed: 17 + Math.random() * 8, tall: 1 + (Math.random() < 0.35 ? 0.16 : 0), passed: false, kick: 0, spin: 0 })
  }
  function reset() {
    Object.assign(s, { x: LANES[1], vx: 0, speed: 26, distance: 0, near: 0, boost: 1, lives: LIVES, safe: 1.5, over: 0, note: '', noteFor: 0 })
    others.forEach((one, i) => { one.z = 999; send(one, -70 - i * 34) })
  }
  const say = (note: string) => { s.note = note; s.noteFor = 1.1 }
  const score = () => Math.round(s.distance) + s.near * 50

  function think(): Input {
    const clear = LANES.map((x, lane) => {
      const ahead = others.filter((one) => Math.abs(one.x - x) < 1.9 && one.z < 4).map((one) => -one.z)
      return Math.min(140, ...ahead) - Math.abs(lane - bot.lane) * 14
    })
    const best = clear.indexOf(Math.max(...clear))
    if (clear[best] > clear[bot.lane] + 16) bot.lane = best
    return { x: MathUtils.clamp((LANES[bot.lane] - s.x) * 0.6 - s.vx * 0.09, -1, 1), y: 0, fire: false }
  }

  function step(dt: number, given: Input) {
    s.time += dt
    const input = s.playing ? given : think()
    const done = s.over > 0
    if (done && (s.over -= dt) <= 0) {
      const total = score()
      s.playing = false
      over({ score: total, words: `${total.toLocaleString('en-IN')} points, ${(s.distance / 1000).toFixed(1)} km` })
      reset()
    }
    s.safe = Math.max(0, s.safe - dt)
    s.noteFor = Math.max(0, s.noteFor - dt)

    const wasBoosting = s.boosting
    s.boosting = !done && input.fire && s.boost > (wasBoosting ? 0 : 0.12)
    if (s.boosting && !wasBoosting) on('nitro')
    s.boost = MathUtils.clamp(s.boost + dt * (s.boosting ? -0.42 : 0.07), 0, 1)
    const cruise = Math.min(56, 38 + s.distance / 320)
    const braking = input.y < -0.45 && !done
    const want = done ? 0 : braking ? 16 : s.boosting ? cruise + 22 : cruise
    s.speed += (want - s.speed) * (1 - Math.exp(-dt * (done ? 1.6 : braking ? 2.4 : s.boosting ? 1.9 : 0.95)))
    s.distance += s.speed * dt

    /* Steering: quick to answer, never twitchy */
    const wish = done ? 0 : input.x * (7.5 + s.speed * 0.09)
    s.vx += (wish - s.vx) * (1 - Math.exp(-dt * 7.5))
    s.x += s.vx * dt
    if (Math.abs(s.x) > EDGE) { s.x = Math.sign(s.x) * EDGE; if (Math.abs(s.vx) > 3) s.shake = Math.max(s.shake, 0.25); s.vx *= -0.15 }

    /* The road */
    if ((s.next -= dt) < 0) { s.next = 3.5 + Math.random() * 4; s.turnTo = (Math.random() - 0.5) * 2 }
    s.turn += (s.turnTo - s.turn) * (1 - Math.exp(-dt * 0.55))
    bend.value = s.turn * 0.00105
    hill.value = Math.sin(s.distance * 0.0016) * 0.00016 - 0.00006
    run.value = s.distance % 4800
    street.position.z = s.distance % LOOP

    /* Everybody else */
    others.forEach((one, i) => {
      one.z += (s.speed - one.speed) * dt
      one.kick *= Math.exp(-dt * 2.5)
      one.x += one.kick * dt
      one.spin *= Math.exp(-dt * 1.8)
      if (one.z > 16) send(one, -190 - Math.random() * 90)
      if (one.z < -330) send(one, -200)
      const [dx, dz] = [one.x - s.x, one.z]
      if (!done && s.safe === 0 && Math.abs(dz) < 4.25 && Math.abs(dx) < 1.74) {
        s.lives -= 1
        s.safe = 1.7
        s.shake = 1
        one.kick = Math.sign(dx || 1) * 7
        one.spin = Math.sign(dx || 1) * 0.8
        one.speed += 9
        s.speed *= 0.42
        s.vx = -Math.sign(dx || 1) * 5
        on('crash')
        if (s.playing) { if (s.lives <= 0) { s.over = 1.7; s.note = '' } else say(s.lives === 1 ? 'One more and it is over' : 'Mind the paint') } else s.lives = LIVES
      }
      if (!one.passed && dz > 3.2) {
        one.passed = true
        if (Math.abs(dx) < 2.75 && s.safe === 0 && !done) { s.near += 1; s.boost = Math.min(1, s.boost + 0.22); if (s.playing) { on('pass'); say('Close one +50') } }
      }
      place.compose(new Vector3(one.x, 0, one.z), new Quaternion().setFromAxisAngle(upright, -one.kick * 0.03 + one.spin * 0.3), new Vector3(1, one.tall, 1))
      for (const many of fleet) many.setMatrixAt(i, place)
    })
    for (const many of fleet) many.instanceMatrix.needsUpdate = true

    /* The car leans, squats and turns its wheels */
    car.position.set(s.x, 0, 0)
    car.rotation.y += (-s.vx * 0.021 - car.rotation.y) * Math.min(1, dt * 10)
    shell.rotation.z += (s.vx * 0.0085 - shell.rotation.z) * Math.min(1, dt * 8)
    shell.rotation.x += ((s.boosting ? -0.02 : braking ? 0.02 : 0) - shell.rotation.x) * Math.min(1, dt * 6)
    shell.position.y = Math.sin(s.time * 31) * 0.0035 * (s.speed / 40)
    shell.visible = s.safe === 0 || done || Math.sin(s.time * 38) > -0.45 || s.distance < 60
    for (const { steer, spin, side, front } of wheels) { if (front) steer.rotation.y += (-input.x * 0.32 - steer.rotation.y) * Math.min(1, dt * 9); spin.rotation.x -= side * s.speed * dt * 2.6 }
    brakes.forEach((one) => { one.material.opacity = braking || done ? 1 : 0.4; one.scale.setScalar(braking || done ? 1.25 : 0.85) })
    flames.forEach(({ flame, glow }, i) => {
      const hot = s.boosting ? 0.75 + Math.sin(s.time * 70 + i) * 0.2 : 0
      flame.material.opacity += (hot - flame.material.opacity) * Math.min(1, dt * 14)
      glow.material.opacity = flame.material.opacity
    })

    /* Camera */
    s.shake *= Math.exp(-dt * 4)
    const fast = MathUtils.clamp((s.speed - 26) / 52, 0, 1)
    const k = 1 - Math.exp(-dt * 7)
    camera.position.x += (s.x * 0.84 - camera.position.x) * k
    camera.position.y = 2.15 + Math.sin(s.time * 53) * s.shake * 0.09
    camera.position.z += (6.5 + fast * 0.9 - camera.position.z) * k
    camera.lookAt(camera.position.x + (s.x - camera.position.x) * 0.5 + s.turn * 0.35, 1.02, -8)
    camera.rotation.z += -s.vx * 0.0028 + Math.sin(s.time * 41) * s.shake * 0.02
    const fov = 50 + fast * 19
    if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * k; camera.updateProjectionMatrix() }
  }
  camera.position.set(0, 2.15, 6.6)
  reset()

  return {
    scene, camera, step,
    begin() { reset(); s.playing = true },
    leave() { s.playing = false; reset() },
    engine: () => (s.playing ? 0.25 + s.speed / 80 : 0),
    sign: () => (s.playing ? `${Math.round(score() / 10)}|${s.lives}|${Math.round(s.boost * 24)}|${Math.round(s.speed)}|${s.noteFor > 0 ? s.note : ''}|${s.over > 0}` : 'idle'),
    overlay(c, w, h) {
      if (!s.playing) return
      plate(c, 28, 26, 250, 56)
      plate(c, 28, 26, 8, 56, '#ff5fa8', 4)
      c.textBaseline = 'middle'
      c.fillStyle = '#fff'
      c.font = font(36, 800)
      c.fillText(score().toLocaleString('en-IN'), 52, 56)
      for (let i = 0; i < LIVES; i++) plate(c, 178 + i * 30, 44, 22, 20, i < s.lives ? EMBER : 'rgb(255 255 255 / .16)', 5)
      plate(c, w - 236, h - 104, 208, 78)
      c.font = font(44, 800)
      c.textAlign = 'right'
      c.fillStyle = '#fff'
      c.fillText(String(Math.round(s.speed * 3.6)), w - 110, h - 74)
      c.font = font(20, 600)
      c.textAlign = 'left'
      c.fillStyle = '#c8d0e4'
      c.fillText('km/h', w - 102, h - 70)
      plate(c, w - 220, h - 46, 176, 9, 'rgb(255 255 255 / .16)', 4)
      if (s.boost > 0.03) plate(c, w - 220, h - 46, 176 * s.boost, 9, '#6ab4ff', 4)
      c.textBaseline = 'alphabetic'
      if (s.over > 0) shout(c, w, h, 'WRECKED', '', '#ff8a5c')
      else if (s.noteFor > 0) { c.textAlign = 'center'; c.font = font(38, 700); c.shadowColor = '#000'; c.shadowBlur = 14; c.fillStyle = '#ffd9a0'; c.fillText(s.note, w / 2, h * 0.27); c.shadowBlur = 0; c.textAlign = 'left' }
    },
    dispose() {
      scene.traverse((part) => { const { geometry, material } = part as Mesh; geometry?.dispose(); for (const one of [material].flat()) one?.dispose() })
      plateMap.dispose()
      soft.dispose()
    },
  }
}

/** The soft dark patch under a car. */
function underside() {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 128
  const c = canvas.getContext('2d')!
  // A gradient per edge instead of a blur filter, which Safari does not have
  const image = c.createImageData(64, 128)
  for (let y = 0; y < 128; y++) for (let x = 0; x < 64; x++) {
    const [u, v] = [Math.min(1, (32 - Math.abs(x - 31.5)) / 15), Math.min(1, (64 - Math.abs(y - 63.5)) / 20)]
    image.data[(y * 64 + x) * 4 + 3] = 255 * u * u * (3 - 2 * u) * v * v * (3 - 2 * v)
  }
  c.putImageData(image, 0, 0)
  return new MeshBasicMaterial({ map: new CanvasTexture(canvas), transparent: true, opacity: 0.85, depthWrite: false })
}
