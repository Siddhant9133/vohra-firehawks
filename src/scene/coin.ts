import { ACESFilmicToneMapping, CanvasTexture, CylinderGeometry, DirectionalLight, Group, Mesh, MeshPhysicalMaterial, PerspectiveCamera, Scene, WebGLRenderer } from 'three'
import { studio } from './studio'

export type Coin = ReturnType<typeof createCoin>
const WINGS = ['M1 5c15 0 25 6 31 17l-1 9C22 23 13 20 6 21 3 16 1 11 1 5Z', 'M8 26c9-1 17 3 23 10l-2 7c-6-5-11-6-17-5-2-4-4-8-4-12Z', 'M15 43c5-1 9 0 13 4l-6 8c-3-3-6-7-7-12Z', 'M35 14c9-6 20-4 26 5l3 9c-3-1-5-2-7-2-3 0-5 2-7 5-3 13-13 24-31 29 9-8 13-15 14-24 0-8-3-15 2-22Z']

/** The height map of one side: the firehawk for heads, the stumps for tails. */
function side(heads: boolean) {
  const S = 1024
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = S
  const c = canvas.getContext('2d')!
  c.fillStyle = '#4a4a4a'
  c.fillRect(0, 0, S, S)
  c.translate(S / 2, S / 2)
  c.strokeStyle = '#d8d8d8'
  c.lineWidth = 34
  c.beginPath(); c.arc(0, 0, 486, 0, 7); c.stroke()
  c.fillStyle = '#c4c4c4'
  for (let i = 0; i < 72; i++) { c.beginPath(); c.arc(Math.cos((i / 72) * 6.2832) * 446, Math.sin((i / 72) * 6.2832) * 446, 9, 0, 7); c.fill() }
  c.font = "700 64px 'Archivo Variable', Arial, sans-serif"
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillStyle = '#e6e6e6'
  const round = (words: string, middle: number, inside: boolean) => {
    const step = 0.155
    ;[...words].forEach((letter, i) => {
      const angle = middle + (i - (words.length - 1) / 2) * step * (inside ? -1 : 1)
      c.save()
      c.rotate(angle)
      c.translate(0, -372)
      if (inside) c.rotate(Math.PI)
      c.fillText(letter, 0, 0)
      c.restore()
    })
  }
  round(heads ? 'VOHRA FIREHAWKS' : 'TAILS', 0, false)
  round(heads ? 'HEADS' : 'BOX CRICKET', Math.PI, true)
  if (heads) {
    c.save()
    c.scale(7.4, 7.4)
    c.translate(-32, -32)
    c.shadowColor = '#c0c0c0'
    c.shadowBlur = 16
    for (const wing of WINGS) c.fill(new Path2D(wing))
    c.restore()
  } else {
    c.shadowColor = '#e0e0e0'
    c.shadowBlur = 16
    for (const x of [-92, 0, 92]) { c.beginPath(); c.roundRect(x - 17, -190, 34, 400, 14); c.fill() }
    for (const x of [-48, 48]) { c.beginPath(); c.roundRect(x - 44, -222, 88, 20, 10); c.fill() }
  }
  // Struck metal has no sharp corners
  const soft = document.createElement('canvas')
  soft.width = soft.height = S
  const s = soft.getContext('2d')!
  s.filter = 'blur(5px)'
  s.drawImage(canvas, 0, 0)
  const texture = new CanvasTexture(soft)
  texture.anisotropy = 8
  return texture
}

