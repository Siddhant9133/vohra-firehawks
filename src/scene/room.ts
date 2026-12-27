import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { LinearFilter, ShaderMaterial, SRGBColorSpace, Texture, TextureLoader, Vector2, Vector4, VideoTexture, WebGLRenderer } from 'three'

export type Room = Awaited<ReturnType<typeof createRoom>>
/** Where the screen sits in the pictures: left, bottom, right, top, from 0 to 1. */
const SCREEN = new Vector4(0.3044, 0.3526, 0.6971, 0.7455)
const SHAPE = 16 / 9

/**
 * The lounge. Three pictures of the same room were lit one light at a time: the lamps, the left half of the
 * screen, the right half. Added together with the colours of the video, the room is lit by whatever is on.
 */
export async function createRoom(canvas: HTMLCanvasElement, pictures: { lamps: string; left: string; right: string }) {
  const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false })
  const loader = new TextureLoader()
  const [lamps, left, right] = await Promise.all([pictures.lamps, pictures.left, pictures.right].map(async (url) => {
    const texture = await loader.loadAsync(url)
    texture.colorSpace = SRGBColorSpace
    texture.generateMipmaps = false
    texture.minFilter = LinearFilter
    return texture
  }))
  const uniforms = {
    lamps: { value: lamps }, left: { value: left }, right: { value: right },
    now: { value: null as Texture | null }, before: { value: null as Texture | null },
    fade: { value: 1 }, on: { value: 0 }, screen: { value: SCREEN }, view: { value: new Vector4(0, 0, 1, 1) }, look: { value: new Vector2() }, mood: { value: 1 }, time: { value: 0 },
  }
  const quad = new FullScreenQuad(new ShaderMaterial({
    uniforms, depthTest: false,
    vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `
      varying vec2 u; uniform sampler2D lamps, left, right, now, before; uniform float fade, on, mood, time; uniform vec4 screen, view; uniform vec2 look;
      vec3 play(vec2 p){ return mix(texture2D(before, p).rgb, texture2D(now, p).rgb, fade) * on; }
      vec3 around(vec2 c){
        vec3 sum = vec3(0.);
        for (int y = 0; y < 3; y++) for (int x = 0; x < 3; x++) sum += play(c + vec2(float(x) - 1., float(y) - 1.) * vec2(.15, .3));
        return sum / 9.;
      }
      void main(){
        vec2 p = view.xy + u * view.zw;
        // Things near the bottom are near the eye, so they move more
        p += look * mix(.016, .004, smoothstep(.1, .5, p.y));
        vec3 l = around(vec2(.25, .5));
        vec3 r = around(vec2(.75, .5));
        vec3 c = texture2D(lamps, p).rgb * mood + (texture2D(left, p).rgb * l + texture2D(right, p).rgb * r) * 2.6;
        vec2 s = (p - screen.xy) / (screen.zw - screen.xy);
        vec2 out_ = max(abs(s - .5) - .5, 0.) * vec2(1.78, 1.);
        vec2 soft = fwidth(s);
        float inside = smoothstep(0., soft.x * 1.5, min(s.x, 1. - s.x)) * smoothstep(0., soft.y * 1.5, min(s.y, 1. - s.y));
        vec3 shown = play(clamp(s, 0., 1.));
        c = mix(c + mix(l, r, clamp(s.x, 0., 1.)) * exp(-length(out_) * 7.) * .16, c * .3, inside);
        vec2 v = u - .5;
        c *= 1. - dot(v, v) * .55;
        c = c * (1. + c * .12) / (1. + c * .42) * 1.32;
        c = mix(c, shown * .94 + c * .12, inside * (1. - dot(v, v) * .3));
        c += (fract(sin(dot(gl_FragCoord.xy + time, vec2(12.98, 78.2))) * 43758.5) - .5) * .012;
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  }))

  const pointer = new Vector2()
  let frame = 0
  let last = 0
  let video: HTMLVideoElement | null = null
  const textures = new Map<HTMLVideoElement, VideoTexture>()
  const draw = () => quad.render(renderer)
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop)
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000))
    last = now
    uniforms.time.value = now % 997
    uniforms.look.value.lerp(pointer, 1 - Math.exp(-dt * 4))
    if (video && video.readyState >= 2) {
      uniforms.fade.value = Math.min(1, uniforms.fade.value + dt * 2.2)
      uniforms.on.value += (1 - uniforms.on.value) * (1 - Math.exp(-dt * 5))
    }
    draw()
  }

  return {
    resize() {
      const [w, h] = [canvas.clientWidth, canvas.clientHeight]
      if (!w || !h) return
      renderer.setPixelRatio(Math.min(1.5, devicePixelRatio))
      renderer.setSize(w, h, false)
      // Fill the space, with the screen in the middle of whatever fits
      const shape = w / h
      const [vw, vh] = shape > SHAPE ? [1, SHAPE / shape] : [shape / SHAPE, 1]
      const zoom = 0.965
      uniforms.view.value.set(0.5 - (vw * zoom) / 2, (1 - vh) * 0.62 + (vh * (1 - zoom)) / 2, vw * zoom, vh * zoom)
      draw()
    },
    /** Puts a video on the screen; the last one fades out. */
    show(next: HTMLVideoElement) {
      if (next === video) return
      let texture = textures.get(next)
      if (!texture) {
        texture = new VideoTexture(next)
        texture.colorSpace = SRGBColorSpace
        textures.set(next, texture)
      }
      uniforms.before.value = uniforms.now.value ?? texture
      uniforms.now.value = texture
      uniforms.fade.value = 0
      video = next
    },
    point(x: number, y: number) { pointer.set(x, y) },
    /** From 0 (lights off) to 1. */
    mood(power: number) { uniforms.mood.value = power },
    start() { if (!frame) { last = performance.now(); frame = requestAnimationFrame(loop) } },
    stop() { cancelAnimationFrame(frame); frame = 0 },
    dispose() {
      cancelAnimationFrame(frame)
      for (const texture of [lamps, left, right, ...textures.values()]) texture.dispose()
      quad.material.dispose()
      quad.dispose()
      renderer.dispose()
    },
  }
}
