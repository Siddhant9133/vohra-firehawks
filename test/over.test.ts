import assert from 'node:assert/strict'
import { test } from 'node:test'
import { add, chase, fresh, gapAngle, gapOf, judge } from '../src/lib/over.ts'

test('timing and placement decide what a swing brings', () => {
  const ground = (off: number, open = 2) => judge('ground', off, 0, open, true).ball
  assert.deepEqual([ground(0), ground(0, 0), ground(0.07), ground(0.07, 0), ground(-0.12)], [4, 2, 2, 1, 1])
  const loft = (off: number, open = 2) => judge('loft', off, 0, open, false).ball
  assert.deepEqual([loft(0.02), loft(-0.06), loft(-0.06, 4), loft(0.1)], [6, 4, 'W', 'W'])
  assert.equal(judge('ground', 0.3, 0, 2, true).way, 'bowled')
  assert.equal(judge(null, 0, 0, 2, false).ball, 0)
})

test('early goes left, late goes right, and every gap can be aimed at', () => {
  assert.ok(judge('ground', -0.04, 0, 2, true).angle < 0)
  assert.ok(judge('ground', 0.04, 0, 2, true).angle > 0)
  for (let gap = 0; gap < 5; gap++) assert.equal(judge('ground', 0, gapAngle(gap) / 0.95, gap, true).ball, 4)
  assert.deepEqual([gapOf(-9), gapOf(0), gapOf(9)], [0, 2, 4])
})

test('an over ends after six balls, two wickets or the target', () => {
  const ball = (value: number | 'W') => ({ ...judge('ground', 0, 0, 2, true), ball: value })
  const play = (balls: (number | 'W')[], target: number) => balls.reduce((score, value) => add(score, ball(value), target), { ...fresh, playing: true })
  const full = play([1, 4, 0, 1, 2, 'W'], 20)
  assert.deepEqual([full.runs, full.wickets, full.done, full.playing], [8, 1, true, false])
  assert.equal(play(['W', 'W'], 20).done, true)
  assert.equal(play([6, 4], 10).done, true)
  assert.equal(chase(play([6, 2], 9), 9), '1 run from 4 balls')
})
