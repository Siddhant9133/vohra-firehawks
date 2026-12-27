import { BackSide, BoxGeometry, Color, Mesh, MeshBasicMaterial, PMREMGenerator, PlaneGeometry, Scene, type WebGLRenderer } from 'three'

type Softbox = [color: string, power: number, x: number, y: number, z: number, width: number, height: number]

/** What a product photographer puts round the thing: a dark room with a few big soft lights in it. */
export function studio(renderer: WebGLRenderer, lights: Softbox[] = [
  ['#ffffff', 9, 0, 6, 2.5, 7, 2.2],
  ['#cdd8ff', 6, -7, 1.5, 2, 1.4, 6],
  ['#ffd9c2', 5, 7, 0.5, 1, 1.1, 6],
  ['#ffffff', 2.2, 0, -5, 5, 8, 1],
  ['#8fa8ff', 3, 0, 2, -7, 9, 1.2],
]) {
  const scene = new Scene()
  const walls = new Mesh(new BoxGeometry(24, 24, 24), new MeshBasicMaterial({ color: '#0b0c10', side: BackSide }))
  scene.add(walls)
  for (const [color, power, x, y, z, width, height] of lights) {
    const light = new Mesh(new PlaneGeometry(width, height), new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power), side: 2 }))
    light.position.set(x, y, z)
    light.lookAt(0, 0, 0)
    scene.add(light)
  }
  const generator = new PMREMGenerator(renderer)
  const target = generator.fromScene(scene, 0.015)
  generator.dispose()
  scene.traverse((part) => { if (part instanceof Mesh) { part.geometry.dispose(); part.material.dispose() } })
  return target
}

/** Watches the time between frames, and asks for a coarser picture when a machine cannot keep up. */
export function keepUp(ease: (share: number) => void) {
  let slow = 0
  let seen = 0
  return (ms: number) => {
    // The first frames, and those after a pause, say nothing
    if (++seen < 30 || ms > 400) return
    slow = Math.max(0, slow + (ms > 26 ? 1 : -0.5))
    if (slow > 28) { slow = 0; seen = 0; ease(0.78) }
  }
}
