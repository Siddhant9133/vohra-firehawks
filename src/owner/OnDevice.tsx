import { useState, type ChangeEvent } from 'react'
import { todayAt } from '../../shared/venue'
import { backup, restore } from '../lib/device'

/** For the panel on GitHub Pages: says where the bookings are, and gives a copy of them. */
export function OnDevice() {
  const save = () => {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(backup())
    link.download = `vohra-firehawks-backup-${todayAt(Date.now())}.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
  }
  return (
    <aside className="on-device pane">
      <p><b>Saved in this browser only.</b> Bookings you add here do not show on the website or on another phone or computer, and customers cannot book online yet. Clearing the browser deletes them, so keep a backup.</p>
      <button type="button" className="button small quiet" onClick={save}>Download backup</button>
    </aside>
  )
}

export function Restore({ done }: { done: () => void }) {
  const [problem, setProblem] = useState('')
  const take = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      await restore(file)
      done()
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'That did not work.')
    }
  }
  return (
    <label className="restore">Have a backup? <span>Open the file</span>
      <input type="file" accept=".json,application/json" onChange={(event) => void take(event)} />
      {problem && <b role="alert">{problem}</b>}
    </label>
  )
}
