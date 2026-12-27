import { ACESFilmicToneMapping, Color, DirectionalLight, Group, MathUtils, Mesh, MeshPhysicalMaterial, PCFShadowMap, PerspectiveCamera, PointLight, Scene, Vector3, WebGLRenderer } from 'three'
import { breathe, prepare } from '../lib/breathe'
import { loadPad } from './loadPad'
import { EMBER, PULSE, makePad } from './props'
import { studio } from './studio'

export type Stage = Awaited<ReturnType<typeof createStage>>
export type Part = { kind: 'stick' | 'key' | 'arrow' | 'touch'; which: number } | null

/** The controller in front of the screen. It shows whatever the player does, with a finger, a mouse, the keyboard or a real one. */
export async function createStage(canvas: HTMLCanvasElement, calm: boolean) {
  const parts = await loadPad()
  const pad = makePad(parts)
  await breathe()
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.02
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  const scene = new Scene()
  const room = studio(renderer, [['#ffffff', 7, -1.5, 6, 3, 5, 1.8], ['#b9c8ff', 6, -7, 1.5, 1.5, 1.1, 6], ['#ffc2a0', 5.5, 7, 1, 1, 0.9, 6], ['#ffffff', 1.4, 0, -5, 6, 7, 0.8], ['#8fa8ff', 3.4, 0, 2.5, -7, 10, 1]])
  scene.environment = room.texture
  scene.environmentIntensity = 0.42
  const camera = new PerspectiveCamera(24, 1, 0.1, 50)
  camera.position.set(0, 0, 9.6)
  const key = new DirectionalLight('#f6f6ff', 1.7)
  key.position.set(-3.2, 5.2, 3.6)
  key.castShadow = true
  key.shadow.mapSize.setScalar(1024)
  Object.assign(key.shadow.camera, { left: -2.1, right: 2.1, top: 1.7, bottom: -1.7, near: 2, far: 12 })
  key.shadow.bias = -0.0006
  key.shadow.normalBias = 0.012
  key.shadow.radius = 5
  const warm = new PointLight(EMBER, 15)
  warm.position.set(4, -1.2, 1.4)
  const cold = new PointLight(PULSE, 24)
  cold.position.set(-4, 1.7, 0.8)
  const holder = new Group()
  holder.add(pad)
  scene.add(holder, key, warm, cold)

  const keys = ['key', 'arrow'].flatMap((kind) => [0, 1, 2, 3].map((i) => {
    const parts = pad.children.filter((part) => part.name === `${kind}-${i}`)
    const { x, y, z } = parts[0].position
    return { name: `${kind}-${i}`, parts, spot: new Vector3(x, y, z), rest: parts.map((part) => part.position.z), down: 0, held: false }
  }))
  const sticks = [-1, 1].map((side) => ({ parts: pad.children.filter((part) => part.name === (side < 0 ? 'stick-left' : 'stick-right')), x: 0, y: 0, wantX: 0, wantY: 0 }))
  const light = (pad.children.find((part) => part.name === 'light') as Mesh).material as MeshPhysicalMaterial
  const glow = new Color(PULSE)
  const pointer = { x: 0, y: 0 }
  const now = { x: 0, y: 0 }
  let playing = 0
  let wantPlaying = 0
  let shake = 0
  let time = 0
  let frame = 0
  let last = 0

  function draw() {
    for (const { parts, rest, down } of keys) parts.forEach((part, i) => (part.position.z = rest[i] - down * 0.034))
    for (const { parts, x, y } of sticks) for (const part of parts) part.rotation.set(-y * 0.36, x * 0.36, 0)
    const tremble = shake * Math.sin(time * 90) * 0.045
    // In the hands it tips with the stick; lying there it turns to the pointer
    const [x, y] = [MathUtils.lerp(now.x, sticks[0].x * 0.35, playing), MathUtils.lerp(now.y, sticks[0].y * 0.2, playing)]
    holder.rotation.set(-0.56 - y * 0.2 + tremble, x * 0.34, tremble - sticks[0].x * 0.05 * playing)
    holder.position.y = calm ? 0 : Math.sin(time * 0.9) * 0.045 * (1 - playing)
    renderer.render(scene, camera)
  }
  function loop(at: number) {
    frame = requestAnimationFrame(loop)
    const dt = Math.max(0, Math.min(0.05, (at - last) / 1000))
    last = at
    time += dt
    const soft = 1 - Math.exp(-dt * 5)
    now.x += (pointer.x - now.x) * soft
    now.y += (pointer.y - now.y) * soft
    playing += (wantPlaying - playing) * soft
    for (const one of keys) one.down += ((one.held ? 1 : 0) - one.down) * (1 - Math.exp(-dt * (one.held ? 45 : 16)))
    for (const stick of sticks) { stick.x += (stick.wantX - stick.x) * (1 - Math.exp(-dt * 26)); stick.y += (stick.wantY - stick.y) * (1 - Math.exp(-dt * 26)) }
    shake *= Math.exp(-dt * 5)
    light.emissive.lerp(glow, Math.min(1, dt * 3))
    light.emissiveIntensity += (6 - light.emissiveIntensity) * Math.min(1, dt * 3)
    draw()
  }
  const spot = new Vector3()
  /** Where a part of the controller is on the canvas, in pixels. */
  const onCanvas = (at: Vector3) => {
    spot.copy(at)
    pad.localToWorld(spot).project(camera)
    return [((spot.x + 1) / 2) * canvas.clientWidth, ((1 - spot.y) / 2) * canvas.clientHeight]
  }
  await prepare(renderer, scene, camera)

  return {
    resize() {
      const [w, h] = [canvas.clientWidth, canvas.clientHeight]
      if (!w || !h) return
      renderer.setPixelRatio(Math.min(1.75, devicePixelRatio))
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      // The whole controller fits, whatever the shape of the space
      camera.fov = 2 * MathUtils.radToDeg(Math.atan(Math.max(1.34, 1.84 / camera.aspect) / 9.6))
      camera.updateProjectionMatrix()
      draw()
    },
    /** From -1 to 1 across the window. */
    point(x: number, y: number) { pointer.x = x; pointer.y = y },
    play(on: boolean) { wantPlaying = on ? 1 : 0; if (!on) { for (const one of keys) one.held = false; for (const stick of sticks) stick.wantX = stick.wantY = 0 } },
    hold(name: string, down: boolean) { const one = keys.find((key) => key.name === name); if (one) one.held = down; if (!frame) draw() },
    /** A quick press and release. */
    push(name: string) { const one = keys.find((key) => key.name === name); if (one) one.down = 1.2 },
    lean(x: number, y: number) { sticks[0].wantX = x; sticks[0].wantY = y },
    flash(color: string, rumble = 0) {
      glow.set(color)
      if (calm) return
      light.emissive.set(color)
      light.emissiveIntensity = 12
      shake = rumble
    },
    /** The part nearest to a point of the canvas, with room for a thumb around the small ones. */
    partAt(x: number, y: number): Part {
      const thumb = canvas.clientWidth * 0.075
      let best: Part = null
      let least = Infinity
      const near = (at: Vector3, reach: number, part: Part) => {
        const [px, py] = onCanvas(at)
        const far = Math.hypot(px - x, py - y) / reach
        if (far < 1 && far < least) { least = far; best = part }
      }
      for (const { name, spot } of keys) { const [kind, which] = name.split('-'); near(spot, thumb, { kind: kind as 'key', which: Number(which) }) }
      sticks.forEach(({ parts }, which) => near(parts[0].position, thumb * 1.6, { kind: 'stick', which }))
      near(new Vector3(0, 0.42, 0.2), thumb * 1.5, { kind: 'touch', which: 0 })
      return best
    },
    start() { if (!frame && !calm) { last = performance.now(); frame = requestAnimationFrame(loop) } },
    stop() { cancelAnimationFrame(frame); frame = 0 },
    dispose() {
      cancelAnimationFrame(frame)
      frame = 0
      pad.traverse((part) => { if (part instanceof Mesh) { part.geometry.dispose(); part.material.dispose() } })
      room.dispose()
      renderer.dispose()
    },
  }
}
