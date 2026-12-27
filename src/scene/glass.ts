import {
  ACESFilmicToneMapping, BufferGeometry, CanvasTexture, Color, DirectionalLight, ExtrudeGeometry, Group, LinearFilter, MathUtils, Mesh,
  MeshPhysicalMaterial, PMREMGenerator, PerspectiveCamera, PointLight, Raycaster, Scene, ShaderMaterial, ShapeGeometry, Texture, Vector2, Vector3, WebGLRenderer,
  type BufferAttribute, type Object3D,
} from 'three'
import { breathe, prepare } from '../lib/breathe'
import { keepUp } from './studio'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { loadPad } from './loadPad'
import { EMBER, PULSE, makeBall, makePad } from './props'
import { cracks, inset, outline, shatter, type Point } from './shards'

export type Realm = 'turf' | 'lounge'
export type Glass = Awaited<ReturnType<typeof createGlass>>

/** One world unit is one CSS pixel. */
const EDGE = 2.4
const DEPTH = 13
const homes = { wide: [0.715, 0.46], tall: [0.5, 0.655] } as const

type Shard = {
  group: Group; glass: Mesh<BufferGeometry, MeshPhysicalMaterial[]>; face: MeshPhysicalMaterial; print: Mesh<BufferGeometry, ShaderMaterial>
  x: number; y: number; lift: number; liftV: number; rx: number; rxV: number; ry: number; ryV: number; warm: number; r: number
}

const vertexShader = `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`
/* The picture behind the pane. Each shard bends it by its own amount, and red a little less than blue. */
const fragmentShader = `
  varying vec2 vUv;
  uniform sampler2D words, turf, lounge;
  uniform vec2 bend, fitTurf, fitLounge;
  uniform float realm, shown, portrait;
  vec3 look(sampler2D map, vec2 fit, vec2 at) {
    vec2 p = (at - .5) * fit + .5;
    return vec3(texture2D(map, p + bend * .82).r, texture2D(map, p + bend).g, texture2D(map, p + bend * 1.2).b);
  }
  void main() {
    vec3 picture = mix(look(turf, fitTurf, vUv), look(lounge, fitLounge, vUv), smoothstep(0., 1., realm));
    float side = mix(smoothstep(.2, .66, vUv.x), 1. - smoothstep(.36, .7, vUv.y), portrait);
    vec4 word = texture2D(words, vUv);
    float seen = side * shown;
    picture = min(picture * 1.18, 1.);
    float alpha = max(seen, word.a);
    gl_FragColor = vec4(mix(picture * seen, word.rgb, word.a) / max(alpha, .001), alpha);
  }`

