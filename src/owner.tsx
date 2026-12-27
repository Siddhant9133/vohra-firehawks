import '@fontsource-variable/archivo/wght.css'
import { StrictMode, useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { kindFree, longDate, netMinutes, opensAt, rupees, todayAt, venue } from '../shared/venue'
import night from './assets/night.webp'
import { Field } from './components/Field'
import { Brand } from './components/Mark'
import { showcase } from './content/site'
import { ApiError, call, messageOf, type Booking } from './lib/api'
import { chime, type Alerts } from './lib/chime'
import { isNew as isNewBrowser } from './lib/device'
import { followPointer } from './lib/followPointer'
import { span } from './lib/useBooking'
import { BookingSheet } from './owner/BookingSheet'
import { DayBoard } from './owner/DayBoard'
import { Money } from './owner/Money'
import { OnDevice, Restore } from './owner/OnDevice'
import { Records, type Filter } from './owner/Records'
import { Revenue, type Period } from './owner/Revenue'
import { busyOf, plural, type Act, type Day, type Overview, type Sheet } from './owner/shared'
import './styles/base.css'
import './styles/owner.css'

const SEEN = 'vf-owner-seen'
const tabs = [['day', 'Slots'], ['revenue', 'Revenue'], ['records', 'Bookings']] as const
type Tab = (typeof tabs)[number][0]
const periodOf = (date: string): Period => ({ year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) })

