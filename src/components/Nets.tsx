import { useCallback, useEffect, useRef, useState } from 'react'
import { GAPS, LEVELS, add, chase, fresh, type Result, type Score, type Shot } from '../lib/over'
import { createSound, type Sound } from '../lib/sound'
import { calm, smallScreen, useStage } from '../lib/useStage'
import type { Nets as Scene } from '../scene/nets'

/** The bowling machine: an over to chase a target, in first person. */
export function Nets() {
  const [level, setLevel] = useState(0)
  const [score, setScore] = useState<Score>(fresh)
  const [last, setLast] = useState<(Result & { off: number }) | null>(null)
  const [shot, setShot] = useState<Shot>('ground')
  const [speed, setSpeed] = useState(0)
  const [quiet, setQuiet] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const sound = useRef<Sound | null>(null)
  const live = useRef({ score: fresh as Score, level: 0, shot: 'ground' as Shot, open: 2, inView: false, timer: 0 })
  live.current.shot = shot

  const bowl = useCallback((first: boolean) => {
    const { level, open } = live.current
    const [slow, fast] = LEVELS[level].pace
    const pace = Math.round(slow + Math.random() * (fast - slow))
    // Never the same gap twice in a row
    live.current.open = (open + 1 + Math.floor(Math.random() * (GAPS - 1))) % GAPS
    setSpeed(pace)
    stage.current?.bowl({ speed: pace, open: live.current.open, first })
    sound.current?.ready()
  }, [])

  const { stage, live: ready } = useStage<Scene>(canvas, async (element) => (await import('../scene/nets')).createNets(element, {
    calm: calm(), small: smallScreen(),
    on: (event, quality) => {
      const s = sound.current
      if (!s) return
      if (event === 'bat') s.bat(quality ?? 0.5)
      else if (event === 'swing') s.whoosh()
      else s[event]()
    },
    done: (result) => {
      const next = add(live.current.score, result, LEVELS[live.current.level].target)
      live.current.score = next
      setScore(next)
      setLast({ ...result, off: result.quality })
      if (result.ball === 6 || result.ball === 4) setTimeout(() => sound.current?.cheer(result.ball === 6), 260)
      if (next.playing) live.current.timer = window.setTimeout(() => {
        const wait = () => { if (!live.current.score.playing) return; if (stage.current?.idle()) bowl(false); else live.current.timer = window.setTimeout(wait, 120) }
        wait()
      }, 900)
    },
  }))

  const start = (which = level) => {
    clearTimeout(live.current.timer)
    sound.current ??= createSound()
    sound.current.mute(quiet)
    live.current.level = which
    live.current.score = { ...fresh, playing: true }
    setLevel(which)
    setLast(null)
    setScore(live.current.score)
    stage.current?.clear()
    bowl(true)
  }

  // The view was thrown away behind the visitor's back: the over is off
  useEffect(() => {
    if (ready || !live.current.score.playing) return
    clearTimeout(live.current.timer)
    live.current.score = fresh
    setScore(fresh)
  }, [ready])

  useEffect(() => {
    const element = canvas.current!
    const sight = new IntersectionObserver(([entry]) => { live.current.inView = entry.isIntersecting }, { threshold: 0.4 })
    sight.observe(element)
    const keys = new Set<string>()
    let aim = 0
    const key = (event: KeyboardEvent) => {
      const { score, inView } = live.current
      if (!inView || !score.playing || event.ctrlKey || event.metaKey || event.altKey) return
      if (event.type === 'keyup') { keys.delete(event.key); return }
      const kind = ({ ' ': 'loft', ArrowUp: 'loft', x: 'ground', X: 'ground', ArrowDown: 'ground' } as Record<string, Shot>)[event.key]
      if (kind) { event.preventDefault(); if (!event.repeat) stage.current?.swing(kind) }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); keys.add(event.key) }
    }
    let held = [false, false]
    const poll = setInterval(() => {
      if (!live.current.score.playing || !live.current.inView) return
      if (keys.size) { aim = Math.max(-1, Math.min(1, aim + (keys.has('ArrowRight') ? 0.07 : 0) - (keys.has('ArrowLeft') ? 0.07 : 0))); stage.current?.aim(aim) }
      const real = navigator.getGamepads?.().find((one) => one?.connected)
      if (!real) return
      stage.current?.aim(real.axes[0] ?? 0)
      const down = [Boolean(real.buttons[0]?.pressed), Boolean(real.buttons[3]?.pressed)]
      if (down[0] && !held[0]) stage.current?.swing('ground')
      if (down[1] && !held[1]) stage.current?.swing('loft')
      held = down
    }, 16)
    addEventListener('keydown', key)
    addEventListener('keyup', key)
    return () => { sight.disconnect(); clearInterval(poll); clearTimeout(live.current.timer); removeEventListener('keydown', key); removeEventListener('keyup', key); sound.current?.dispose(); sound.current = null }
  }, [stage])

  const aimAt = (event: React.PointerEvent) => {
    const box = event.currentTarget.getBoundingClientRect()
    stage.current?.aim((((event.clientX - box.left) / box.width) * 2 - 1) * 1.15)
  }
  const { target, name } = LEVELS[level]
  const { balls, runs, wickets, playing, done, hits } = score
  const won = runs >= target

  return (
    <section id="nets" className="nets" aria-labelledby="nets-title">
      <div className="nets-stage" data-playing={playing || undefined}
        onPointerMove={(event) => event.pointerType === 'mouse' && aimAt(event)}
        onPointerDown={(event) => {
          if (!playing || (event.target as Element).closest('button')) return
          aimAt(event)
          stage.current?.swing(live.current.shot)
        }}>
        <canvas ref={canvas} data-live={ready || undefined} aria-hidden="true" />

        <div className="board" data-on={playing || done || undefined}>
          <p className="board-score"><b>{runs}<i>/{wickets}</i></b><span>{name}, target {target}</span></p>
          <ol aria-label="Balls bowled">{Array.from({ length: 6 }, (_, i) => <li key={i} data-ball={balls[i] ?? ''}>{balls[i] ?? ''}</li>)}</ol>
          {playing && <p className="board-need">{chase(score, target)}</p>}
        </div>
        {playing && <p className="gun"><b>{speed}</b> km/h</p>}

        {playing && (
          <>
            <p key={balls.length} className="call" data-kind={last?.ball === 'W' ? 'out' : last?.ball === 6 || last?.ball === 4 ? 'big' : undefined} aria-live="polite">
              {last ? <><b>{last.ball === 'W' ? 'Out' : last.ball === 0 ? 'Dot' : last.ball}</b><span>{last.call}</span></> : <span>Aim at the lit gap. Swing when the rings meet.</span>}
            </p>
            <div className="nets-keys">
              <div className="switch" role="group" aria-label="Shot">
                <button type="button" aria-pressed={shot === 'ground'} onClick={() => setShot('ground')}>Along the ground</button>
                <button type="button" aria-pressed={shot === 'loft'} onClick={() => setShot('loft')}>Over the top</button>
              </div>
              <p>Click to swing. <kbd>Space</kbd> always goes over the top.</p>
            </div>
          </>
        )}

        {!playing && (
          <div className="nets-card pane">
            {done ? (
              <>
                <h2 id="nets-title">{won ? 'Target chased' : wickets === 2 ? 'All out' : `${target - runs} short`}</h2>
                <div className="nets-result">
                  <Wheel hits={hits} />
                  <dl>
                    <div><dt>Runs</dt><dd>{runs}</dd></div>
                    <div><dt>Balls</dt><dd>{balls.length}</dd></div>
                    <div><dt>Strike rate</dt><dd>{Math.round((runs / balls.length) * 100)}</dd></div>
                  </dl>
                </div>
              </>
            ) : (
              <>
                <h2 id="nets-title">Get your eye in</h2>
                <p>Six balls from the machine, two wickets in hand. Point where you want the ball to go, and swing when the rings meet. Find the lit gap and it runs away for four.</p>
              </>
            )}
            <div className="nets-levels" role="group" aria-label="Level">
              {LEVELS.map(({ name, target, pace }, i) => (
                <button key={name} type="button" aria-pressed={i === level} onClick={() => setLevel(i)}><b>{name}</b><span>{target} to win, up to {pace[1]} km/h</span></button>
              ))}
            </div>
            <div className="nets-go">
              {done && won && level < LEVELS.length - 1
                ? <button type="button" className="button" disabled={!ready} onClick={() => start(level + 1)}>Face {LEVELS[level + 1].name}</button>
                : <button type="button" className="button" disabled={!ready} onClick={() => start()}>{ready ? (done ? 'Bat again' : 'Take guard') : 'Rolling the pitch…'}</button>}
              <a className="hero-more" href="#book">Play for real</a>
            </div>
          </div>
        )}
        <button type="button" className="mute" aria-pressed={quiet} onClick={() => { setQuiet(!quiet); sound.current?.mute(!quiet) }}>{quiet ? 'Sound off' : 'Sound on'}</button>
      </div>
    </section>
  )
}

/** Where the runs went. */
function Wheel({ hits }: { hits: Score['hits'] }) {
  return (
    <svg className="wheel" viewBox="-70 -122 140 134" role="img" aria-label="Where the shots went">
      <path d="M-62 8V-92a24 24 0 0 1 24-24H38a24 24 0 0 1 24 24V8Z" />
      <rect x="-6" y="-78" width="12" height="78" />
      {hits.map(({ angle, ball }, i) => {
        const far = ball === 6 || ball === 4 ? Math.min(60 / Math.max(0.01, Math.abs(Math.sin(angle))), 114 / Math.cos(angle)) : ball === 2 ? 62 : 34
        return <line key={i} data-ball={ball} x2={Math.sin(angle) * far} y2={-Math.cos(angle) * far} style={{ animationDelay: `${i * 110}ms` }} pathLength="1" />
      })}
    </svg>
  )
}
