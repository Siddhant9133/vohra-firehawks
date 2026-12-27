import { useEffect, useState } from 'react'
import { rupees } from '../../shared/venue'
import { call, messageOf } from '../lib/api'
import { Money } from './Money'
import { addUp, hoursOf, noSum, plural, shortDate, type Overview, type Sum } from './shared'

/** `month` is 1 to 12, or null for the whole year. */
export type Period = { year: number; month: number | null }
type Year = { year: string; first: string; last: string; days: (Sum & { date: string })[] }
type Row = Sum & { key: string; tick: string; name: string; when: 'past' | 'now' | 'ahead' }

const two = (n: number) => String(n).padStart(2, '0')
const monthName = (year: number, month: number, style: 'long' | 'short' = 'long') => shortDate(`${year}-${two(month)}-01`, { month: style })
/** 1500 becomes ₹1.5K, 250000 becomes ₹2.5L. For the axis only. */
const brief = (n: number) => (n >= 100_000 ? `₹${+(n / 100_000).toFixed(2)}L` : n >= 1000 ? `₹${+(n / 1000).toFixed(1)}K` : `₹${n}`)
function roundTop(most: number) {
  const size = 10 ** Math.floor(Math.log10(Math.max(most, 1000)))
  return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((n) => n * size).find((n) => n >= most)!
}

