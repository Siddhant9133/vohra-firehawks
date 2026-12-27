import { Mesh, Texture, type Camera, type Scene, type WebGLRenderer } from 'three'

/** Lets the page draw and answer the visitor before the next piece of heavy work. */
export const breathe = () => new Promise<void>((go) => {
  const { port1, port2 } = new MessageChannel()
  port1.onmessage = () => { port1.close(); go() }
  port2.postMessage(0)
})

/** Hands a scene to the graphics card piece by piece, so that its first picture does not freeze the page. */
export async function prepare(renderer: WebGLRenderer, scene: Scene, camera: Camera) {
  await renderer.compileAsync(scene, camera)
  const seen = new Set<Texture>()
  scene.traverse((part) => {
    for (const material of [(part as Mesh).material].flat()) for (const value of Object.values(material ?? {})) if (value instanceof Texture && value.image && !value.isRenderTargetTexture) seen.add(value)
  })
  for (const texture of seen) { renderer.initTexture(texture); await breathe() }
}
