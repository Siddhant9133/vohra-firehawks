import { ACESFilmicToneMapping, Color, DirectionalLight, Group, MathUtils, Mesh, MeshPhysicalMaterial, PerspectiveCamera, PointLight, Raycaster, Scene, Vector2, WebGLRenderer } from 'three'
import { loadPad } from './loadPad'
import { EMBER, PULSE, makePad } from './props'
import { studio } from './studio'

export type Stage = Awaited<ReturnType<typeof createStage>>

/** The controller in front of the screen: it turns with the pointer, and its keys go down. */
export async function createStage(canvas: HTMLCanvasElement, calm: boolean) {
  const pad = makePad(await loadPad())
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.toneMapping = ACESFilmicToneMapping
  const scene = new Scene()
  const room = studio(renderer)
  scene.environment = room.texture
  scene.environmentIntensity = 0.6
  const camera = new PerspectiveCamera(24, 1, 0.1, 50)
  camera.position.set(0, 0, 9.6)
  const key = new DirectionalLight('#eef1ff', 1.5)
  key.position.set(-2, 5, 4)
  key.intensity = 1.1
  const warm = new PointLight(EMBER, 60)
  warm.position.set(4, -1.6, 1.6)
  const cold = new PointLight(PULSE, 80)
  cold.position.set(-4, 1.5, 1)
  const holder = new Group()
  holder.add(pad)
  scene.add(holder, key, warm, cold)

  const keys = ['key', 'arrow'].flatMap((kind) => [0, 1, 2, 3].map((i) => {
    const parts = pad.children.filter((part) => part.name === `${kind}-${i}`)
    return { name: `${kind}-${i}`, parts, rest: parts.map((part) => part.position.z), down: 0 }
  }))
  const sticks = pad.children.filter((part) => part.name.startsWith('stick'))
  const light = (pad.children.find((part) => part.name === 'light') as Mesh).material as MeshPhysicalMaterial
  const calmColor = new Color(PULSE)
  const pointer = { x: 0, y: 0 }
  const now = { x: 0, y: 0 }
  let shake = 0
  let time = 0
  let frame = 0
  let last = 0

  function draw() {
    for (const { parts, rest, down } of keys) parts.forEach((part, i) => (part.position.z = rest[i] - down * 0.032))
    for (const stick of sticks) stick.rotation.set(-now.y * 0.3, now.x * 0.3, 0)
    const tremble = shake * Math.sin(time * 90) * 0.045
    holder.rotation.set(-0.62 - now.y * 0.22 + tremble, now.x * 0.34, tremble)
    holder.position.y = calm ? 0 : Math.sin(time * 0.9) * 0.05
    renderer.render(scene, camera)
  }
  function loop(at: number) {
    frame = requestAnimationFrame(loop)
    const dt = Math.max(0, Math.min(0.05, (at - last) / 1000))
    last = at
    time += dt
    now.x += (pointer.x - now.x) * Math.min(1, dt * 5)
    now.y += (pointer.y - now.y) * Math.min(1, dt * 5)
    for (const one of keys) one.down *= Math.exp(-dt * 11)
    shake *= Math.exp(-dt * 5)
    light.emissive.lerp(calmColor, Math.min(1, dt * 3))
    light.emissiveIntensity += (6 - light.emissiveIntensity) * Math.min(1, dt * 3)
    draw()
  }

  return {
    resize() {
      const [w, h] = [canvas.clientWidth, canvas.clientHeight]
      if (!w || !h) return
      renderer.setPixelRatio(Math.min(2, devicePixelRatio))
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      // The whole controller fits, whatever the shape of the space
      camera.fov = 2 * MathUtils.radToDeg(Math.atan(Math.max(1.42, 1.98 / camera.aspect) / 9.6))
      camera.updateProjectionMatrix()
      draw()
    },
    /** From -1 to 1 across the window. */
    point(x: number, y: number) { pointer.x = x; pointer.y = y },
    push(name: string) {
      const one = keys.find((key) => key.name === name)
      if (one) one.down = 1
      if (!frame) draw()
    },
    flash(color: string, rumble = 0) {
      calmColor.set(color)
      if (calm) return
      light.emissive.set(color)
      light.emissiveIntensity = 18
      shake = rumble
    },
    /** The name of the part under a point of the canvas. */
    partAt(x: number, y: number) {
      const ray = new Raycaster()
      ray.setFromCamera(new Vector2((x / canvas.clientWidth) * 2 - 1, 1 - (y / canvas.clientHeight) * 2), camera)
      return ray.intersectObject(pad, true)[0]?.object.name ?? ''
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
