import type { Noise } from '../scene/games/game'

/** The sounds of the games, made on the spot. Nothing is made before the visitor starts to play. */
export function createSound() {
  const context = new AudioContext()
  const out = context.createGain()
  out.gain.value = 0.55
  out.connect(context.destination)
  const hiss = context.createBuffer(1, context.sampleRate, context.sampleRate)
  const samples = hiss.getChannelData(0)
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1

  const fade = (volume: number, length: number, delay = 0) => {
    const gain = context.createGain()
    const now = context.currentTime + delay
    gain.gain.setValueAtTime(volume, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + length)
    gain.connect(out)
    return { gain, now }
  }
  const noise = (frequency: number, q: number, volume: number, length: number, delay = 0, kind: BiquadFilterType = 'bandpass') => {
    const { gain, now } = fade(volume, length, delay)
    const filter = context.createBiquadFilter()
    filter.type = kind
    filter.frequency.value = frequency
    filter.Q.value = q
    const source = context.createBufferSource()
    source.buffer = hiss
    source.connect(filter).connect(gain)
    source.start(now, Math.random() * 0.5, length + 0.05)
  }
  const tone = (from: number, to: number, volume: number, length: number, delay = 0, type: OscillatorType = 'sine') => {
    const { gain, now } = fade(volume, length, delay)
    const source = context.createOscillator()
    source.type = type
    source.frequency.setValueAtTime(from, now)
    source.frequency.exponentialRampToValueAtTime(to, now + length)
    source.connect(gain)
    source.start(now)
    source.stop(now + length + 0.05)
  }

  let motor: { a: OscillatorNode; b: OscillatorNode; filter: BiquadFilterNode; gain: GainNode } | null = null
  const crowd = (volume: number, length: number) => { noise(900, 0.5, volume, length); noise(1500, 0.8, volume * 0.6, length * 0.8, 0.05) }

  return {
    /** The hum of the car, from 0 (off) to about 1. */
    engine(power: number) {
      if (!motor) {
        if (!power) return
        const [a, b, filter, gain] = [context.createOscillator(), context.createOscillator(), context.createBiquadFilter(), context.createGain()]
        a.type = 'sawtooth'; b.type = 'square'; filter.type = 'lowpass'; gain.gain.value = 0
        a.connect(filter); b.connect(filter); filter.connect(gain).connect(out)
        a.start(); b.start()
        motor = { a, b, filter, gain }
      }
      const now = context.currentTime
      motor.a.frequency.setTargetAtTime(42 + power * 95, now, 0.08)
      motor.b.frequency.setTargetAtTime(21 + power * 47, now, 0.08)
      motor.filter.frequency.setTargetAtTime(180 + power * 620, now, 0.1)
      motor.gain.gain.setTargetAtTime(power ? 0.075 : 0, now, 0.12)
    },
    game(event: Noise) {
      if (event === 'kick') { noise(320, 0.8, 0.8, 0.07, 0, 'lowpass'); tone(170, 60, 0.7, 0.1) }
      else if (event === 'save') { noise(500, 0.9, 0.5, 0.08); crowd(0.16, 0.7) }
      else if (event === 'post') { tone(1180, 1120, 0.35, 0.5, 0, 'triangle'); crowd(0.16, 0.8) }
      else if (event === 'goal') { crowd(0.55, 2.4); for (const f of [523, 659, 784, 1047]) tone(f, f, 0.07, 0.55, f / 5000, 'triangle') }
      else if (event === 'tackle') { noise(420, 0.7, 0.6, 0.2, 0, 'lowpass'); crowd(0.12, 0.6) }
      else if (event === 'whistle') { tone(2350, 2300, 0.13, 0.32, 0, 'square'); tone(2480, 2430, 0.08, 0.32, 0.01, 'square') }
      else if (event === 'crash') { noise(900, 0.4, 1, 0.35); noise(200, 0.7, 1, 0.3, 0, 'lowpass'); tone(110, 38, 0.8, 0.3) }
      else if (event === 'pass') noise(1100, 0.9, 0.3, 0.32)
      else if (event === 'nitro') { noise(1800, 0.6, 0.3, 0.9); tone(120, 420, 0.12, 0.6, 0, 'sawtooth') }
    },
    mute(quiet: boolean) { out.gain.setTargetAtTime(quiet ? 0 : 0.55, context.currentTime, 0.02) },
    ready() { tone(660, 660, 0.09, 0.14); tone(990, 990, 0.09, 0.2, 0.16) },
    release() { noise(420, 1.2, 0.5, 0.16); tone(150, 60, 0.4, 0.14) },
    bounce() { noise(260, 0.8, 0.5, 0.07, 0, 'lowpass'); tone(120, 55, 0.5, 0.08) },
    /** The crack of the bat: cleaner is brighter and fuller. */
    bat(quality: number) {
      noise(1500 + quality * 1500, 1.1, 0.5 + quality * 0.7, 0.05)
      tone(420 + quality * 160, 170, 0.4 + quality * 0.5, 0.09, 0, 'triangle')
      tone(150, 70, 0.7, 0.12)
    },
    whoosh() { noise(700, 0.7, 0.16, 0.2) },
    net() { for (let i = 0; i < 5; i++) noise(2600 + i * 500, 3, 0.09, 0.09, i * 0.045); noise(300, 0.7, 0.25, 0.22, 0, 'lowpass') },
    stumps() { for (const [f, at] of [[980, 0], [1320, 0.05], [760, 0.11], [1540, 0.2]]) { tone(f, f * 0.8, 0.3, 0.12, at, 'triangle'); noise(f * 2, 4, 0.3, 0.05, at) } },
    cheer(big: boolean) { for (const f of big ? [523, 659, 784, 1047] : [523, 659]) tone(f, f, 0.08, 0.5, f / 5000, 'triangle') },
    dispose() { void context.close() },
  }
}
export type Sound = ReturnType<typeof createSound>