/** The coin for the toss. `flip` throws it and calls back with what is up when it lies still. */
export function createCoin(canvas: HTMLCanvasElement, calm: boolean) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.toneMapping = ACESFilmicToneMapping
  const scene = new Scene()
  const light = studio(renderer, [
    ['#fff4e2', 5, -1.5, 4, 6, 6, 1.6], ['#ffd6a0', 2.2, -6, 0, 4, 3, 7], ['#8fa8ff', 2.4, 7, 1, 1, 2, 7], ['#ff6a35', 3, 3, -6, 3, 7, 2], ['#ffe9c8', 0.28, 0, 0, 9, 8, 8],
  ])
  scene.environment = light.texture
  scene.environmentIntensity = 1.25
  const camera = new PerspectiveCamera(28, 1, 0.1, 50)
  camera.position.set(0, 0.12, 9.2)
  const key = new DirectionalLight('#fff2dc', 2.2)
  key.position.set(-3, 4, 3)
  scene.add(key)
  const gold = { color: '#d79a4c', metalness: 1, roughness: 0.3, bumpScale: 7 }
  const faces = [side(true), side(false)].map((bumpMap) => new MeshPhysicalMaterial({ ...gold, bumpMap }))
  const rim = document.createElement('canvas')
  rim.width = 1024
  rim.height = 8
  const r = rim.getContext('2d')!
  for (let i = 0; i < 256; i++) { r.fillStyle = i % 2 ? '#fff' : '#333'; r.fillRect(i * 4, 0, 4, 8) }
  const coin = new Mesh(new CylinderGeometry(1, 1, 0.12, 128), [new MeshPhysicalMaterial({ ...gold, bumpMap: new CanvasTexture(rim), bumpScale: 3 }), ...faces])
  // Heads looks at the visitor
  coin.geometry.rotateY(Math.PI / 2)
  coin.geometry.rotateX(Math.PI / 2)
  const holder = new Group()
  holder.add(coin)
  scene.add(holder)

  const pointer = { x: 0, y: 0 }
  const now = { x: 0, y: 0 }
  let throwing: { time: number; from: number; to: number; heads: boolean; done: (heads: boolean) => void } | null = null
  let turn = 0
  let time = 0
  let frame = 0
  let last = 0
  function step(dt: number) {
    time += dt
    now.x += (pointer.x - now.x) * (1 - Math.exp(-dt * 5))
    now.y += (pointer.y - now.y) * (1 - Math.exp(-dt * 5))
    let height = calm ? 0 : Math.sin(time * 1.1) * 0.04
    let wobble = 0
    if (throwing) {
      throwing.time += dt
      const f = Math.min(1, throwing.time / 1.55)
      turn = throwing.from + (throwing.to - throwing.from) * (1 - (1 - f) ** 1.6)
      height = Math.sin(Math.min(1, f * 1.02) * Math.PI) * 0.95
      if (f === 1) { const { done, heads } = throwing; turn %= Math.PI * 2; throwing = null; settle = 0; done(heads) }
    }
    settle += dt
    wobble = calm ? 0 : Math.exp(-settle * 4) * Math.sin(settle * 26) * 0.16
    holder.position.y = height
    holder.rotation.set(-now.y * 0.35 + wobble, now.x * 0.5 + wobble * 0.7, 0)
    coin.rotation.x = turn
    renderer.render(scene, camera)
  }
  let settle = 9
  const loop = (at: number) => { frame = requestAnimationFrame(loop); step(Math.max(0, Math.min(0.05, (at - last) / 1000))); last = at }
  return {
    resize() {
      const [w, h] = [canvas.clientWidth, canvas.clientHeight]
      if (!w || !h) return
      renderer.setPixelRatio(Math.min(2, devicePixelRatio))
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      step(0)
    },
    point(x: number, y: number) { pointer.x = x; pointer.y = y },
    flip(done: (heads: boolean) => void) {
      if (throwing) return
      const heads = crypto.getRandomValues(new Uint8Array(1))[0] < 128
      const from = turn
      const want = heads ? 0 : Math.PI
      const base = Math.ceil(from / (Math.PI * 2)) * Math.PI * 2
      throwing = { time: calm ? 9 : 0, from, to: base + Math.PI * 2 * 5 + want, heads, done }
      if (!frame) step(0)
    },
    start() { if (!frame) { last = performance.now(); frame = requestAnimationFrame(loop) } },
    stop() { cancelAnimationFrame(frame); frame = 0 },
    dispose() {
      cancelAnimationFrame(frame)
      coin.geometry.dispose()
      for (const one of coin.material) { one.bumpMap?.dispose(); one.dispose() }
      light.dispose()
      renderer.dispose()
    },
  }
}