function Owner() {
  const [date, setDate] = useState(() => todayAt(Date.now()))
  const [day, setDay] = useState<Day | null>(null)
  const [overview, setOverview] = useState<Overview | null>(null)
  const [signedIn, setSignedIn] = useState<boolean | null>(null)
  const [error, setError] = useState('')
  const [offline, setOffline] = useState('')
  const [shown, setShown] = useState(false)
  const [tab, setTabState] = useState<Tab>(() => tabs.find(([id]) => `#${id}` === location.hash)?.[0] ?? 'day')
  const [period, setPeriod] = useState(() => periodOf(todayAt(Date.now())))
  const [filter, setFilter] = useState<Filter>('latest')
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [said, setSaid] = useState<{ text: string } | null>(null)
  const [seen, setSeen] = useState(() => localStorage.getItem(SEEN) ?? '')
  const [first, setFirst] = useState(() => showcase && isNewBrowser())
  const [alerts, setAlerts] = useState<Alerts | null>(null)
  const known = useRef<Set<string> | null>(null)
  const wasToday = useRef(date)
  const latestLoad = useRef(0)
  const noteRef = useRef<HTMLParagraphElement>(null)
  const bell = useRef(alerts)
  bell.current = alerts
  useEffect(followPointer, [])

  const load = useCallback(async () => {
    const turn = ++latestLoad.current
    try {
      const [day, overview] = await Promise.all([call<Day>(`/owner/day?date=${date}`), call<Overview>('/owner/overview')])
      if (turn !== latestLoad.current) return // a newer look is on its way
      setDay(day)
      setOverview(overview)
      setSignedIn(true)
      setOffline('')
      // At midnight the page moves on, unless the owner is looking at another day
      if (overview.today !== wasToday.current) {
        const old = wasToday.current
        wasToday.current = overview.today
        setDate((now) => (now === old ? overview.today : now))
      }
      // Anything that was not there at the last look came in just now
      const before = known.current
      known.current = new Set([...(before ?? []), ...overview.latest.map((b) => b.ref)])
      const fresh = before ? overview.latest.filter((b) => !before.has(b.ref) && b.status === 'confirmed' && b.source !== 'owner') : []
      if (fresh.length) {
        bell.current?.ring(fresh.map((b) => `${b.name}: ${longDate(b.date)}, ${span(b.begins, b.mins)}`))
        setSaid({ text: `New booking: ${fresh[0].name}, ${longDate(fresh[0].date)}, ${span(fresh[0].begins, fresh[0].mins)}.` })
      }
    } catch (problem) {
      if (turn !== latestLoad.current) return
      if (problem instanceof ApiError && problem.status === 401) { setSignedIn(false); setSheet(null) }
      else setOffline(`${messageOf(problem)} The page may be out of date.`)
    }
  }, [date])
  useEffect(() => {
    void load()
    // Less often while nobody looks, but often enough for the alerts
    let turn = 0
    const timer = setInterval(() => { if (!document.hidden || ++turn % 3 === 0) void load() }, 10_000)
    return () => clearInterval(timer)
  }, [load])
  useEffect(() => {
    const note = noteRef.current
    if (!said || !note) return
    // In the top layer, so that it is also seen over an open booking
    if (note.matches(':popover-open')) note.hidePopover()
    note.showPopover()
    const timer = setTimeout(() => setSaid(null), 7000)
    return () => { clearTimeout(timer); if (note.isConnected && note.matches(':popover-open')) note.hidePopover() }
  }, [said])

  const act: Act = async (path, body, text) => {
    setError('')
    let done = true
    try {
      await call(path, body)
      if (text) setSaid({ text })
    } catch (problem) {
      done = false
      if (sheet) setSaid({ text: messageOf(problem) })
      else setError(messageOf(problem))
    }
    await load()
    return done
  }
  const signIn = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void act('/owner/login', Object.fromEntries(new FormData(event.currentTarget)))
  }
  const setTab = (to: Tab) => {
    setTabState(to)
    history.replaceState(null, '', `#${to}`)
    scrollTo({ top: 0 })
  }
  const goToDay = (to: string) => { setSheet(null); setDate(to); setTab('day') }

  const isNew = (b: Booking) => b.created > seen && b.status === 'confirmed' && b.source !== 'owner'
  const news = overview?.latest.filter(isNew).length ?? 0
  useEffect(() => { document.title = `${signedIn && news ? `(${news}) ` : ''}Owner | Vohra Firehawks` }, [news, signedIn])
  const markSeen = () => {
    const last = overview?.latest[0]?.created ?? ''
    localStorage.setItem(SEEN, last)
    setSeen(last)
  }

  if (signedIn === null) return <main className="gate"><p>{offline || 'Loading…'}</p></main>
  if (!signedIn || !overview)
    return (
      <main className="gate">
        <img src={night} alt="" />
        <form className="pane" onSubmit={signIn}>
          <Brand />
          <h1>{first ? 'Choose your owner password.' : 'Good to see you, captain.'}</h1>
          {first && <p>It locks the bookings you keep in this browser. Write it down: nobody can reset it for you.</p>}
          <Field label={first ? 'New password, at least 8 characters' : 'Owner password'} name="password" type={shown ? 'text' : 'password'} autoComplete={first ? 'new-password' : 'current-password'} minLength={first ? 8 : undefined} autoCapitalize="none" spellCheck={false} required />
          <label className="check"><input type="checkbox" checked={shown} onChange={(event) => setShown(event.target.checked)} />Show password</label>
          {(error || offline) && <p className="problem" role="alert">{error || offline}</p>}
          <button className="button wide">{first ? 'Save and open the panel' : 'Sign in'}</button>
          {first && <Restore done={() => { setFirst(false); setError('') }} />}
          <a href={import.meta.env.BASE_URL}>Back to the website</a>
        </form>
      </main>
    )

  const { today, minute, sums, unpaid } = overview
  const now = periodOf(today)
  const addNew = () => {
    // Somebody is standing at the turf: start now, on the first net that is free
    const on = tab === 'day' ? date : today
    const busy = on === today && day?.date === today ? busyOf(day) : null
    const free = busy && minute >= opensAt ? venue.nets.ids.find((net) => kindFree(busy, net, minute, minute + netMinutes(venue.nets.least))) : undefined
    setSheet({ kind: 'new', date: on, net: free ?? venue.nets.ids[0], begins: free ? minute : null })
  }
  const tiles = [
    { name: 'Today', sum: sums.today.amount, note: `${rupees(sums.today.paid)} collected`, go: () => goToDay(today) },
    { name: 'This month', sum: sums.month.amount, note: `${rupees(sums.month.paid)} collected`, go: () => { setPeriod(now); setTab('revenue') } },
    { name: 'This year', sum: sums.year.amount, note: `${rupees(sums.year.paid)} collected`, go: () => { setPeriod({ ...now, month: null }); setTab('revenue') } },
    { name: 'Unpaid games', sum: unpaid.amount, note: unpaid.count ? `${plural(unpaid.count, 'game')} to chase` : 'All paid', go: () => { setFilter('unpaid'); setTab('records') } },
  ]
  return (
    <>
      <header className="bar">
        <a href={import.meta.env.BASE_URL} aria-label="Vohra Firehawks website"><Brand /></a>
        <nav aria-label="Owner pages">{tabs.map(([id, name]) => (
          <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>{name}{id === 'records' && news > 0 && <em aria-label={`${news} new`}>{news}</em>}</button>
        ))}</nav>
        <div>
          {!showcase && <button type="button" className="button small quiet" aria-pressed={Boolean(alerts)} onClick={() => { if (alerts) { alerts.stop(); setAlerts(null) } else setAlerts(chime()) }}>{alerts ? 'Alerts on' : 'Get alerts'}</button>}
          <button type="button" className="button small quiet" onClick={() => { known.current = null; setFirst(false); void act('/owner/logout', {}) }}>Sign out</button>
          <button type="button" className="button small ember" onClick={addNew}>+ Add booking</button>
        </div>
      </header>
      <main className="owner">
        {(error || offline) && <p className="problem" role="alert">{error || offline}</p>}
        <div className="tiles" role="group" aria-label="Revenue at a glance">
          {tiles.map((tile) => <button key={tile.name} type="button" className="tile pane" onClick={tile.go}><span>{tile.name}</span><strong><Money value={tile.sum} /></strong><small>{tile.note}</small></button>)}
        </div>
        {tab === 'day' && <DayBoard date={date} setDate={setDate} day={day} overview={overview} show={setSheet} act={act} />}
        {tab === 'revenue' && <Revenue period={period} setPeriod={setPeriod} overview={overview} goToDay={goToDay} />}
        {tab === 'records' && <Records overview={overview} filter={filter} setFilter={setFilter} isNew={isNew} news={news} markSeen={markSeen} show={setSheet} act={act} />}
        {showcase && <OnDevice />}
      </main>
      {sheet && <BookingSheet sheet={sheet} show={setSheet} act={act} goToDay={goToDay} made={(booking) => {
        setSheet({ kind: 'view', booking })
        setSaid({ text: `${booking.name} is booked for ${span(booking.begins, booking.mins)}.` })
        void load()
      }} />}
      <p ref={noteRef} popover="manual" className="said" role="status">{said?.text}</p>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><Owner /></StrictMode>)