export function Revenue({ period, setPeriod, overview, goToDay }: { period: Period; setPeriod: (period: Period) => void; overview: Overview; goToDay: (date: string) => void }) {
  const { year, month } = period
  const [years, setYears] = useState<Record<number, Year>>({})
  const [failed, setFailed] = useState('')
  const [over, setOver] = useState<string | null>(null)
  const [pinned, setPinned] = useState<string | null>(null)
  const thisYear = Number(overview.today.slice(0, 4))
  const thisMonth = Number(overview.today.slice(5, 7))

  // Again whenever the overview was read again, so a payment shows up here too
  useEffect(() => {
    let stale = false
    // January is compared with last December
    Promise.all([year, year - 1].map((one) => call<Year>(`/owner/revenue?year=${one}`))).then((all) => {
      if (stale) return
      setYears((known) => ({ ...known, ...Object.fromEntries(all.map((one) => [one.year, one])) }))
      setFailed('')
    }).catch((problem) => { if (!stale) setFailed(messageOf(problem)) })
    return () => { stale = true }
  }, [year, overview])
  useEffect(() => { setPinned(null); setOver(null) }, [year, month])

  const data = years[year]
  const dayRows = data?.days ?? []
  const inMonth = (rows: Year['days'], m: number) => rows.filter((d) => Number(d.date.slice(5, 7)) === m)
  const rows: Row[] = month
    ? Array.from({ length: new Date(Date.UTC(year, month, 0)).getUTCDate() }, (_, i) => {
        const date = `${year}-${two(month)}-${two(i + 1)}`
        return { ...noSum, ...dayRows.find((d) => d.date === date), key: date, tick: String(i + 1), name: shortDate(date, { weekday: 'short', day: 'numeric', month: 'long' }), when: date < overview.today ? 'past' : date === overview.today ? 'now' : 'ahead' }
      })
    : Array.from({ length: 12 }, (_, i) => {
        const at = year * 12 + i + 1 - (thisYear * 12 + thisMonth)
        return { ...addUp(inMonth(dayRows, i + 1)), key: String(i + 1), tick: monthName(year, i + 1, 'short'), name: `${monthName(year, i + 1)} ${year}`, when: at < 0 ? 'past' : at === 0 ? 'now' : 'ahead' }
      })
  const total = addUp(rows)
  const before = month ? (month > 1 ? addUp(inMonth(dayRows, month - 1)) : addUp(inMonth(years[year - 1]?.days ?? [], 12))) : addUp(years[year - 1]?.days ?? [])
  const beforeName = month ? (month > 1 ? monthName(year, month - 1) : `December ${year - 1}`) : String(year - 1)
  const best = rows.reduce((top, row) => (row.amount > top.amount ? row : top), rows[0])
  const top = roundTop(best.amount)
  const title = month ? `${monthName(year, month)} ${year}` : String(year)
  const unit = month ? 'day' : 'month'
  const chosen = rows.find((row) => row.key === pinned) ?? rows.find((row) => row.when === 'now') ?? best
  const tip = rows.findIndex((row) => row.key === over)

  const first = Math.min(Number(data?.first ?? thisYear), thisYear)
  const last = Math.max(Number(data?.last ?? thisYear), thisYear)
  const step = (by: number) => {
    if (!month) return setPeriod({ year: year + by, month: null })
    const at = year * 12 + month - 1 + by
    setPeriod({ year: Math.floor(at / 12), month: (at % 12) + 1 })
  }
  const canStep = (by: number) => { const to = month ? Math.floor((year * 12 + month - 1 + by) / 12) : year + by; return to >= first && to <= last }
  const open = (row: Row) => (month ? goToDay(row.key) : setPeriod({ year, month: Number(row.key) }))

  const save = () => {
    const lines = [[month ? 'Date' : 'Month', 'Bookings', 'Hours', 'Revenue', 'Collected', 'To collect'], ...rows.map((row) => [month ? row.key : row.name, row.bookings, hoursOf(row.mins), row.amount, row.paid, row.amount - row.paid]), ['Total', total.bookings, hoursOf(total.mins), total.amount, total.paid, total.amount - total.paid]]
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([lines.map((line) => line.join(',')).join('\r\n')], { type: 'text/csv' }))
    link.download = `vohra-firehawks-revenue-${month ? `${year}-${two(month)}` : year}.csv`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }

  return (
    <section className="revenue" aria-labelledby="revenue-title">
      <div className="revenue-head">
        <h1 id="revenue-title" aria-live="polite">{title}</h1>
        <div className="revenue-set">
          <div className="switch" role="group" aria-label="Period">
            <button type="button" aria-pressed={month !== null} onClick={() => setPeriod({ year, month: month ?? (year === thisYear ? thisMonth : 12) })}>Month</button>
            <button type="button" aria-pressed={month === null} onClick={() => setPeriod({ year, month: null })}>Year</button>
          </div>
          <button type="button" className="button small quiet" disabled={!canStep(-1)} onClick={() => step(-1)} aria-label={`${month ? 'Month' : 'Year'} before`}>←</button>
          {month && <select aria-label="Month" value={month} onChange={(event) => setPeriod({ year, month: Number(event.target.value) })}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{monthName(year, i + 1)}</option>)}</select>}
          <select aria-label="Year" value={year} onChange={(event) => setPeriod({ year: Number(event.target.value), month })}>{Array.from({ length: last - first + 1 }, (_, i) => <option key={i}>{first + i}</option>)}</select>
          <button type="button" className="button small quiet" disabled={!canStep(1)} onClick={() => step(1)} aria-label={`${month ? 'Month' : 'Year'} after`}>→</button>
        </div>
      </div>
      {failed && <p className="problem" role="alert">{failed}</p>}

      <div className="revenue-top pane" aria-busy={!data}>
        <div className="revenue-hero">
          <p>Total revenue</p>
          <strong><Money value={total.amount} /></strong>
          <p>{beforeName} brought in {rupees(before.amount)}</p>
        </div>
        <dl>
          <div><dt><i data-key="paid" />Collected</dt><dd><Money value={total.paid} /></dd></div>
          <div><dt><i data-key="due" />To collect</dt><dd><Money value={total.amount - total.paid} /></dd></div>
          <div><dt>Bookings</dt><dd>{total.bookings.toLocaleString('en-IN')}</dd></div>
          <div><dt>Hours booked</dt><dd>{hoursOf(total.mins).toLocaleString('en-IN')}</dd></div>
        </dl>
      </div>

      <div className="chart pane">
        <div className="chart-head">
          <h2>Revenue by {unit}</h2>
          <p className="legend"><span><i data-key="paid" />Collected</span><span><i data-key="due" />To collect</span></p>
        </div>
        <div className="plot" onPointerLeave={() => setOver(null)}>
          <div className="axis" aria-hidden="true">{[1, 0.5, 0].map((part) => <span key={part} style={{ bottom: `${part * 100}%` }}>{brief(top * part)}</span>)}</div>
          <div className="columns" data-many={month ? '' : undefined}>
            {rows.map((row, i) => (
              <button key={row.key} type="button" data-when={row.when} aria-pressed={row === chosen} aria-label={`${row.name}: ${rupees(row.amount)}, ${rupees(row.paid)} collected`}
                onPointerEnter={(event) => event.pointerType === 'mouse' && setOver(row.key)} onFocus={(event) => event.currentTarget.matches(':focus-visible') && setOver(row.key)} onBlur={() => setOver(null)} onClick={() => setPinned(row.key)} onDoubleClick={() => open(row)}>
                <span className="column" style={{ '--tall': row.amount / top, '--i': i } as React.CSSProperties}>
                  {row.amount > row.paid && <i data-key="due" style={{ flexGrow: row.amount - row.paid }} />}
                  {row.paid > 0 && <i data-key="paid" style={{ flexGrow: row.paid }} />}
                </span>
                <small>{row.tick}</small>
              </button>
            ))}
            {tip >= 0 && (
              <div className="tip" aria-hidden="true" style={{ left: `clamp(84px, ${((tip + 0.5) / rows.length) * 100}%, calc(100% - 84px))` }}>
                <b>{rupees(rows[tip].amount)}</b><span>{rows[tip].name}</span>
                {rows[tip].amount > 0 && <><span><i data-key="paid" />{rupees(rows[tip].paid)} collected</span><span><i data-key="due" />{rupees(rows[tip].amount - rows[tip].paid)} to collect</span></>}
              </div>
            )}
          </div>
        </div>
        <div className="chosen" aria-live="polite">
          <p><b>{chosen.name}</b><span>{rupees(chosen.amount)} from {plural(chosen.bookings, 'booking')}, {plural(hoursOf(chosen.mins), 'hour')}</span></p>
          <button type="button" className="button small quiet" onClick={() => open(chosen)}>Open this {unit}</button>
        </div>
      </div>

      <div className="table-head"><h2>Every {unit}</h2><button type="button" className="button small quiet" onClick={save}>Download for Excel</button></div>
      <div className="table pane" tabIndex={0} role="region" aria-label={`Revenue for every ${unit} of ${title}`}>
        <table>
          <thead><tr><th scope="col">{month ? 'Day' : 'Month'}</th><th scope="col">Bookings</th><th scope="col">Hours</th><th scope="col">Collected</th><th scope="col">To collect</th><th scope="col">Revenue</th></tr></thead>
          <tbody>
            {rows.filter((row) => row.bookings || row.when === 'now').map((row) => (
              <tr key={row.key} onClick={() => open(row)}>
                <th scope="row"><button type="button">{row.name}</button>{row.when === 'now' && <em>{month ? 'Today' : 'This month'}</em>}</th>
                <td>{row.bookings}</td><td>{hoursOf(row.mins)}</td><td>{rupees(row.paid)}</td><td>{rupees(row.amount - row.paid)}</td><td><b>{rupees(row.amount)}</b></td>
              </tr>
            ))}
            {!total.bookings && <tr className="none"><td colSpan={6}>No bookings in {title}.</td></tr>}
          </tbody>
          <tfoot><tr><th scope="row">Total</th><td>{total.bookings}</td><td>{hoursOf(total.mins)}</td><td>{rupees(total.paid)}</td><td>{rupees(total.amount - total.paid)}</td><td><b>{rupees(total.amount)}</b></td></tr></tfoot>
        </table>
      </div>
      <p className="fine">Revenue is counted on the day of play, so games booked for later in {month ? 'the month' : 'the year'} are included. Cancelled bookings are not. “Collected” is what you marked as paid.</p>
    </section>
  )
}
