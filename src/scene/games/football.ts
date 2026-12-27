import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, CircleGeometry, Color, CylinderGeometry, DirectionalLight, DoubleSide, Fog, HemisphereLight, IcosahedronGeometry, MathUtils, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, RepeatWrapping, RingGeometry, Scene, ShaderMaterial, SRGBColorSpace, Sprite, SpriteMaterial, Vector3,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { breathe } from '../../lib/breathe'
import { loadBody } from '../loadPad'
import { EMBER, dice } from '../props'
import { font, plate, shout, type Game, type Hooks, type Input } from './game'
import { makeFootballer, type Footballer, type Kit } from './footballer'

/** The goal stands at z = 0 and is 7.32 by 2.44 m. The striker attacks towards -z. */
const GOAL = { half: 3.66, height: 2.44, deep: 1.9 }
const SECONDS = 60
const OURS: Kit = { skin: '#a8714c', shirt: '#e8380f', trim: '#ffe9dc', shorts: '#17181f', socks: '#e8380f', boots: '#f2f2f2', hair: '#14100e' }
const THEIRS: Kit = { skin: '#c08a63', shirt: '#dfe5f2', trim: '#2742a8', shorts: '#2742a8', socks: '#dfe5f2', boots: '#101218', hair: '#1c130d' }
const KEEPER: Kit = { skin: '#b87d57', shirt: '#b7e23a', trim: '#1b2410', shorts: '#1b2410', socks: '#b7e23a', boots: '#f2f2f2', hair: '#0f0c0a' }

