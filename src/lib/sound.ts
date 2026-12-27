/** The sounds of a net session, made on the spot. Nothing is made before the visitor starts to play. */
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

  return {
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