export async function createGlass(canvas: HTMLCanvasElement, panel: HTMLElement, pictures: Record<Realm, string>, calm: boolean) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.toneMapping = ACESFilmicToneMapping
  await breathe()
  const scene = new Scene()
  const generator = new PMREMGenerator(renderer)
  const room = generator.fromScene(new RoomEnvironment(), 0.03)
  generator.dispose()
  await breathe()
  scene.environment = room.texture
  scene.environmentIntensity = 0.42
  const camera = new PerspectiveCamera(30, 1, 10, 20000)
  const root = new Group()
  scene.add(root)
  const key = new DirectionalLight('#e6eeff', 1.3)
  key.position.set(-1500, 2000, 800)
  const rim = new PointLight(EMBER, 0, 0, 1.4)
  scene.add(key, rim)

  /* ---------- Glass ---------- */
  const glow = { uAt: { value: new Vector3() }, uPower: { value: 0 }, uReach: { value: 300 }, uTint: { value: new Color() } }
  const tints = { turf: new Color(0.62, 0.27, 0.14), lounge: new Color(0.27, 0.34, 0.78) }
  const words = new CanvasTexture(document.createElement('canvas'))
  words.minFilter = LinearFilter
  words.generateMipmaps = false
  const shared = {
    words: { value: words as Texture }, turf: { value: new Texture() }, lounge: { value: new Texture() }, fitTurf: { value: new Vector2(1, 1) }, fitLounge: { value: new Vector2(1, 1) },
    realm: { value: 0 }, shown: { value: 0 }, portrait: { value: 0 },
  }
  // Quiet faces, so that the words stay readable, and polished edges that catch the light
  const edge = new MeshPhysicalMaterial({ color: '#26262c', roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.06, envMap: room.texture, envMapIntensity: 1.1 })
  function makeShard(i: number): Shard {
    const material = new MeshPhysicalMaterial({
      color: '#17171b', envMap: room.texture, envMapIntensity: 0.045, roughness: 0.36, clearcoat: 0.5, clearcoatRoughness: 0.12, iridescence: 0.5, iridescenceIOR: 1.3, iridescenceThicknessMinimum: 250, iridescenceThicknessMaximum: 650, specularIntensity: 0.35,
    })
    material.customProgramCacheKey = () => 'glass'
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, glow)
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vAt;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.0)).xyz;')
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vAt; uniform vec3 uAt, uTint; uniform float uPower, uReach;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nfloat away = length(vAt.xy - uAt.xy) / uReach; totalEmissiveRadiance += uTint * uPower * exp(-away * away * 1.6);')
    }
    const bend = new Vector2(Math.cos(i * 2.4), Math.sin(i * 2.4)).multiplyScalar(0.012 + (i % 3) * 0.007)
    const print = new Mesh(new BufferGeometry(), new ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...shared, bend: { value: bend } }, transparent: true, depthWrite: false, toneMapped: false }))
    print.renderOrder = 2
    const glass = new Mesh(new BufferGeometry(), [material, edge])
    const group = new Group()
    group.add(glass, print)
    root.add(group)
    return { group, glass, face: material, print, x: 0, y: 0, lift: 0, liftV: 0, rx: 0, rxV: 0, ry: 0, ryV: 0, warm: 0, r: 100 }
  }
  const shards: Shard[] = []

  let [width, height, left, top] = [1, 1, 0, 0]
  let [viewW, viewH] = [1, 1]
  let portrait = false
  let lines = cracks(false)
  const impact = { x: homes.wide[0] as number, y: homes.wide[1] as number }
  let gap = 0
  let gapV = 0
  let size = 100

  const open = () => Math.max(6, Math.min(12, width * 0.0065))
  /** Cuts the pane with its cracks fully open. While they open or close, each shard only grows or shrinks. */
  function build() {
    const pieces = shatter(width, height, [impact.x * width, impact.y * height], lines, size * 1.02).filter((piece) => piece.length > 2).map((piece) => inset(piece, open() / 2))
    const radius = Math.max(7, Math.min(20, width * 0.011))
    pieces.forEach((piece, i) => {
      const shard = (shards[i] ??= makeShard(i))
      const inner = inset(piece, EDGE)
      shard.group.visible = inner.length > 2
      if (inner.length < 3) return
      const cx = inner.reduce((sum, p) => sum + p[0], 0) / inner.length
      const cy = inner.reduce((sum, p) => sum + p[1], 0) / inner.length
      shard.r = Math.max(20, inner.reduce((sum, p) => sum + Math.hypot(p[0] - cx, p[1] - cy), 0) / inner.length)
      shard.x = left + cx - viewW / 2
      shard.y = viewH / 2 - top - cy
      shard.glass.geometry.dispose()
      shard.glass.geometry = new ExtrudeGeometry(outline(inner, cx, cy, radius), { depth: DEPTH, bevelEnabled: true, bevelThickness: EDGE * 1.1, bevelSize: EDGE, bevelSegments: 3, curveSegments: 5 })
      const face = new ShapeGeometry(outline(inset(piece, EDGE * 0.9), cx, cy, radius), 5)
      const at = face.attributes.position as BufferAttribute
      const uv = face.attributes.uv as BufferAttribute
      for (let n = 0; n < at.count; n++) uv.setXY(n, (at.getX(n) + cx) / width, 1 - (cy - at.getY(n)) / height)
      shard.print.geometry.dispose()
      shard.print.geometry = face
      shard.print.position.z = DEPTH + EDGE * 1.1 + 0.4
    })
    for (let i = pieces.length; i < shards.length; i++) shards[i].group.visible = false
  }

  /** Prints the headline on the glass, exactly where the page has it. */
  function print() {
    const sheet = words.image as HTMLCanvasElement
    const ratio = Math.min(2, Math.max(1.5, devicePixelRatio))
    sheet.width = Math.round(width * ratio)
    sheet.height = Math.round(height * ratio)
    const c = sheet.getContext('2d')!
    c.setTransform(ratio, 0, 0, ratio, 0, 0)
    c.clearRect(0, 0, width, height)
    for (const line of panel.querySelectorAll<HTMLElement>('[data-print]')) {
      const style = getComputedStyle(line)
      c.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
      c.letterSpacing = style.letterSpacing
      c.wordSpacing = style.wordSpacing
      const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = c.measureText('H')
      let [x, y] = [0, 0]
      for (let node: HTMLElement | null = line; node && node !== panel; node = node.offsetParent as HTMLElement | null) { x += node.offsetLeft; y += node.offsetTop }
      const ink = c.createLinearGradient(0, y, 0, y + line.offsetHeight)
      ink.addColorStop(0, '#f1f1f3')
      ink.addColorStop(1, '#cfcfd6')
      c.fillStyle = ink
      c.fillText(line.textContent ?? '', x, y + (line.offsetHeight - up - down) / 2 + up)
    }
    // A new size needs a new texture on the graphics card
    words.dispose()
    words.needsUpdate = true
  }

  /* ---------- What broke it ---------- */
  const thrown = new Group()
  root.add(thrown)
  await breathe()
  const ball = makeBall(0.7)
  await breathe()
  const holder: Record<Realm, Group> = { turf: new Group(), lounge: new Group() }
  holder.turf.add(ball)
  thrown.add(holder.turf, holder.lounge)
  holder.lounge.visible = false
  let gone = false
  let fetched = false
  /** The controller is only fetched when somebody asks for the lounge, or when the page has long been quiet. */
  let padReady: Promise<void> = Promise.resolve()
  const fetchPad = () => { if (fetched || gone) return; fetched = true; padReady = loadPad().then((parts) => {
    if (gone) return
    const pad = makePad(parts)
    pad.scale.setScalar(0.92)
    holder.lounge.add(pad)
    if (calm) return draw()
    return prepare(renderer, scene, camera)
  }).catch(() => {}) }
  const later = setTimeout(fetchPad, 1500)

  let realm: Realm = 'turf'
  let asked: Realm = 'turf'
  let time = 0
  let flight = 0 // 0 is at rest in the glass, otherwise the share of the way that is left
  let next: { at: { x: number; y: number }; realm: Realm } | null = null
  let spin = 0
  const pointer = { x: 0, y: 0, over: false }
  const tilt = { x: 0, y: 0 }
  const lean = { x: 0, y: 0 }
  const ray = new Raycaster()
  const spot = new Vector3()

  function bowl(at: { x: number; y: number }, to: Realm) {
    if (next) return
    next = { at, realm: to }
    flight = 1
    holder[realm].visible = false
    holder[to].visible = true
    spin = 9
  }
  function land() {
    if (!next) return
    Object.assign(impact, next.at)
    realm = next.realm
    lines = cracks(portrait, 0.8)
    next = null
    flight = 0
    gapV = 260
    build()
    for (const shard of shards) {
      const dx = shard.x - (left + impact.x * width - viewW / 2)
      const dy = shard.y - (viewH / 2 - top - impact.y * height)
      const near = Math.max(0.15, 1 - Math.hypot(dx, dy) / (height * 1.1))
      shard.liftV -= 900 * near
      shard.ryV += (dx > 0 ? -1 : 1) * 2.6 * near
      shard.rxV += (dy > 0 ? 1 : -1) * 2.6 * near
    }
  }

  const spring = (value: number, speed: number, target: number, dt: number, stiff = 150, damp = 17): [number, number] => {
    const v = speed + (-(value - target) * stiff - speed * damp) * dt
    return [value + v * dt, v]
  }

  function step(dt: number) {
    time += dt
    const soft = 1 - Math.exp(-dt / 0.3)
    const nx = pointer.over ? (pointer.x / viewW) * 2 - 1 : Math.sin(time * 0.4) * 0.35
    const ny = pointer.over ? 1 - (pointer.y / viewH) * 2 : Math.cos(time * 0.33) * 0.35
    tilt.y += (MathUtils.degToRad(nx * 3.6) - tilt.y) * soft
    tilt.x += (MathUtils.degToRad(-ny * 3) - tilt.x) * soft
    lean.x += (nx - lean.x) * soft
    lean.y += (ny - lean.y) * soft
    root.rotation.set(tilt.x, tilt.y, 0)

    const aim = next?.realm ?? realm
    shared.realm.value += ((aim === 'lounge' ? 1 : 0) - shared.realm.value) * Math.min(1, dt * 3.2)
    shared.shown.value += (1 - shared.shown.value) * Math.min(1, dt * 1.6)
    glow.uTint.value.copy(tints.turf).lerp(tints.lounge, shared.realm.value)

    // The old cracks close while the ball is on its way
    ;[gap, gapV] = next ? [Math.max(0.8, gap - gap * dt * 9), 0] : spring(gap, gapV, open(), dt, 120, 15)

    root.updateMatrixWorld()
    let under = -1
    if (pointer.over && !next) {
      ray.setFromCamera(new Vector2(nx, ny), camera)
      const hit = ray.intersectObjects(shards.filter((s) => s.group.visible).map((s) => s.glass), false)[0]
      if (hit) { under = shards.findIndex((s) => s.glass === hit.object); spot.copy(hit.point) }
    }
    glow.uPower.value += ((under >= 0 ? 0.34 : 0) - glow.uPower.value) * Math.min(1, dt * 5)
    glow.uAt.value.lerp(spot, Math.min(1, dt * 14))
    glow.uReach.value = Math.max(220, width * 0.2)

    shards.forEach((shard, i) => {
      const on = i === under
      let [rx, ry] = [0, 0]
      if (on) {
        const local = root.worldToLocal(spot.clone())
        ry = -MathUtils.clamp((local.x - shard.x) / (width * 0.14), -1, 1) * 0.13
        rx = MathUtils.clamp((local.y - shard.y) / (height * 0.22), -1, 1) * 0.13
      }
      ;[shard.lift, shard.liftV] = spring(shard.lift, shard.liftV, on ? 24 : 0, dt, 170, 15)
      ;[shard.rx, shard.rxV] = spring(shard.rx, shard.rxV, rx, dt)
      ;[shard.ry, shard.ryV] = spring(shard.ry, shard.ryV, ry, dt)
      shard.warm += ((on ? 1 : 0) - shard.warm) * Math.min(1, dt * 7)
      shard.face.iridescence = 0.5 + shard.warm * 0.5
      shard.face.envMapIntensity = 0.045 + shard.warm * 0.12
      shard.group.position.set(shard.x, shard.y, shard.lift)
      shard.group.rotation.set(shard.rx, shard.ry, 0)
      const grown = 1 + (open() - gap) / 2 / shard.r
      shard.group.scale.set(grown, grown, 1)
    })

    if (next) { flight -= dt / 0.46; if (flight <= 0) land() }
    spin *= Math.exp(-dt * (next ? 0.2 : 2.6))
    pose()
  }

  function pose() {
    const to = next?.at ?? impact
    const x = left + to.x * width - viewW / 2
    const y = viewH / 2 - top - to.y * height
    const f = Math.max(0, flight)
    const lounge = (next?.realm ?? realm) === 'lounge'
    // From behind the visitor's shoulder, dipping late
    thrown.position.set(x + f * width * 0.16, y - f * height * 0.5 + Math.sin(f * Math.PI) * height * 0.24, (lounge ? 70 : 34) + f * camera.position.z * 0.78 + Math.sin(time * 0.9) * 5)
    thrown.scale.setScalar(lounge ? size * 0.98 : size)
    holder.turf.rotation.set(0.42 - lean.y * 0.3 + spin * 1.4, 0.24 + lean.x * 0.42 + Math.sin(time * 0.31) * 0.16, 0.5 + spin * 0.3)
    holder.lounge.rotation.set(-0.42 - lean.y * 0.3 + spin * 0.7, lean.x * 0.5 + Math.sin(time * 0.5) * 0.12, -0.16 + Math.sin(time * 0.37) * 0.05 + spin * 0.25)
    rim.color.set(lounge ? PULSE : EMBER)
    rim.position.set(x + size * 1.5, y - size * 1.25, -size * 0.35)
    rim.intensity = size ** 1.4 * 14
  }

  // Drawing before the graphics card is ready would hold up the whole page
  let warm = calm
  function draw() { if (!warm) return; renderer.render(scene, camera); place() }

  /** Lays the words and buttons of the page on the tilted pane, so they can be read, selected and pressed. */
  function place() {
    const z = DEPTH
    const corner = (x: number, y: number) => {
      const p = root.localToWorld(new Vector3(left + x - viewW / 2, viewH / 2 - top - y, z)).project(camera)
      return [((p.x + 1) / 2) * viewW - left, ((1 - p.y) / 2) * viewH - top]
    }
    const [p0, p1, p2, p3] = [corner(0, 0), corner(width, 0), corner(width, height), corner(0, height)]
    const [dx1, dx2, dx3] = [p1[0] - p2[0], p3[0] - p2[0], p0[0] - p1[0] + p2[0] - p3[0]]
    const [dy1, dy2, dy3] = [p1[1] - p2[1], p3[1] - p2[1], p0[1] - p1[1] + p2[1] - p3[1]]
    const den = dx1 * dy2 - dx2 * dy1
    const g = (dx3 * dy2 - dx2 * dy3) / den
    const h = (dx1 * dy3 - dx3 * dy1) / den
    panel.style.transform = `matrix3d(${(p1[0] - p0[0] + g * p1[0]) / width},${(p1[1] - p0[1] + g * p1[1]) / width},0,${g / width},${(p3[0] - p0[0] + h * p3[0]) / height},${(p3[1] - p0[1] + h * p3[1]) / height},0,${h / height},0,0,1,0,${p0[0]},${p0[1]},0,1)`
  }

  const fit = (picture: Texture, into: Vector2) => {
    const image = picture.image as HTMLImageElement | undefined
    if (!image?.width) return
    const ratio = width / height / (image.width / image.height)
    // A little closer than needed, so that bending never reaches past the edge
    into.set(Math.min(1, ratio), Math.min(1, 1 / ratio)).multiplyScalar(0.93)
  }
  const load = (name: Realm) => {
    const image = new Image()
    image.src = pictures[name]
    return image.decode().then(() => {
      const picture = shared[name].value
      picture.image = image
      picture.minFilter = LinearFilter
      picture.generateMipmaps = false
      picture.needsUpdate = true
      fit(picture, name === 'turf' ? shared.fitTurf.value : shared.fitLounge.value)
      if (calm) draw()
    }).catch(() => {})
  }
  void load('turf').then(() => load('lounge'))

  let frame = 0
  let last = 0
  let sharp = Math.min(devicePixelRatio, 1.6)
  const easy = keepUp((share) => { sharp = Math.max(0.8, sharp * share); renderer.setPixelRatio(sharp) })
  function loop(now: number) {
    frame = requestAnimationFrame(loop)
    const dt = Math.min(0.033, (now - last) / 1000)
    easy(now - last)
    last = now
    if (dt <= 0) return
    step(dt)
    draw()
  }

  return {
    resize() {
      viewW = canvas.clientWidth
      viewH = canvas.clientHeight
      width = panel.offsetWidth
      height = panel.offsetHeight
      left = panel.offsetLeft
      top = panel.offsetTop
      if (!width || !viewW) return
      const turned = height > width
      if (turned !== portrait || !shards.length) {
        portrait = turned
        const home = portrait ? homes.tall : homes.wide
        Object.assign(impact, { x: home[0], y: home[1] })
        lines = cracks(portrait)
      }
      shared.portrait.value = portrait ? 1 : 0
      size = portrait ? Math.min(width * 0.235, height * 0.122) : Math.min(height * 0.215, width * 0.115)
      const away = viewH / 2 / Math.tan(MathUtils.degToRad(15))
      camera.aspect = viewW / viewH
      camera.position.z = away
      camera.near = away / 20
      camera.far = away * 10
      camera.updateProjectionMatrix()
      renderer.setPixelRatio(sharp)
      renderer.setSize(viewW, viewH, false)
      fit(shared.turf.value, shared.fitTurf.value)
      fit(shared.lounge.value, shared.fitLounge.value)
      print()
      if (calm) { gap = 9; shared.shown.value = 1; build(); shards.forEach((s) => s.group.position.set(s.x, s.y, 0)); pose() }
      else build()
      draw()
    },
    /** Prints the words again after the page changed them. */
    print() { print(); if (calm) draw() },
    point(x: number, y: number, over: boolean) { Object.assign(pointer, { x, y, over }) },
    /** Throws at a point of the canvas. */
    throwAt(x: number, y: number) {
      if (calm) return
      const inX = size * 1.1 / width
      const inY = size * 1.1 / height
      bowl({ x: MathUtils.clamp((x - left) / width, inX, 1 - inX), y: MathUtils.clamp((y - top) / height, inY, 1 - inY) }, realm)
    },
    setRealm(to: Realm) {
      asked = to
      if (to === 'lounge') fetchPad()
      if (to === (next?.realm ?? realm)) return
      const home = portrait ? homes.tall : homes.wide
      if (calm) {
        holder[realm].visible = false
        realm = to
        holder[to].visible = true
        shared.realm.value = to === 'lounge' ? 1 : 0
        pose()
        draw()
        return
      }
      // Nothing flies before there is something to throw
      void (to === 'lounge' ? padReady : Promise.resolve()).then(() => {
        if (gone || asked !== to || to === (next?.realm ?? realm)) return
        if (next) land()
        bowl({ x: home[0], y: home[1] }, to)
      })
    },
    /** Prepares everything for the graphics card in small steps, so that the first frame is not felt. */
    async warm() { await prepare(renderer, scene, camera); warm = true; draw() },
    start() { if (!frame && !calm) { last = performance.now(); frame = requestAnimationFrame(loop) } },
    stop() { cancelAnimationFrame(frame); frame = 0 },
    dispose() {
      gone = true
      clearTimeout(later)
      cancelAnimationFrame(frame)
      frame = 0
      scene.traverse((object: Object3D) => {
        if (!(object instanceof Mesh)) return
        object.geometry.dispose()
        for (const material of [object.material].flat()) { material.map?.dispose(); material.bumpMap?.dispose(); material.dispose() }
      })
      for (const map of [shared.words, shared.turf, shared.lounge]) map.value.dispose()
      room.dispose()
      renderer.dispose()
      panel.style.transform = ''
    },
  }
}
export type { Point }
