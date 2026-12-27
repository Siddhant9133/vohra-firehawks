import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { CanvasTexture, HalfFloatType, LinearFilter, ShaderMaterial, SRGBColorSpace, Texture, TextureLoader, Vector2, Vector4, VideoTexture, WebGLRenderer, WebGLRenderTarget } from 'three'
import { breathe, prepare } from '../lib/breathe'
import type { Game, Hooks, Input } from './games/game'
import { keepUp, studio } from './studio'

export type Room = Awaited<ReturnType<typeof createRoom>>
export type Title = 'football' | 'city'
/** Where the screen sits in the pictures: left, bottom, right, top, from 0 to 1. */
const SCREEN = new Vector4(0.3044, 0.3526, 0.6971, 0.7455)
const SHAPE = 16 / 9
const [SIGN_W, SIGN_H] = [1024, 576]

/**
 * The lounge. Three pictures of the same room were lit one light at a time: the lamps, the left half of the
 * screen, the right half. Added together with the colours of what is on, the room is lit by the game itself.
 */
export async function createRoom(canvas: HTMLCanvasElement, pictures: { lamps: string; left: string; right: string }, hooks: Hooks) {
  const { small } = hooks
  const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' })
  renderer.shadowMap.enabled = true
  const loader = new TextureLoader()
  const [lamps, left, right] = await Promise.all([pictures.lamps, pictures.left, pictures.right].map(async (url) => {
    const texture = await loader.loadAsync(url)
    texture.colorSpace = SRGBColorSpace
    texture.generateMipmaps = false
    texture.minFilter = LinearFilter
    return texture
  }))
  const screen = new WebGLRenderTarget(small ? 768 : 1152, small ? 432 : 648, { type: HalfFloatType, samples: small ? 2 : 4 })
  const signs = document.createElement('canvas')
  signs.width = SIGN_W
  signs.height = SIGN_H
  const pen = signs.getContext('2d')!
  const sign = new CanvasTexture(signs)
  sign.colorSpace = SRGBColorSpace
  sign.generateMipmaps = false
  sign.minFilter = LinearFilter

  const uniforms = {
    lamps: { value: lamps }, left: { value: left }, right: { value: right }, game: { value: screen.texture }, film: { value: null as Texture | null }, sign: { value: sign as Texture },
    filming: { value: 0 }, on: { value: 0 }, screen: { value: SCREEN }, view: { value: new Vector4(0, 0, 1, 1) }, look: { value: new Vector2() }, mood: { value: 1 }, time: { value: 0 },
  }
  const quad = new FullScreenQuad(new ShaderMaterial({
    uniforms, depthTest: false,
    vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `
      varying vec2 u; uniform sampler2D lamps, left, right, game, film, sign; uniform float filming, on, mood, time; uniform vec4 screen, view; uniform vec2 look;
      vec3 tone(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
      vec3 play(vec2 p){ return mix(tone(texture2D(game, p).rgb), texture2D(film, p).rgb, filming) * on; }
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
        // A tall window shows more than the pictures hold: there the room goes dark
        c *= smoothstep(0., .13, p.y) * smoothstep(1., .9, p.y);
        vec2 s = (p - screen.xy) / (screen.zw - screen.xy);
        vec2 out_ = max(abs(s - .5) - .5, 0.) * vec2(1.78, 1.);
        vec2 soft = fwidth(s);
        float inside = smoothstep(0., soft.x * 1.5, min(s.x, 1. - s.x)) * smoothstep(0., soft.y * 1.5, min(s.y, 1. - s.y));
        c += mix(l, r, clamp(s.x, 0., 1.)) * exp(-length(out_) * 7.) * .16 * (1. - inside);
        vec2 v = u - .5;
        c *= 1. - dot(v, v) * .55;
        c = c * (1. + c * .12) / (1. + c * .42) * 1.32;
        if (inside > 0.) {
          vec2 at = clamp(s, 0., 1.);
          vec3 shown = play(at);
          vec4 words = texture2D(sign, at);
          shown = mix(shown, words.rgb, words.a * on);
          c = mix(c, shown, inside);
        }
        c += (fract(sin(dot(gl_FragCoord.xy + time, vec2(12.98, 78.2))) * 43758.5) - .5) * .012;
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  }))

  const sky = studio(renderer, [['#ff8a50', 7, 0, 1.6, -8, 12, 2.4], ['#ff4f8c', 3, -8, 2.5, 0, 2, 7], ['#7f8cff', 3, 8, 3, 2, 2, 7], ['#ffffff', 5, 0, 8, 3, 6, 1]])
  const games = new Map<Title, Game>()
  const making = new Map<Title, Promise<Game>>()
  /** A game is only made when it is about to be seen. */
  const ready = (title: Title) => {
    let one = making.get(title)
    if (!one) {
      one = (async () => {
        const made = title === 'football' ? await (await import('./games/football')).createFootball(hooks) : await (await import('./games/drive')).createDrive(sky.texture, hooks)
        await breathe()
        if (gone) { made.dispose(); throw new Error('The room was closed') }
        renderer.setRenderTarget(screen)
        const compiled = prepare(renderer, made.scene, made.camera)
        renderer.setRenderTarget(null)
        await compiled
        games.set(title, made)
        return made
      })()
      making.set(title, one)
    }
    return one
  }

  const pointer = new Vector2()
  const input: Input = { x: 0, y: 0, fire: false }
  let gone = false
  let frame = 0
  let last = 0
  let shown: Title | null = null
  let video: HTMLVideoElement | null = null
  let film: VideoTexture | null = null
  let words = ''
  let portrait = false
  let sharp = Math.min(small ? 1.5 : 1.35, devicePixelRatio)
  const easy = keepUp((share) => { sharp = Math.max(0.7, sharp * share); size() })

  function size() {
    const [w, h] = [canvas.clientWidth, canvas.clientHeight]
    if (!w || !h) return
    renderer.setPixelRatio(sharp)
    renderer.setSize(w, h, false)
    const shape = w / h
    portrait = shape < 0.95
    if (portrait) {
      // The whole screen across a phone, high up, with the controller under it
      const wide = 0.425
      const tall = (wide * SHAPE) / shape
      const top = canvas.parentElement ? parseFloat(getComputedStyle(canvas.parentElement).getPropertyValue('--screen-top')) || 0.2 : 0.2
      uniforms.view.value.set(0.5 - wide / 2, SCREEN.w - (1 - top) * tall, wide, tall)
      return
    }
    // Fill the space, with the screen in the middle of whatever fits
    const [vw, vh] = shape > SHAPE ? [1, SHAPE / shape] : [shape / SHAPE, 1]
    const zoom = 0.965
    uniforms.view.value.set(0.5 - (vw * zoom) / 2, (1 - vh) * 0.62 + (vh * (1 - zoom)) / 2, vw * zoom, vh * zoom)
  }
  function draw(dt: number) {
    const game = shown && games.get(shown)
    if (game) {
      game.step(dt, input)
      const next = shown + game.sign()
      if (next !== words) {
        words = next
        pen.clearRect(0, 0, SIGN_W, SIGN_H)
        // A phone's screen is small, so the words on it are larger
        const large = small ? 1.45 : 1
        pen.setTransform(large, 0, 0, large, 0, 0)
        game.overlay(pen, SIGN_W / large, SIGN_H / large)
        pen.setTransform(1, 0, 0, 1, 0, 0)
        sign.needsUpdate = true
      }
      renderer.setRenderTarget(screen)
      renderer.render(game.scene, game.camera)
      renderer.setRenderTarget(null)
    } else if (words) { words = ''; pen.clearRect(0, 0, SIGN_W, SIGN_H); sign.needsUpdate = true }
    const lit = game || (video && video.readyState >= 2) ? 1 : 0
    uniforms.on.value += (lit - uniforms.on.value) * (1 - Math.exp(-dt * 5))
    uniforms.filming.value = game ? 0 : 1
    quad.render(renderer)
  }
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop)
    const dt = Math.max(0, Math.min(0.045, (now - last) / 1000))
    easy(now - last)
    last = now
    uniforms.time.value = now % 997
    uniforms.look.value.lerp(pointer, 1 - Math.exp(-dt * 4))
    draw(dt)
  }

  return {
    resize() { size(); draw(0) },
    /** Puts a game on the screen, or a film. */
    async show(next: Title | HTMLVideoElement) {
      uniforms.on.value *= 0.25
      if (typeof next !== 'string') {
        shown = null
        video = next
        if (!film) { film = new VideoTexture(next); film.colorSpace = SRGBColorSpace; uniforms.film.value = film }
        return
      }
      video = null
      shown = next
      await ready(next)
    },
    begin() { if (shown) games.get(shown)?.begin() },
    leave() { for (const game of games.values()) game.leave(); Object.assign(input, { x: 0, y: 0, fire: false }) },
    input,
    engine: () => (shown ? games.get(shown)?.engine() ?? 0 : 0),
    point(x: number, y: number) { pointer.set(x, y) },
    /** From 0 (lights off) to 1. */
    mood(power: number) { uniforms.mood.value = power },
    start() { if (!frame) { last = performance.now(); frame = requestAnimationFrame(loop) } },
    stop() { cancelAnimationFrame(frame); frame = 0 },
    dispose() {
      gone = true
      cancelAnimationFrame(frame)
      for (const game of games.values()) game.dispose()
      for (const texture of [lamps, left, right, sign, film]) texture?.dispose()
      screen.dispose()
      sky.dispose()
      quad.material.dispose()
      quad.dispose()
      renderer.dispose()
    },
  }
}