export async function createFootball({ on, over, small }: Hooks): Promise<Game> {
  const body = await loadBody()
  const random = dice(9)
  const scene = new Scene()
  scene.background = new Color('#04060d')
  scene.fog = new Fog('#0b1220', 45, 130)
  const camera = new PerspectiveCamera(34, 16 / 9, 0.1, 220)

  const sheet = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) => {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    draw(canvas.getContext('2d')!)
    const texture = new CanvasTexture(canvas)
    texture.colorSpace = SRGBColorSpace
    texture.anisotropy = 8
    return texture
  }

  /* ---------- Pitch ---------- */
  const lines = sheet(1024, 1024, (c) => {
    // 48 m across and 48 m deep
    const m = 1024 / 48
    c.strokeStyle = 'rgb(255 255 255 / .92)'
    c.lineWidth = 0.14 * m
    const line = (x0: number, z0: number, x1: number, z1: number) => { c.beginPath(); c.moveTo((x0 + 24) * m, z0 * m); c.lineTo((x1 + 24) * m, z1 * m); c.stroke() }
    line(-24, 0.1, 24, 0.1)
    for (const [half, deep] of [[20.16, 16.5], [9.16, 5.5]]) { line(-half, 0, -half, deep); line(half, 0, half, deep); line(-half, deep, half, deep) }
    c.beginPath(); c.arc(24 * m, 11 * m, 9.15 * m, 0.93, Math.PI - 0.93); c.stroke()
    c.fillStyle = '#fff'
    c.beginPath(); c.arc(24 * m, 11 * m, 0.16 * m, 0, 7); c.fill()
  })
  const grass = new MeshStandardMaterial({ color: '#1d5226', roughness: 0.95 })
  grass.onBeforeCompile = (shader) => {
    shader.uniforms.lines = { value: lines }
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 g;').replace('#include <begin_vertex>', '#include <begin_vertex>\ng = position.xz;')
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 g; uniform sampler2D lines;
      float h2(vec2 p){ p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
      float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h2(i), h2(i + vec2(1., 0.)), f.x), mix(h2(i + vec2(0., 1.)), h2(i + 1.), f.x), f.y); }`)
      .replace('#include <map_fragment>', `
      float wide = max(length(dFdx(g)), length(dFdy(g)));
      float mow = smoothstep(-.12, .12, sin(g.y * 1.142)) * .5 + smoothstep(-.12, .12, sin(g.x * .7)) * .22;
      diffuseColor.rgb *= .78 + mow * .5 + (n2(g * vec2(26., 14.)) - .5) * .55 * smoothstep(.1, .02, wide) + (n2(g * 1.3) - .5) * .22;
      vec2 at = vec2(g.x + 24., g.y) / 48.;
      if (at.x > 0. && at.x < 1. && at.y > 0. && at.y < 1.) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.86), texture2D(lines, vec2(at.x, 1. - at.y)).a * .85);`)
  }
  const pitch = new Mesh(new PlaneGeometry(110, 100).rotateX(-Math.PI / 2).translate(0, 0, 30), grass)
  pitch.receiveShadow = true
  scene.add(pitch)

  /* ---------- Stands: rows of people in the dark, some of them holding up a light ---------- */
  await breathe()
  const crowd = sheet(1024, 512, (c) => {
    c.fillStyle = '#070a13'
    c.fillRect(0, 0, 1024, 512)
    for (let row = 0; row < 26; row++) for (let i = 0; i < 128; i++) {
      if (random() < 0.09) continue
      const [x, y] = [i * 8 + (row % 2) * 4 + random() * 3, 18 + row * 19 + random() * 3]
      const warm = random()
      const l = 16 + random() * 20
      c.fillStyle = warm < 0.42 ? `hsl(14 80% ${l}%)` : warm < 0.6 ? `hsl(220 18% ${l + 14}%)` : `hsl(222 28% ${l * 0.7}%)`
      c.beginPath(); c.ellipse(x, y + 9, 3.6, 7, 0, 0, 7); c.fill()
      c.fillStyle = `hsl(24 34% ${18 + random() * 20}%)`
      c.beginPath(); c.ellipse(x, y, 2.2, 2.9, 0, 0, 7); c.fill()
    }
  })
  crowd.wrapS = crowd.wrapT = RepeatWrapping
  const roar = { value: 0 }
  const clock = { value: 0 }
  const seats = new ShaderMaterial({
    side: DoubleSide, uniforms: { crowd: { value: crowd }, roar, clock },
    vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform sampler2D crowd; uniform float roar, clock; varying vec2 u;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5); }
      void main(){
        vec2 cell = floor(u * vec2(128., 26.));
        vec2 at = u; at.y += sin(clock * 9. + hash(cell) * 6.3) * .004 * roar;
        vec3 c = texture2D(crowd, at).rgb * (1. + roar * .8);
        float phone = step(.987 - roar * .03, hash(cell + floor(clock * .8 + hash(cell) * 9.)));
        c += vec3(.75, .84, 1.) * phone * smoothstep(.42, .0, length(fract(u * vec2(128., 26.)) - .5)) * 1.3;
        gl_FragColor = vec4(c * smoothstep(1.02, .35, fract(u.y * .5)) * .6, 1.);
        #include <colorspace_fragment>
      }`,
  })
  const stand = (w: number, place: (g: PlaneGeometry) => BufferGeometry) => {
    const g = new PlaneGeometry(w, 17)
    const uv = g.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (w / 34))
    return place(g)
  }
  scene.add(new Mesh(mergeGeometries([
    stand(96, (g) => g.rotateX(-0.62).translate(0, 8.6, -14)), stand(90, (g) => g.rotateX(-0.62).rotateY(Math.PI / 2).translate(-40, 8.6, 24)), stand(90, (g) => g.rotateX(-0.62).rotateY(-Math.PI / 2).translate(40, 8.6, 24)),
  ]), seats))
  const boards = sheet(2048, 64, (c) => {
    c.fillStyle = '#e8380f'
    c.fillRect(0, 0, 2048, 64)
    c.fillStyle = '#0a0f22'
    c.fillRect(683, 0, 683, 64)
    c.font = font(40, 800)
    c.textBaseline = 'middle'
    c.textAlign = 'center'
    c.fillStyle = '#fff'
    for (const [words, x] of [['VOHRA FIREHAWKS', 341], ['BOOK YOUR SLOT', 1024], ['PLAY UNDER THE LIGHTS', 1707]] as const) c.fillText(words, x, 35)
  })
  boards.wrapS = RepeatWrapping
  const led = new MeshBasicMaterial({ map: boards, color: new Color('#ffffff').multiplyScalar(0.62) })
  const strip = (w: number, place: (g: PlaneGeometry) => BufferGeometry) => { const g = new PlaneGeometry(w, 0.95); for (let i = 0; i < 4; i++) g.attributes.uv.setX(i, g.attributes.uv.getX(i) * (w / 30)); return place(g) }
  scene.add(new Mesh(mergeGeometries([strip(66, (g) => g.translate(0, 0.48, -5.6)), strip(70, (g) => g.rotateY(Math.PI / 2).translate(-30, 0.48, 29)), strip(70, (g) => g.rotateY(-Math.PI / 2).translate(30, 0.48, 29))]), led))

  /* ---------- Goal ---------- */
  const post = (a: Vector3, b: Vector3, r = 0.06) => {
    const way = b.clone().sub(a)
    const g = new CylinderGeometry(r, r, way.length(), 14)
    const mesh = new Mesh(g)
    mesh.position.copy(a).add(b).multiplyScalar(0.5)
    mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), way.normalize())
    mesh.updateMatrix()
    return g.applyMatrix4(mesh.matrix)
  }
  const [H, T, D] = [GOAL.half, GOAL.height, GOAL.deep]
  const frame = new Mesh(mergeGeometries([post(new Vector3(-H, 0, 0), new Vector3(-H, T, 0)), post(new Vector3(H, 0, 0), new Vector3(H, T, 0)), post(new Vector3(-H - 0.05, T, 0), new Vector3(H + 0.05, T, 0))]), new MeshStandardMaterial({ color: '#ffffff', roughness: 0.35, emissive: '#8f9bb5', emissiveIntensity: 0.35 }))
  frame.castShadow = true
  const mesh = sheet(64, 64, (c) => { c.strokeStyle = '#fff'; c.lineWidth = 7; c.strokeRect(0, 0, 64, 64) })
  mesh.wrapS = mesh.wrapT = RepeatWrapping
  const hit = { value: new Vector3() }
  const bulge = { value: 0 }
  const netting = new MeshBasicMaterial({ map: mesh, transparent: true, opacity: 0.5, side: DoubleSide, depthWrite: false })
  netting.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { hit, bulge })
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 hit; uniform float bulge;').replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.z -= exp(-dot(position - hit, position - hit) * .9) * bulge;')
  }
  const cloth = (w: number, h: number, place: (g: PlaneGeometry) => BufferGeometry) => { const g = new PlaneGeometry(w, h, 20, 10); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w * 5, uv.getY(i) * h * 5); return place(g) }
  const net = new Mesh(mergeGeometries([
    cloth(H * 2, T, (g) => g.translate(0, T / 2, -D)), cloth(D, T, (g) => g.rotateY(Math.PI / 2).translate(-H, T / 2, -D / 2)), cloth(D, T, (g) => g.rotateY(Math.PI / 2).translate(H, T / 2, -D / 2)), cloth(H * 2, D, (g) => g.rotateX(Math.PI / 2).translate(0, T, -D / 2)),
  ]), netting)
  net.renderOrder = 2
  scene.add(frame, net)

  /* ---------- Light ---------- */
  const glow = sheet(128, 128, (c) => { const g = c.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, '#fff'); g.addColorStop(0.1, 'rgb(220 232 255 / .7)'); g.addColorStop(0.35, 'rgb(150 180 255 / .13)'); g.addColorStop(1, 'rgb(120 150 255 / 0)'); c.fillStyle = g; c.fillRect(0, 0, 128, 128) })
  for (const x of [-34, -12, 12, 34]) for (const dx of [-1.6, 0, 1.6]) {
    const lamp = new Sprite(new SpriteMaterial({ map: glow, blending: AdditiveBlending, depthWrite: false, fog: false }))
    lamp.position.set(x + dx, 19.4, -21)
    lamp.scale.setScalar(8)
    scene.add(lamp)
  }
  const key = new DirectionalLight('#f3f6ff', 2.5)
  key.position.set(-14, 24, 20)
  key.castShadow = true
  key.shadow.mapSize.setScalar(small ? 1024 : 2048)
  Object.assign(key.shadow.camera, { left: -13, right: 13, top: 13, bottom: -13, near: 5, far: 70 })
  key.shadow.bias = -0.0008
  key.shadow.normalBias = 0.03
  const back = new DirectionalLight('#9db9ff', 1.9)
  back.position.set(12, 12, -18)
  scene.add(key, key.target, back, new HemisphereLight('#aebfe8', '#16301b', 0.8))
  await breathe()

  /* ---------- Ball: twelve dark patches on white ---------- */
  const R = 0.135
  const round = new IcosahedronGeometry(R, 6)
  const ico = new IcosahedronGeometry(1, 0).attributes.position as BufferAttribute
  const corners: Vector3[] = []
  for (let i = 0; i < ico.count; i++) { const v = new Vector3().fromBufferAttribute(ico, i).normalize(); if (!corners.some((one) => one.distanceTo(v) < 0.1)) corners.push(v) }
  const skin = new Float32Array(round.attributes.position.count * 3)
  const spot = new Vector3()
  for (let i = 0; i < round.attributes.position.count; i++) { spot.fromBufferAttribute(round.attributes.position as BufferAttribute, i).normalize(); skin.fill(corners.some((one) => one.dot(spot) > 0.93) ? 0.02 : 0.92, i * 3, i * 3 + 3) }
  round.setAttribute('color', new BufferAttribute(skin, 3))
  const ball = new Mesh(round, new MeshStandardMaterial({ vertexColors: true, roughness: 0.4 }))
  ball.castShadow = true
  const marker = new Mesh(new RingGeometry(0.42, 0.5, 40).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: '#ff7a45', transparent: true, opacity: 0.85, depthWrite: false }))
  // Where the shot is going, shown while it is being charged
  const aimMark = new Mesh(new RingGeometry(0.2, 0.27, 36), new MeshBasicMaterial({ color: '#ffd9a0', transparent: true, opacity: 0, depthTest: false, depthWrite: false }))
  const blob = new Mesh(new CircleGeometry(0.2, 20).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.35, depthWrite: false }))
  scene.add(ball, marker, aimMark, blob)

  /* ---------- Players ---------- */
  type Man = { man: Footballer; x: number; z: number; vx: number; vz: number; wait: number; home: number }
  const add = (kit: Kit): Man => { const man = makeFootballer(body, kit); scene.add(man.group); return { man, x: 0, z: 0, vx: 0, vz: 0, wait: 0, home: 0 } }
  const striker = add(OURS)
  await breathe()
  const backs = [add(THEIRS), add(THEIRS), add(THEIRS)]
  await breathe()
  const keeper = add(KEEPER)

  type Phase = 'run' | 'shot' | 'after'
  const s = { playing: false, phase: 'run' as Phase, left: SECONDS, goals: 0, charge: 0, held: false, after: 0, word: '', line: '', color: '#fff', shake: 0, time: 0, dive: 0, react: 0, target: new Vector3(), ready: 0 }
  const fly = new Vector3()
  const eye = new Vector3(0, 6, 40)
  const look = new Vector3(0, 1, 10)
  const bot = { x: 0, aim: 0.8, hold: 0 }

  function line() {
    Object.assign(striker, { x: (Math.random() - 0.5) * 16, z: 27 + Math.random() * 3, vx: 0, vz: -2 })
    striker.man.act(null)
    const strong = Math.min(3, s.playing ? 1 + Math.floor(s.goals / 2) : 2)
    backs.forEach((one, i) => {
      Object.assign(one, { x: MathUtils.clamp(striker.x * 0.5 + (i - 1) * 5.5 + (Math.random() - 0.5) * 3, -15, 15), z: 11 + i * 3.4 + Math.random() * 2, vx: 0, vz: 0, wait: 1.3 + i * 0.5, home: i })
      one.man.act(null)
      one.man.group.visible = i < strong
    })
    Object.assign(keeper, { x: 0, z: 0.7, vx: 0, vz: 0 })
    keeper.man.act(null)
    Object.assign(s, { phase: 'run', charge: 0, held: false, dive: 0, react: 0, ready: 0.35 })
    bot.x = 0; bot.hold = 0; bot.aim = Math.random() < 0.5 ? -0.85 : 0.85
    ball.position.set(striker.x, R, striker.z - 0.8)
    fly.set(0, 0, 0)
  }
  function end(word: string, text: string, color: string, seconds = 1.7) {
    Object.assign(s, { phase: 'after', after: seconds, word, line: text, color })
  }
  function shoot(aim: number) {
    const power = Math.min(1, 0.25 + s.charge * 0.9)
    striker.man.act('kick')
    const speed = 19 + power * 13
    // The stick picks the side. Too much power and it goes over
    s.target.set(MathUtils.clamp(aim * 3.35 + (Math.random() - 0.5) * 0.5 * power, -4.6, 4.6), 0.25 + s.charge ** 2 * 2.05 + Math.max(0, s.charge - 0.9) * 8, -0.1)
    const from = ball.position
    const time = Math.hypot(s.target.x - from.x, s.target.z - from.z) / speed
    fly.set((s.target.x - from.x) / time, (s.target.y - from.y) / time + 4.9 * time, (s.target.z - from.z) / time)
    s.phase = 'shot'
    s.react = 0.24 + Math.random() * 0.06
    on('kick')
  }
  const chase = (one: Man, dt: number, tx: number, tz: number, speed: number, grip = 5) => {
    const [dx, dz] = [tx - one.x, tz - one.z]
    const far = Math.hypot(dx, dz) || 1
    const go = Math.min(speed, far * 3)
    one.vx += ((dx / far) * go - one.vx) * Math.min(1, dt * grip)
    one.vz += ((dz / far) * go - one.vz) * Math.min(1, dt * grip)
  }

  function think(): Input {
    // The game shows itself: run at the goal, go round whoever is in the way, and shoot
    const near = backs.filter((one) => one.man.group.visible && one.z < striker.z + 0.4 && striker.z - one.z < 6 && Math.abs(one.x - striker.x) < 2.6).sort((a, b) => b.z - a.z)[0]
    const want = near ? Math.sign(striker.x - near.x || 1) : MathUtils.clamp(-striker.x * 0.12, -0.6, 0.6)
    bot.x += (want - bot.x) * 0.12
    const shootNow = striker.z < 14.5
    if (shootNow) bot.hold += 1 / 60
    return { x: shootNow ? bot.aim : bot.x, y: 1, fire: shootNow && bot.hold < 0.36 }
  }

  function step(dt: number, given: Input) {
    s.time += dt
    clock.value = s.time
    const input = s.playing ? given : think()
    // A shot that is in the air when time runs out still counts
    if (s.playing) { s.left = Math.max(0, s.left - dt); if (s.left === 0 && s.phase === 'run') return finish() }
    s.ready = Math.max(0, s.ready - dt)
    boards.offset.x = (s.time * 0.018) % 1

    /* The striker */
    const reach = Math.hypot(input.x, input.y)
    const push = Math.min(1, reach) / (reach || 1)
    if (s.phase === 'run') {
      const top = s.charge > 0 ? 4.6 : 7.1
      // Leaving the stick alone still jogs towards the goal
      const [wx, wz] = reach > 0.15 ? [input.x * push * top, -input.y * push * top] : [0, -2.2]
      striker.vx += (wx - striker.vx) * Math.min(1, dt * 6.5)
      striker.vz += (wz - striker.vz) * Math.min(1, dt * 6.5)
    } else { striker.vx *= Math.exp(-dt * 3); striker.vz *= Math.exp(-dt * 3) }
    striker.x = MathUtils.clamp(striker.x + striker.vx * dt, -19, 19)
    striker.z = MathUtils.clamp(striker.z + striker.vz * dt, 3.4, 33)
    const speed = Math.hypot(striker.vx, striker.vz)
    const heading = speed > 0.6 ? Math.atan2(-striker.vx, -striker.vz) : striker.man.state.turn
    striker.man.group.position.set(striker.x, 0, striker.z)
    striker.man.step(dt, speed, s.phase === 'after' && s.word === 'GOAL' ? Math.PI : heading, s.time)

    if (s.phase === 'run') {
      // The ball runs a little ahead and is touched on every stride
      const ahead = 0.62 + Math.abs(Math.sin(striker.man.state.stride)) * 0.34 * Math.min(1, speed / 5)
      const turn = striker.man.state.turn
      const [bx, bz] = [striker.x - Math.sin(turn) * ahead, striker.z - Math.cos(turn) * ahead]
      const k = Math.min(1, dt * 13)
      const [ox, oz] = [ball.position.x, ball.position.z]
      ball.position.set(ox + (bx - ox) * k, R, oz + (bz - oz) * k)
      roll(ball.position.x - ox, ball.position.z - oz)
      if (input.fire && s.ready === 0) { s.held = true; s.charge = Math.min(1, s.charge + dt / 0.75) }
      if (s.held && (!input.fire || s.charge >= 1)) { s.held = false; shoot(MathUtils.clamp(input.x, -1, 1)) }
    }

    /* The defenders close in, and slide when they are near enough */
    for (const one of backs) {
      if (!one.man.group.visible) continue
      const [dx, dz] = [ball.position.x - one.x, ball.position.z - one.z]
      const far = Math.hypot(dx, dz)
      one.wait = Math.max(0, one.wait - dt)
      const sliding = one.man.state.act === 'slide'
      if (sliding) {
        one.vx *= Math.exp(-dt * 1.7); one.vz *= Math.exp(-dt * 1.7)
        if (one.man.state.since > 1.2) { one.man.act(null); one.wait = 1 }
        if (s.phase === 'run' && one.man.state.since < 0.55 && far < 0.72) {
          on('tackle')
          striker.man.act('fall')
          fly.set(one.vx * 1.4, 1.6, one.vz * 1.4 + 3)
          end('TACKLED', 'Turn away before the slide', '#ffb29a', 1.4)
        }
      } else if (s.phase === 'run') {
        // One goes to the ball, the others stay between it and the goal
        const first = backs.every((other) => other === one || !other.man.group.visible || Math.hypot(ball.position.x - other.x, ball.position.z - other.z) >= far)
        const lead = 0.32
        if (first) chase(one, dt, ball.position.x + striker.vx * lead, ball.position.z + striker.vz * lead - 0.5, one.wait ? 1.6 : Math.min(5.2, 4 + s.goals * 0.2))
        else chase(one, dt, ball.position.x * 0.55 + (one.home - 1) * 2.4, Math.max(4, ball.position.z * 0.5), 4.2, 3)
        if (first && far < 2 && !one.wait) {
          one.man.act('slide')
          const go = 7.4 / (far || 1)
          one.vx = (dx + striker.vx * 0.16) * go
          one.vz = (dz + striker.vz * 0.16) * go
        }
      } else { one.vx *= Math.exp(-dt * 2.4); one.vz *= Math.exp(-dt * 2.4) }
      one.x += one.vx * dt
      one.z = Math.max(1.6, one.z + one.vz * dt)
      const pace = Math.hypot(one.vx, one.vz)
      one.man.group.position.set(one.x, 0, one.z)
      one.man.step(dt, sliding ? 0 : pace, pace > 1.2 ? Math.atan2(-one.vx, -one.vz) : Math.atan2(-dx, -dz), s.time)
    }

    /* The keeper narrows the angle, then goes for it */
    const shot = s.phase === 'shot'
    if (!shot && s.phase === 'run') chase(keeper, dt, MathUtils.clamp(ball.position.x * 0.2, -1.5, 1.5), 0.9 + Math.max(0, 9 - ball.position.z) * 0.16, 3, 6)
    if (shot) {
      s.react -= dt
      if (s.react <= 0 && !s.dive) {
        const gap = s.target.x - keeper.x
        if (Math.abs(gap) > 0.55) { s.dive = Math.sign(gap); keeper.man.act('dive', s.dive); keeper.vx = MathUtils.clamp(gap * 2.6, -4.1, 4.1) } else s.dive = 0.001
      }
    }
    if (s.dive) keeper.vx *= Math.exp(-dt * 1.3)
    keeper.x = MathUtils.clamp(keeper.x + keeper.vx * dt, -3.4, 3.4)
    keeper.z += (s.dive ? 0 : keeper.vz) * dt
    keeper.man.group.position.set(keeper.x, 0, keeper.z)
    keeper.man.step(dt, s.dive ? 0 : Math.abs(keeper.vx), Math.PI, s.time)

    /* The ball in the air */
    if (s.phase !== 'run') {
      const before = ball.position.z
      fly.y -= 9.8 * dt
      const [ox, oz] = [ball.position.x, ball.position.z]
      ball.position.addScaledVector(fly, dt)
      roll(ball.position.x - ox, ball.position.z - oz)
      if (ball.position.y < R) { ball.position.y = R; fly.y = Math.abs(fly.y) * 0.5; fly.x *= 0.92; fly.z *= 0.92; if (fly.y < 0.5) fly.y = 0 }
      const { x, y, z } = ball.position
      if (shot && before > keeper.z && z <= keeper.z) {
        // Hands reach further on the side he dives to
        const gap = x - keeper.x
        const [side, tall] = Math.abs(s.dive) === 1 ? [gap * s.dive, 1.75] : [Math.abs(gap), 2.35]
        if (side > -0.35 && side < (Math.abs(s.dive) === 1 ? 1.35 : 0.55) && y < tall) {
          on('save')
          fly.set(fly.x * 0.2 + Math.sign(gap || 1) * 4, 2.4, 6)
          end('SAVED', 'Go for the corner', '#cfe0ff')
        }
      }
      if (s.phase === 'shot' && z <= 0) {
        if (Math.abs(x) < H - 0.08 && y < T - 0.08) {
          s.goals += 1
          roar.value = 1
          s.shake = 1
          striker.man.act('cheer')
          on('goal')
          end('GOAL', s.playing ? '' : 'Your turn: press play', '#ffd9a0', 2.1)
        } else if (Math.abs(x) < H + 0.2 && y < T + 0.2) {
          on('post')
          fly.set(fly.x * 0.4 + (Math.random() - 0.5) * 4, 1.5, Math.abs(fly.z) * 0.45)
          end('OFF THE POST', 'So close', '#fff')
        } else end(y > T ? 'OVER' : 'WIDE', y > T ? 'Hold it a little less' : 'Less stick next time', '#fff', 1.4)
      }
      if (s.word === 'GOAL' && s.phase === 'after') {
        if (z < -D + 0.15 && fly.z < 0) { hit.value.copy(ball.position); bulge.value = 0.75; fly.set(fly.x * 0.08, 0.2, 0.7) }
        ball.position.x = MathUtils.clamp(ball.position.x, -H + 0.2, H - 0.2)
        ball.position.z = MathUtils.clamp(ball.position.z, -D + 0.12, -0.2)
      }
    }
    if (s.phase === 'after' && (s.after -= dt) <= 0) line()
    bulge.value *= Math.exp(-dt * 2.6)
    roar.value *= Math.exp(-dt * 0.8)
    s.shake *= Math.exp(-dt * 5)

    marker.visible = s.phase === 'run'
    marker.position.set(striker.x, 0.02, striker.z)
    aimMark.position.set(MathUtils.clamp(input.x, -1, 1) * 3.35, 0.25 + s.charge ** 2 * 2.05 + Math.max(0, s.charge - 0.9) * 8, 0.02)
    aimMark.material.opacity += ((s.playing && s.held ? 0.95 : 0) - aimMark.material.opacity) * Math.min(1, dt * 14)
    blob.position.set(ball.position.x, 0.012, ball.position.z)
    blob.material.opacity = 0.35 / (1 + ball.position.y * 2)
    // The shadow map follows the play, so it can stay small and sharp
    key.target.position.set(striker.x * 0.8, 0, striker.z - 6)
    key.position.set(key.target.position.x - 14, 24, key.target.position.z + 18)

    /* Camera: behind the striker, always with the goal in the picture */
    const chasing = s.phase !== 'run'
    const k = 1 - Math.exp(-dt * (chasing ? 2.6 : 4))
    eye.x += (striker.x * 0.86 - eye.x) * k
    eye.y += ((chasing ? 3.4 : 3.9) - eye.y) * k
    eye.z += (striker.z + (chasing ? 6.6 : 8.6) - eye.z) * k
    look.x += (MathUtils.lerp(striker.x, chasing ? ball.position.x : 0, chasing ? 0.6 : 0.22) - look.x) * k
    look.y += ((chasing ? 1.1 : 0.9) - look.y) * k
    look.z += ((chasing ? Math.max(0, ball.position.z) : striker.z - 6.5) - look.z) * k
    camera.position.set(eye.x + Math.sin(s.time * 60) * s.shake * 0.05, eye.y + Math.sin(s.time * 47) * s.shake * 0.05, eye.z)
    camera.lookAt(look)
  }
  const axis = new Vector3()
  function roll(dx: number, dz: number) {
    const far = Math.hypot(dx, dz)
    if (far > 1e-5) ball.rotateOnWorldAxis(axis.set(dz / far, 0, -dx / far), far / R)
  }
  function finish() {
    s.playing = false
    on('whistle')
    over({ score: s.goals, words: `${s.goals} ${s.goals === 1 ? 'goal' : 'goals'} in a minute` })
    s.goals = 0
    line()
  }
  line()

  return {
    scene, camera, step,
    begin() { Object.assign(s, { playing: true, left: SECONDS, goals: 0 }); line(); on('whistle') },
    leave() { s.playing = false; s.goals = 0; line() },
    engine: () => 0,
    sign: () => `${s.playing}|${Math.ceil(s.left)}|${s.goals}|${s.phase === 'after' ? s.word : ''}|${s.playing ? Math.round(s.charge * 24) : 0}`,
    overlay(c, w, h) {
      if (s.playing) {
        plate(c, 28, 26, 300, 56)
        plate(c, 28, 26, 8, 56, EMBER, 4)
        c.textBaseline = 'middle'
        c.font = font(28)
        c.fillStyle = '#fff'
        c.fillText('GOALS', 52, 56)
        c.font = font(36, 800)
        c.fillText(String(s.goals), 168, 56)
        c.font = font(28)
        c.fillStyle = s.left < 10 ? '#ff8a5c' : '#c8d0e4'
        c.fillText(`0:${String(Math.min(59, Math.max(0, Math.ceil(s.left - 0.001)))).padStart(2, '0')}`, 242, 56)
        c.textBaseline = 'alphabetic'
        if (s.charge > 0 && s.phase === 'run') {
          plate(c, w / 2 - 160, h - 54, 320, 22, 'rgb(6 8 16 / .7)', 11)
          plate(c, w / 2 - 156, h - 50, 312 * s.charge, 14, s.charge > 0.9 ? '#ff3b1c' : s.charge > 0.55 ? '#ffd9a0' : '#7fe0a8', 7)
        }
      }
      if (s.phase === 'after') shout(c, w, h, s.word, s.line, s.color)
    },
    dispose() {
      for (const { man } of [striker, keeper, ...backs]) man.dispose()
      for (const texture of [lines, crowd, boards, mesh, glow]) texture.dispose()
      scene.traverse((part) => { const { geometry, material } = part as Mesh; geometry?.dispose(); for (const one of [material].flat()) one?.dispose() })
    },
  }
}
