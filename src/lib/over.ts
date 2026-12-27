/**
 * One over in the nets against the bowling machine: six balls, two wickets, a target to chase.
 * Timing decides how clean the hit is, and the aim decides whether it finds the open gap.
 */
export type Shot = 'ground' | 'loft'
export type Ball = number | 'W'
export type Way = 'bowled' | 'roof' | 'miss' | 'hit'
export type Result = { ball: Ball; call: string; way: Way; angle: number; gap: boolean; quality: number }
export type Score = { balls: Ball[]; hits: { angle: number; ball: Ball }[]; runs: number; wickets: number; playing: boolean; done: boolean }

export const LEVELS = [
  { name: 'Warm up', target: 10, pace: [82, 92] },
  { name: 'Club night', target: 15, pace: [96, 108] },
  { name: 'Express', target: 20, pace: [114, 128] },
] as const

/** Five gaps from fine leg to fine third, as seen by the batter: negative is left. */
export const GAPS = 5
export const GAP_WIDTH = 0.44
export const gapAngle = (gap: number) => (gap - (GAPS - 1) / 2) * GAP_WIDTH
export const gapOf = (angle: number) => Math.min(GAPS - 1, Math.max(0, Math.round(angle / GAP_WIDTH + (GAPS - 1) / 2)))

export const fresh: Score = { balls: [], hits: [], runs: 0, wickets: 0, playing: false, done: false }

/** `off` is seconds from perfect, early is negative. `aim` runs from -1 to 1. */
export function judge(shot: Shot | null, off: number, aim: number, open: number, straight: boolean): Result {
  const late = Math.abs(off)
  // Early drags it to the left, late slices it to the right
  const angle = Math.max(-1.1, Math.min(1.1, aim * 0.95 + off * 1.6))
  const gap = gapOf(angle) === open
  const quality = Math.max(0, 1 - late / 0.15)
  const hit = (ball: Ball, call: string): Result => ({ ball, call, way: 'hit', angle, gap, quality })
  if (shot === 'ground' && late < 0.05) return gap ? hit(4, 'Through the gap for four') : hit(2, 'Well struck, two')
  if (shot === 'ground' && late < 0.1) return gap ? hit(2, 'Placed for two') : hit(1, 'Pushed for one')
  if (shot === 'ground' && late < 0.15) return hit(1, 'Off the edge, quick single')
  if (shot === 'loft' && late < 0.045) return hit(6, 'That is six')
  if (shot === 'loft' && late < 0.085 && gap) return hit(4, 'One bounce, four')
  if (shot === 'loft' && late < 0.13) return { ...hit('W', 'Skied into the roof net, out'), way: 'roof' }
  const when = shot ? (off < 0 ? 'Too early' : 'Too late') : 'No shot'
  return straight
    ? { ball: 'W', call: `${when}, bowled`, way: 'bowled', angle, gap: false, quality: 0 }
    : { ball: 0, call: `${when}, dot ball`, way: 'miss', angle, gap: false, quality: 0 }
}

export function add(score: Score, { ball, way, angle }: Result, target: number): Score {
  const balls = [...score.balls, ball]
  const hits = way === 'hit' ? [...score.hits, { angle, ball }] : score.hits
  const runs = score.runs + (ball === 'W' ? 0 : ball)
  const wickets = score.wickets + (ball === 'W' ? 1 : 0)
  const done = balls.length === 6 || wickets === 2 || runs >= target
  return { balls, hits, runs, wickets, done, playing: !done }
}

/** What the scoreboard says between balls. */
export function chase(score: Score, target: number) {
  const need = target - score.runs
  const left = 6 - score.balls.length
  return `${need} ${need === 1 ? 'run' : 'runs'} from ${left} ${left === 1 ? 'ball' : 'balls'}`
}
