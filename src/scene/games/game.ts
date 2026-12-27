import type { PerspectiveCamera, Scene } from 'three'

/** What the controller says: the stick from -1 to 1 (up is positive), and whether the action key is down. */
export type Input = { x: number; y: number; fire: boolean }
export type Noise = 'kick' | 'save' | 'goal' | 'tackle' | 'post' | 'whistle' | 'crash' | 'pass' | 'nitro'
export type Outcome = { score: number; words: string }
export type Game = {
  scene: Scene
  camera: PerspectiveCamera
  /** Starts a round for a visitor. Before that, and after it, the game plays by itself. */
  begin(): void
  leave(): void
  step(dt: number, input: Input): void
  /** Changes when the overlay has to be drawn again. */
  sign(): string
  overlay(c: CanvasRenderingContext2D, w: number, h: number): void
  /** For the engine sound: 0 when there is none. */
  engine(): number
  dispose(): void
}
export type Hooks = { on: (noise: Noise) => void; over: (outcome: Outcome) => void; small: boolean }

export const font = (size: number, weight = 700) => `${weight} ${size}px 'Archivo Variable', Arial, sans-serif`
export function plate(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color = 'rgb(6 8 16 / .74)', r = 8) {
  c.fillStyle = color
  c.beginPath()
  c.roundRect(x, y, w, h, r)
  c.fill()
}
/** A big word in the middle with a line under it. */
export function shout(c: CanvasRenderingContext2D, w: number, h: number, big: string, line = '', color = '#fff') {
  c.textAlign = 'center'
  c.font = font(112, 800)
  c.shadowColor = 'rgb(0 0 0 / .55)'
  c.shadowBlur = 24
  c.fillStyle = color
  c.fillText(big, w / 2, h * 0.42, w * 0.9)
  if (line) { c.font = font(34, 600); c.fillStyle = '#fff'; c.fillText(line, w / 2, h * 0.42 + 52) }
  c.shadowBlur = 0
  c.textAlign = 'left'
}
