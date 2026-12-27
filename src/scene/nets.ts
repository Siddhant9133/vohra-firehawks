import {
  ACESFilmicToneMapping, AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, Euler, Mesh, MeshBasicMaterial, PCFShadowMap, PerspectiveCamera,
  PointLight, Points, PointsMaterial, Quaternion, RingGeometry, ShaderMaterial, Vector3, WebGLRenderer,
} from 'three'
import { breathe, prepare } from '../lib/breathe'
import { GAP_WIDTH, gapAngle, judge, type Result, type Shot } from '../lib/over'
import { GROUND, buildArena, makeMachine, makeStumps } from './arena'
import { makeBat } from './bat'
import { EMBER, makeBall } from './props'
import { keepUp, studio } from './studio'

export type NetsEvent = 'release' | 'bounce' | 'swing' | 'bat' | 'net' | 'stumps'
export type Nets = Awaited<ReturnType<typeof createNets>>
type Ball = { speed: number; time: number; pace: number; line: number; straight: boolean; pitched: number; open: number; bounced: boolean; swung: { shot: Shot; at: number } | null; result: Result | null; over: number }

const RELEASE = new Vector3(0, 1.87, GROUND.bowler + 0.35)
const MEET = -0.95
const G = 9.81
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))

/** The batter's view in the nets. It plays the balls and says what became of them; the score is kept outside. */
export async function createNets(canvas: HTMLCanvasElement, { calm, small, on, done }: { calm: boolean; small: boolean; on: (event: NetsEvent, quality?: number) => void; done: (result: Result) => void }) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  renderer.shadowMap.enabled = !small
  renderer.shadowMap.type = PCFShadowMap
  const arena = await buildArena({ blades: small ? 6000 : 24000, shadows: !small })
  const { scene } = arena
  const light = studio(renderer)
  scene.environment = light.texture
  scene.environmentIntensity = 0.16
  arena.towers.forEach((tower) => tower.set(1))
  arena.bench(1)

  await breathe()
  const machine = makeMachine()
  machine.group.position.z = GROUND.bowler
  const stumps = makeStumps()
  stumps.group.position.z = 1.22
  const far = makeStumps()
  far.group.position.z = -19.4
  const ball = makeBall()
  // A shade larger than life, or nobody would see it coming
  ball.scale.setScalar(0.05)
  ball.traverse((part) => { part.castShadow = true })
  ball.visible = false
  await breathe()
  const { bat, hands } = makeBat()
  await breathe()
  // A soft light over the batter's shoulder, so that the bat is not a shadow
  const fill = new PointLight('#dfe6ff', 2.6, 4.5)
  fill.position.set(0.5, 2.3, 1.5)
  scene.add(fill)
  scene.add(machine.group, stumps.group, far.group, ball, bat, ...hands.map(({ sleeve }) => sleeve))

  // The trail behind the ball
  const LENGTH = 26
  const trailAt = new BufferAttribute(new Float32Array(LENGTH * 2 * 3), 3)
  const trailAge = new BufferAttribute(new Float32Array(Array.from({ length: LENGTH * 2 }, (_, i) => (i >> 1) / (LENGTH - 1))), 1)
  const trailShape = new BufferGeometry()
  trailShape.setAttribute('position', trailAt)
  trailShape.setAttribute('age', trailAge)
  trailShape.setIndex(Array.from({ length: LENGTH - 1 }, (_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3]).flat())
  const trail = new Mesh(trailShape, new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, uniforms: { tint: { value: new Color(EMBER) }, power: { value: 1 } },
    vertexShader: 'attribute float age; varying float a; void main(){ a = age; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'uniform vec3 tint; uniform float power; varying float a; void main(){ gl_FragColor = vec4(mix(vec3(1., .86, .7), tint, min(1., a * 3.)) * pow(1. - a, 2.) * .55 * power, 1.); }',
  }))
  trail.frustumCulled = false
  const past = Array.from({ length: LENGTH }, () => new Vector3())
  const corner = new Vector3()
  const [least, most] = [new Vector3(-GROUND.half + 0.12, 0, GROUND.back + 0.12), new Vector3(GROUND.half - 0.12, GROUND.height - 0.12, 9)]
  let held = 0

  // The open gap: a curtain of light on the net, and the wedge of turf that leads to it
  const feet = new Vector3(0, 0, -0.4)
  const edge = (angle: number, inset = 0.12) => {
    const [dx, dz] = [Math.sin(angle), -Math.cos(angle)]
    const side = (GROUND.half - inset) / Math.max(1e-4, Math.abs(dx))
    const back = (feet.z - GROUND.back - inset) / Math.max(1e-4, -dz)
    const t = Math.min(side, back)
    return new Vector3(feet.x + dx * t, 0, feet.z + dz * t)
  }
  const glowing = (fragment: string) => new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, uniforms: { time: { value: 0 }, power: { value: 0 } },
    vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform float time; uniform float power; varying vec2 u; void main(){ ${fragment} }`,
  })
  const curtain = new Mesh(new BufferGeometry(), glowing(`float side = smoothstep(0., .06, u.x) * smoothstep(1., .94, u.x);
    float bars = .55 + .45 * smoothstep(.35, .5, abs(fract(u.y * 7. - time * .7) - .5));
    gl_FragColor = vec4(vec3(1., .36, .13) * side * pow(1. - u.y, 1.5) * bars * power, 1.);`))
  const wedge = new Mesh(new BufferGeometry(), glowing(`float side = smoothstep(0., .1, u.x) * smoothstep(1., .9, u.x);
    float run = smoothstep(.0, .25, fract(u.y * 5. - time * .9)) ;
    gl_FragColor = vec4(vec3(1., .33, .1) * side * u.y * (.10 + .10 * run) * power, 1.);`))
  function openGap(gap: number) {
    const [from, to] = [gapAngle(gap) - GAP_WIDTH / 2 + 0.02, gapAngle(gap) + GAP_WIDTH / 2 - 0.02]
    const N = 24
    const wall: number[] = []
    const ground: number[] = []
    const uv: number[] = []
    const index: number[] = []
    for (let i = 0; i <= N; i++) {
      const p = edge(from + ((to - from) * i) / N)
      wall.push(p.x, 0.05, p.z, p.x, 3.4, p.z)
      ground.push(feet.x + (p.x - feet.x) * 0.16, 0.03, feet.z + (p.z - feet.z) * 0.16, p.x, 0.03, p.z)
      uv.push(i / N, 0, i / N, 1)
      if (i < N) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3)
    }
    for (const [mesh, points] of [[curtain, wall], [wedge, ground]] as const) {
      mesh.geometry.dispose()
      mesh.geometry = new BufferGeometry()
      mesh.geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3))
      mesh.geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
      mesh.geometry.setIndex(index)
    }
  }
  openGap(2)
  curtain.renderOrder = 6
  wedge.renderOrder = 1

  // Where the shot will go, and the ring that closes as the ball arrives
  const arrow = new Mesh(new BufferGeometry(), glowing('float dash = step(.42, fract(u.y * 9. - time * 1.6)); gl_FragColor = vec4(vec3(.75, .84, 1.) * (1. - u.y) * dash * .55 * power, 1.);'))
  arrow.geometry.setAttribute('position', new BufferAttribute(new Float32Array([-0.035, 0, -0.9, 0.035, 0, -0.9, -0.035, 0, -7, 0.035, 0, -7]), 3))
  arrow.geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2))
  arrow.geometry.setIndex([0, 1, 2, 2, 1, 3])
  arrow.position.set(feet.x, 0.035, feet.z)
  const ring = (inner: number, outer: number, color: string) => new Mesh(new RingGeometry(inner, outer, 72), new MeshBasicMaterial({ color, transparent: true, opacity: 0, depthTest: false, depthWrite: false, side: DoubleSide, fog: false }))
  const target = ring(0.118, 0.124, '#ffffff')
  const closing = ring(0.96, 1, '#ff8a5c')
  target.renderOrder = closing.renderOrder = 8
  scene.add(trail, curtain, wedge, arrow, target, closing)

  // Dust off the pitch, splinters of light off the bat
  const GRAINS = 90
  const grains = Array.from({ length: GRAINS }, () => ({ p: new Vector3(0, -9, 0), v: new Vector3(), life: 0 }))
  const grainAt = new BufferAttribute(new Float32Array(GRAINS * 3).fill(-9), 3)
  const dustShape = new BufferGeometry()
  dustShape.setAttribute('position', grainAt)
  const dust = new Points(dustShape, new PointsMaterial({ color: '#ffd9a0', size: 0.02, transparent: true, opacity: 0.8, depthWrite: false, blending: AdditiveBlending }))
  dust.frustumCulled = false
  scene.add(dust)
  let nextGrain = 0
  const burst = (at: Vector3, count: number, speed: number, lift: number) => {
    for (let i = 0; i < count; i++) {
      const grain = grains[(nextGrain = (nextGrain + 1) % GRAINS)]
      grain.p.copy(at)
      grain.v.set((Math.random() - 0.5) * speed, Math.random() * lift, (Math.random() - 0.5) * speed)
      grain.life = 0.35 + Math.random() * 0.5
    }
  }

  const camera = new PerspectiveCamera(50, 1, 0.04, 320)
  const eye = new Vector3(-0.16, 1.66, 0.78)
  const look = new Vector3(0, 0.95, -9)
  const wantLook = new Vector3()
  const wantEye = new Vector3()
  let fov = 50
  let portrait = false

  const state = { aim: 0, aimNow: 0, time: 0, slow: 1, shake: 0, cut: 0, swing: 9, swingShot: 'ground' as Shot, swingAim: 0, live: null as Ball | null, wait: 0, spin: 0 }
  const velocity = new Vector3()
  const spare = new Vector3()
  const flying = stumps.stumps.concat(stumps.bails).map((part) => ({ part, home: part.position.clone(), v: new Vector3(), w: new Vector3(), loose: false }))
  const reset = () => { for (const one of flying) { one.part.position.copy(one.home); one.part.rotation.set(0, 0, 0); one.loose = false } }

  /** Where the ball is on its way down the pitch. `f` is 1 when it meets the bat. */
  function path(b: Ball, f: number, into: Vector3) {
    const z = RELEASE.z + (MEET - RELEASE.z) * f
    const p = b.pitched
    const y = f < p ? RELEASE.y + (0.05 - RELEASE.y) * (0.45 * (f / p) + 0.55 * (f / p) ** 2) : 0.05 + 0.8 * Math.sin(Math.min(1.9, ((f - p) / (1 - p)) * 1.25)) * 0.78
    const x = f < p ? b.line * 0.5 * (f / p) : b.line * (0.5 + 0.5 * ((f - p) / (1 - p)))
    return into.set(x, Math.max(0.05, y), z)
  }

  // The swing, from the lift behind the shoulder to the finish. Angle 0 is a hanging bat, more swings it forward
  const stand = { at: new Vector3(0.36, 1.06, -0.12), turn: new Quaternion().setFromEuler(new Euler(-2.62, 0.5, -0.66)) }
  const poses = [
    { t: 0, ...stand },
    { t: 0.05, at: new Vector3(0.16, 1.1, -0.2), turn: new Quaternion().setFromEuler(new Euler(-1.45, 0.1, -0.2)) },
    { t: 0.095, at: new Vector3(0.0, 1.02, -0.52), turn: new Quaternion().setFromEuler(new Euler(0.12, 0, 0)) },
    { t: 0.17, at: new Vector3(-0.08, 1.2, -0.72), turn: new Quaternion().setFromEuler(new Euler(1.35, -0.15, 0.2)) },
    { t: 0.32, at: new Vector3(-0.2, 1.42, -0.5), turn: new Quaternion().setFromEuler(new Euler(2.45, -0.4, 0.55)) },
    { t: 0.75, at: new Vector3(-0.2, 1.4, -0.46), turn: new Quaternion().setFromEuler(new Euler(2.5, -0.42, 0.58)) },
    { t: 1.35, ...stand },
  ]
  // One smooth curve through all of them: the speed never jumps from one pose to the next
  poses.forEach((pose, i) => { const before = poses[i - 1]?.turn; if (before && before.dot(pose.turn) < 0) pose.turn = pose.turn.clone().set(-pose.turn.x, -pose.turn.y, -pose.turn.z, -pose.turn.w) })
  const knots = poses.map(({ at, turn }) => [at.x, at.y, at.z, turn.x, turn.y, turn.z, turn.w])
  const slopes = knots.map((now, i) => now.map((_, k) => (i === 0 || i === knots.length - 1 || i === 5 ? 0 : (knots[i + 1][k] - knots[i - 1][k]) / (poses[i + 1].t - poses[i - 1].t))))
  const curve = [0, 0, 0, 0, 0, 0, 0]
  const turnAim = new Quaternion()
  const up = new Vector3(0, 1, 0)
  function poseBat() {
    const t = state.swing
    let i = 0
    while (i < poses.length - 2 && t > poses[i + 1].t) i++
    const [a, b] = [poses[i], poses[i + 1]]
    const f = clamp((t - a.t) / (b.t - a.t))
    const span = b.t - a.t
    const [f2, f3] = [f * f, f * f * f]
    for (let k = 0; k < 7; k++) curve[k] = (2 * f3 - 3 * f2 + 1) * knots[i][k] + (f3 - 2 * f2 + f) * span * slopes[i][k] + (3 * f2 - 2 * f3) * knots[i + 1][k] + (f3 - f2) * span * slopes[i + 1][k]
    bat.position.set(curve[0], curve[1], curve[2])
    bat.quaternion.set(curve[3], curve[4], curve[5], curve[6]).normalize()
    const swinging = clamp(1 - Math.max(0, t - 0.7) / 0.6) * (t < 1.3 ? 1 : 0)
    turnAim.setFromAxisAngle(up, -state.swingAim * 0.75 * swinging)
    bat.quaternion.premultiply(turnAim)
    bat.position.x += state.aimNow * 0.05 * (1 - swinging)
    // Breathing, and small taps while waiting
    if (t > 1.3 && !calm) bat.position.y += Math.sin(state.time * 1.7) * 0.006
    bat.updateMatrixWorld()
    for (const { sleeve, wrist, elbow, hand } of hands) {
      sleeve.position.copy(spare.copy(wrist).applyMatrix4(hand.matrixWorld))
      const way = spare.copy(elbow).sub(sleeve.position)
      sleeve.scale.y = way.length()
      sleeve.quaternion.setFromUnitVectors(up, way.normalize())
    }
  }

  function strike(b: Ball, result: Result) {
    const { angle, ball: runs, way, quality } = result
    const flat = way === 'roof' ? 7 : runs === 6 ? 25 : b.swung?.shot === 'loft' ? 19 : runs === 4 ? 25 : runs === 2 ? 17 : 9
    const lift = way === 'roof' ? 13.5 : runs === 6 ? 8.4 : b.swung?.shot === 'loft' ? 5.4 : 0.9
    velocity.set(Math.sin(angle) * flat, lift, -Math.cos(angle) * flat)
    burst(ball.position, 22, 2.4, 1.6)
    on('bat', quality)
    if (!calm) {
      state.shake = 0.35 + quality * 0.65
      state.slow = runs === 6 ? 0.22 : runs === 4 ? 0.4 : 1
    }
  }

  function playBall(b: Ball, dt: number) {
    b.time += dt
    const f = b.time / b.pace
    if (b.time < 0) {
      // Fed into the machine: the lamp turns from red to green
      ball.visible = false
      return
    }
    if (!ball.visible) { ball.visible = true; held = 0; on('release') }
    if (!b.bounced && f >= b.pitched) {
      b.bounced = true
      on('bounce')
      burst(path(b, b.pitched, spare), 16, 1.2, 1.1)
    }
    if (!b.result) {
      path(b, f, ball.position)
      ball.rotation.x -= dt * 26
      const off = b.swung ? b.swung.at - b.pace : 0
      if (b.swung && Math.abs(off) < 0.15 && b.time >= Math.max(b.swung.at + 0.045, b.pace - 0.015)) {
        const result = judge(b.swung.shot, off, state.swingAim, b.open, b.straight)
        if (result.way === 'hit' || result.way === 'roof') { b.result = result; strike(b, result); done(result) }
      }
      if (!b.result && ball.position.z > (b.straight ? 1.16 : 2.2)) {
        const result = judge(b.swung?.shot ?? null, b.swung ? off : 0, state.swingAim, b.open, b.straight)
        b.result = result.way === 'hit' || result.way === 'roof' ? { ...result, ball: 0, call: 'Past the edge, dot ball', way: 'miss' } : result
        velocity.set(b.line * 0.6, 0.8, b.straight ? 3.4 : 14)
        if (b.result.way === 'bowled') {
          on('stumps')
          state.cut = 1.65
          state.slow = calm ? 1 : 0.3
          flying.forEach((one, i) => {
            const near = i > 2 ? 0.8 : 1 - Math.min(1, Math.abs(one.home.x - b.line) / 0.24)
            one.loose = true
            one.v.set((one.home.x - b.line * 0.5) * 7 + (Math.random() - 0.5), i > 2 ? 2.6 + Math.random() * 1.4 : 0.6 + near * 1.9, 1.2 + near * 3.6)
            one.w.set(i > 2 ? 14 * (Math.random() - 0.5) : 2 + near * 7, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 7)
          })
          burst(new Vector3(b.line, 0.5, 1.2), 26, 2.6, 2.4)
        }
        done(b.result)
      }
    } else {
      b.over += dt
      velocity.y -= G * dt
      ball.position.addScaledVector(velocity, dt)
      ball.rotation.x -= dt * 18
      if (ball.position.y < 0.05 && velocity.y < 0) {
        ball.position.y = 0.05
        velocity.y *= -0.42
        velocity.x *= 0.86
        velocity.z *= 0.86
        if (velocity.y < 0.4) velocity.y = 0
      }
      const { x, y, z } = ball.position
      const wall = Math.abs(x) > GROUND.half - 0.1 || z < GROUND.back + 0.1
      if ((wall && velocity.lengthSq() > 4) || (y > GROUND.height - 0.1 && velocity.y > 0)) {
        arena.hitNet(x, y, z, 1.1)
        on('net')
        if (wall) { velocity.multiplyScalar(-0.09); velocity.y = 0 } else velocity.set(velocity.x * 0.3, -0.5, velocity.z * 0.3)
        ball.position.clamp(least, most)
        state.slow = 1
      }
    }
  }

  function step(dt: number) {
    state.time += dt
    state.slow += (1 - state.slow) * clamp(dt * (state.slow < 0.999 ? 1.5 : 1))
    const slow = dt * state.slow
    state.aimNow += (state.aim - state.aimNow) * clamp(dt * 12)
    state.swing += slow
    state.shake *= Math.exp(-dt * 7)
    state.cut = Math.max(0, state.cut - dt)

    const b = state.live
    if (b) playBall(b, slow)
    for (const one of flying) {
      if (!one.loose) continue
      one.v.y -= G * slow
      one.part.position.addScaledVector(one.v, slow)
      one.part.rotation.x += one.w.x * slow
      one.part.rotation.y += one.w.y * slow
      one.part.rotation.z += one.w.z * slow
      if (one.part.position.y < 0.02 && one.v.y < 0) { one.part.position.y = 0.02; one.v.multiplyScalar(0.4); one.v.y *= -0.7; one.w.multiplyScalar(0.45) }
    }
    if (b?.result && b.over > (b.result.way === 'miss' ? 0.7 : 2.1) && state.cut === 0) {
      state.live = null
      ball.visible = false
    }

    // The machine works itself up before it lets go
    const eager = b && b.time < 0 ? clamp(1 + b.time / 1.1) : b && b.time < 0.2 ? 1 : 0.25
    state.spin += (eager - state.spin) * clamp(dt * 4)
    machine.wheels[0].rotation.y += dt * 60 * state.spin
    machine.wheels[1].rotation.y -= dt * 60 * state.spin
    ;(machine.lamp.material as MeshBasicMaterial).color.set(b && b.time < 0 && b.time > -0.75 ? '#38ff7a' : '#ff2a10').multiplyScalar(1.5)
    machine.head.position.z = b && b.time > 0 && b.time < 0.12 ? -0.05 : 0

    const seen = b && !b.result ? 1 : 0
    for (const mesh of [curtain, wedge, arrow]) {
      const { uniforms } = mesh.material as ShaderMaterial
      uniforms.time.value = state.time
      const want = mesh === arrow ? (seen && !b?.swung ? 1 : 0) : b ? (b.result?.gap ? 1.7 : seen * 0.75) : 0
      uniforms.power.value += (want - uniforms.power.value) * clamp(dt * 9)
    }
    arrow.rotation.y = -(state.aimNow * 0.95)
    const near = b && !b.result && b.time > 0 ? clamp(b.time / b.pace) : 0
    path(b ?? ({ line: 0, pitched: 0.7 } as Ball), 1, target.position)
    closing.position.copy(target.position)
    target.quaternion.copy(camera.quaternion)
    closing.quaternion.copy(camera.quaternion)
    ;(target.material as MeshBasicMaterial).opacity = near && !b?.swung ? 0.7 : 0
    ;(closing.material as MeshBasicMaterial).opacity = near && !b?.swung ? 0.2 + near * 0.75 : 0
    closing.scale.setScalar(0.121 + (1 - near) * 0.75)

    // Trail
    if (ball.visible) { const newest = past.pop()!.copy(ball.position); past.unshift(newest); held = Math.min(LENGTH, held + 1) } else held = 0
    for (let i = 0; i < LENGTH; i++) {
      const p = held ? past[Math.min(i, held - 1)] : ball.position
      const q = held ? past[Math.min(i + 1, held - 1)] : p
      const across = spare.copy(p).sub(q).cross(corner.copy(camera.position).sub(p)).normalize().multiplyScalar(0.042 * (1 - i / LENGTH))
      trailAt.setXYZ(i * 2, p.x + across.x, p.y + across.y, p.z + across.z)
      trailAt.setXYZ(i * 2 + 1, p.x - across.x, p.y - across.y, p.z - across.z)
    }
    trailAt.needsUpdate = true
    trail.visible = ball.visible && held > 2 && state.cut === 0
    grains.forEach((grain, i) => {
      if (grain.life <= 0) return
      grain.life -= slow
      grain.v.y -= 5 * slow
      grain.p.addScaledVector(grain.v, slow)
      if (grain.life <= 0 || grain.p.y < 0) { grain.life = 0; grain.p.y = -9 }
      grainAt.setXYZ(i, grain.p.x, grain.p.y, grain.p.z)
    })
    grainAt.needsUpdate = true
    arena.settle(dt, state.time)
    poseBat()

    // Camera: the batter's eyes, or beside the stumps when they go
    const cut = state.cut > 0
    bat.visible = hands[0].sleeve.visible = hands[1].sleeve.visible = !cut
    if (cut) {
      wantEye.set(1.75, 0.5, -0.35)
      wantLook.set(-0.1, 0.5, 1.7)
      camera.position.copy(wantEye)
      look.copy(wantLook)
    } else {
      wantEye.copy(eye)
      wantLook.set(state.aimNow * 0.7, portrait ? -1.3 : -0.25, -9)
      if (b?.result?.way === 'hit' || b?.result?.way === 'roof') wantLook.lerp(ball.position, 0.62)
      camera.position.lerp(wantEye, camera.position.distanceTo(wantEye) > 1 ? 1 : clamp(dt * 6))
      look.lerp(wantLook, look.z > 0 ? 1 : clamp(dt * 5))
    }
    const zoom = b?.result && (b.result.ball === 6 || b.result.ball === 4) ? 0.8 : 1
    fov += ((cut ? 42 : portrait ? 64 : 53) * zoom - fov) * clamp(dt * (cut ? 60 : 3))
    camera.fov = fov
    camera.updateProjectionMatrix()
    camera.lookAt(look)
    if (state.shake > 0.01 && !cut) {
      camera.rotation.x += Math.sin(state.time * 71) * state.shake * 0.006
      camera.rotation.z += Math.sin(state.time * 57) * state.shake * 0.006
    }
  }

  let frame = 0
  let last = 0
  let sharp = Math.min(small ? 1.75 : 1.5, devicePixelRatio)
  const easy = keepUp((share) => { sharp = Math.max(0.7, sharp * share); renderer.setPixelRatio(sharp) })
  // Everything is drawn once now, so that the first ball does not stutter while the card prepares it
  ball.visible = trail.visible = true
  await prepare(renderer, scene, camera)
  ball.visible = false
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop)
    step(Math.max(0, Math.min(0.04, (now - last) / 1000)))
    easy(now - last)
    last = now
    renderer.render(scene, camera)
  }

  return {
    resize() {
      const [w, h] = [canvas.clientWidth, canvas.clientHeight]
      if (!w || !h) return
      renderer.setPixelRatio(sharp)
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      portrait = w < h * 1.1
      step(0)
      renderer.render(scene, camera)
    },
    /** From -1 (left) to 1 (right). */
    aim(x: number) { state.aim = clamp(x, -1, 1) },
    bowl({ speed, open, first }: { speed: number; open: number; first: boolean }) {
      reset()
      const line = (Math.random() - 0.5) * 0.52
      state.live = { speed, open, line, straight: Math.abs(line) < 0.14, time: first ? -1.9 : -1.15, pace: 95 / speed + 0.02, pitched: 0.66 + Math.random() * 0.12, bounced: false, swung: null, result: null, over: 0 }
      openGap(open)
    },
    /** True when there was a ball to swing at. */
    swing(shot: Shot) {
      const b = state.live
      if (!b || b.swung || b.result || b.time < b.pace * 0.3) return false
      b.swung = { shot, at: b.time }
      state.swing = 0
      state.swingShot = shot
      state.swingAim = state.aim
      on('swing')
      return true
    },
    /** Nothing in the air and nothing left to watch. */
    idle: () => !state.live,
    clear() { state.live = null; ball.visible = false; reset() },
    start() { if (!frame) { last = performance.now(); frame = requestAnimationFrame(loop) } },
    stop() { cancelAnimationFrame(frame); frame = 0 },
    /** Moves the clock by hand, for checks. */
    step(dt: number) { step(dt); renderer.render(scene, camera) },
    dispose() {
      cancelAnimationFrame(frame)
      arena.dispose()
      light.dispose()
      renderer.dispose()
    },
  }
}
