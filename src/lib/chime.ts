export type Alerts = ReturnType<typeof chime>

/** Two soft notes and, if the owner allows it, a notification. Call it from a click: browsers insist. */
export function chime() {
  const audio = new AudioContext()
  const play = () => {
    void audio.resume()
    for (const [i, pitch] of [660, 990].entries()) {
      const at = audio.currentTime + 0.05 + i * 0.16
      const note = audio.createOscillator()
      const level = audio.createGain()
      note.frequency.value = pitch
      level.gain.setValueAtTime(0, at)
      level.gain.linearRampToValueAtTime(0.25, at + 0.015)
      level.gain.exponentialRampToValueAtTime(0.001, at + 0.7)
      note.connect(level).connect(audio.destination)
      note.start(at)
      note.stop(at + 0.75)
    }
  }
  if ('Notification' in window && Notification.permission === 'default') void Notification.requestPermission()
  play()
  return {
    ring(lines: string[]) {
      play()
      if (!('Notification' in window) || Notification.permission !== 'granted') return
      try {
        const note = new Notification(lines.length > 1 ? `${lines.length} new bookings` : 'New booking', { body: lines.join('\n'), icon: `${import.meta.env.BASE_URL}favicon.svg` })
        note.onclick = () => { focus(); note.close() }
      } catch {} // Android has no notifications for a plain page. The sound still plays
    },
    stop: () => void audio.close(),
  }
}
