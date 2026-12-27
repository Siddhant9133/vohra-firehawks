import { ACESFilmicToneMapping, CatmullRomCurve3, MathUtils, PerspectiveCamera, Vector3, WebGLRenderer } from 'three'
import { GROUND, buildArena, makeMachine, makeStumps } from './arena'
import { makeBall } from './props'
import { keepUp, studio } from './studio'

export type Tour = ReturnType<typeof createTour>

/** A walk through the ground: `go(0…1)` moves the eye from outside the net to the dugout, and the lights come on along the way. */
export function createTour(canvas: HTMLCanvasElement, { small, calm }: { small: boolean; calm: boolean }) {
  const renderer = new WebGLRenderer({ canvas, antialias: true })
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.4
  renderer.shadowMap.enabled = !small
  const arena = buildArena({ blades: small ? 7000 : 36000, shadows: !small })
  const { scene } = arena
  const light = studio(renderer)
  scene.environment = light.texture
  const machine = makeMachine()
  machine.group.position.z = GROUND.bowler
  const near = makeStumps()
  near.group.position.z = 1.0
  const far = makeStumps()
  far.group.position.z = -19.4
  const ball = makeBall()
  ball.scale.setScalar(0.06)
  ball.traverse((part) => { part.castShadow = true })
  const rest = makeBall()
  rest.scale.setScalar(0.037)
  rest.position.set(0.32, 0.045, 0.42)
  rest.rotation.set(0.5, 0.4, 0.5)
  rest.traverse((part) => { part.castShadow = true })
  scene.add(machine.group, near.group, far.group, ball, rest)

  const eyes = new CatmullRomCurve3([
    new Vector3(19, 8.5, 17), new Vector3(8.2, 3.4, 5.5), new Vector3(3.4, 1.9, -3.5), new Vector3(-1.2, 1.5, -4.5), new Vector3(1.6, 0.9, 3.0), new Vector3(0.85, 0.32, 1.75), new Vector3(-1.0, 1.7, -4.5), new Vector3(-2.2, 2.35, -9.3),
  ], false, 'centripetal')
  const looks = new CatmullRomCurve3([
    new Vector3(-1, 0.5, -9), new Vector3(4.5, 2.2, -11), new Vector3(8.5, 2.9, -13), new Vector3(7.5, 8.2, -29), new Vector3(0.6, 1.2, -12), new Vector3(0.1, 0.42, -4), new Vector3(-8, 1.0, -10), new Vector3(-10.6, 1.0, -10.6),
  ], false, 'centripetal')
  const camera = new PerspectiveCamera(46, 1, 0.05, 320)
  const look = new Vector3()
  const state = { want: 0, at: 0, time: 0, pointer: { x: 0, y: 0 }, turn: { x: 0, y: 0 }, power: 0 }
  const flight = { time: 9, from: new Vector3(), v: new Vector3(), hit: false }

  function step(dt: number) {
    state.time += dt
    state.at += (state.want - state.at) * (1 - Math.exp(-dt * 5))
    for (const axis of ['x', 'y'] as const) state.turn[axis] += (state.pointer[axis] - state.turn[axis]) * (1 - Math.exp(-dt * 3))
    const p = state.at
    // One tower after the other, each with the stutter of a lamp that warms up
    let sum = 0
    arena.towers.forEach((tower, i) => {
      const on = MathUtils.smoothstep(p, 0.035 + i * 0.045, 0.075 + i * 0.045)
      const stutter = on > 0.02 && on < 0.85 && !calm ? (Math.sin(state.time * 47 + i * 9) > -0.2 ? 1 : 0.35) : 1
      tower.set(0.03 + on * 0.97 * stutter)
      sum += on / 4
    })
    arena.bench(0.35 + 0.65 * sum)
    scene.environmentIntensity = 0.045 + 0.1 * sum
    eyes.getPoint(MathUtils.clamp(p, 0, 1), camera.position)
    looks.getPoint(MathUtils.clamp(p, 0, 1), look)
    camera.lookAt(look)
    camera.rotateY(-state.turn.x * 0.11)
    camera.rotateX(state.turn.y * 0.06)

    // Somebody is always batting: the ball flies into the side net, close to where the visitor stands
    flight.time += dt
    if (flight.time > 3.2 && !calm) {
      flight.time = 0
      flight.hit = false
      ball.position.set(0.1, 0.9, 0)
      flight.v.set(9.5 + Math.random() * 1.5, 5.2 + Math.random() * 1.6, -14 - Math.random() * 4)
    }
    flight.v.y -= 9.81 * dt
    ball.position.addScaledVector(flight.v, dt)
    ball.rotation.x += dt * 9
    if (!flight.hit && ball.position.x > GROUND.half - 0.1) {
      flight.hit = true
      arena.hitNet(ball.position.x, ball.position.y, ball.position.z, 1.2)
      flight.v.set(-0.9, 0, -0.2)
    }
    if (ball.position.y < 0.06) { ball.position.y = 0.06; flight.v.y = Math.abs(flight.v.y) * 0.4; flight.v.x *= 0.9; flight.v.z *= 0.9 }
    machine.wheels[0].rotation.y += dt * 20
    machine.wheels[1].rotation.y -= dt * 20
    arena.settle(dt, state.time)
    renderer.render(scene, camera)
  }

  let frame = 0
  let last = 0
  let sharp = Math.min(small ? 1.6 : 1.4, devicePixelRatio)
  const easy = keepUp((share) => { sharp = Math.max(0.7, sharp * share); renderer.setPixelRatio(sharp) })
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop)
    step(Math.max(0, Math.min(0.05, (now - last) / 1000)))
    easy(now - last)
    last = now
  }
  return {
    resize() {
      const [w, h] = [canvas.clientWidth, canvas.clientHeight]
      if (!w || !h) return
      renderer.setPixelRatio(sharp)
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.fov = w < h ? 66 : 46
      camera.updateProjectionMatrix()
      step(0)
    },
    go(to: number, jump = false) { state.want = to; if (jump) { state.at = to; step(0) } },
    point(x: number, y: number) { state.pointer = { x, y } },
    start() { if (!frame) { last = performance.now(); frame = requestAnimationFrame(loop) } },
    stop() { cancelAnimationFrame(frame); frame = 0 },
    dispose() {
      cancelAnimationFrame(frame)
      arena.dispose()
      light.dispose()
      renderer.dispose()
    },
  }
}
