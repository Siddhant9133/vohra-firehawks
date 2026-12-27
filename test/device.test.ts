import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, test } from 'node:test'
import { createApi } from '../server/api.ts'
import { fileDb } from '../server/db.ts'
import { openStore } from '../server/store.ts'
import { startOf } from '../shared/venue.ts'
import { backup, device, isNew, restore } from '../src/lib/device.ts'

const memory = () => { const kept = new Map<string, string>(); return { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) } }
let queue: Promise<unknown> = Promise.resolve()
const locks = { request: (_name: string, work: () => Promise<unknown>) => { const turn = queue.then(work); queue = turn.catch(() => {}); return turn } }
const put = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
put('localStorage', memory()); put('sessionStorage', memory()); put('navigator', { locks })

let now = startOf('2027-01-06', 19) + 600_000 // Wednesday, 7:10 PM
const server = createServer(createApi({ store: await openStore(fileDb(':memory:')), password: 'a good password', now: () => now }))
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
after(() => server.close())
let cookie = ''
const real = async (path: string, body?: unknown) => {
  const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api${path}`, body === undefined ? { headers: { cookie } } : { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', cookie } })
  cookie ||= res.headers.get('set-cookie')?.split(';')[0] ?? ''
  const data = await res.json()
  return res.ok ? data : { status: res.status, message: data.error, field: data.field }
}
const local = (path: string, body?: unknown) => device(path, body as never, now).catch((e) => ({ status: e.status, message: e.message, field: e.field }))

test('the first password locks the panel, and a wrong one does not open it', async () => {
  assert.ok(isNew())
  assert.equal((await local('/owner/overview') as { status: number }).status, 401)
  assert.equal((await local('/owner/login', { password: 'short' }) as { status: number }).status, 400)
  assert.deepEqual(await local('/owner/login', { password: 'a good password' }), { ok: true })
  await local('/owner/logout', {})
  assert.equal((await local('/owner/day') as { status: number }).status, 401)
  assert.equal((await local('/owner/login', { password: 'a bad password' }) as { status: number }).status, 401)
  await local('/owner/login', { password: 'a good password' })
})

test('the panel in the browser answers just like the server', async () => {
  await real('/owner/login', { password: 'a good password' })
  const refs: [string, string][] = []
  // References differ, so they are swapped for their number before comparing. So is the time of making
  const tidy = (value: unknown, side: 0 | 1) => JSON.parse(refs.reduce((all, pair, i) => all.replaceAll(pair[side], `#${i}`), JSON.stringify(value)).replace(/"created":"[^"]*"/g, '"created":""'))
  const both = async (path: string, body?: (side: 0 | 1) => unknown) => {
    const [a, b] = [await real(path, body?.(0)), await local(path, body?.(1))] as [{ ref?: string }, { ref?: string }]
    if (path === '/owner/bookings' && a.ref && b.ref) refs.push([a.ref, b.ref])
    assert.deepEqual(tidy(b, 1), tidy(a, 0), path)
    return b
  }
  const game = { net: 'arm', name: 'Asha', phone: '98765 43210', team: 'Tigers', players: 10 }
  const add = async (more: object) => { await new Promise((r) => setTimeout(r, 3)); now += 1000; return both('/owner/bookings', () => ({ ...game, ...more })) }
  await add({ date: '2027-01-06', begins: 1080, overs: 40 })
  await add({ date: '2027-01-06', begins: 1140, overs: 40 }) // refused: 7 PM is gone on that net
  await add({ date: '2027-01-05', begins: 540, overs: 20, amount: 700, paid: true, name: 'Ravi', phone: '' })
  await add({ date: '2027-01-08', begins: 420, overs: 20, name: '100% Zed' })
  await add({ date: '2026-12-30', begins: 420, overs: 40, amount: 1800 })
  for (const wrong of [{ overs: 11 }, { net: 'turf' }, { begins: 360, overs: 20, date: '2030-01-01' }, { date: '2027-01-08', begins: 540, overs: 20, amount: 1.5 }, { date: '2027-01-08', begins: 540, overs: 20, phone: '12' }]) await add(wrong)
  const slot = { date: '2027-01-08', begins: 720, mins: 60 }
  await both('/owner/block', () => slot)
  await both('/owner/block', () => slot)
  await both('/owner/block', () => ({ ...slot, begins: 420 }))
  await add({ date: '2027-01-08', begins: 660, overs: 40 })
  await both('/owner/block', () => ({ ...slot, begins: 780 }))
  await both('/owner/unblock', () => ({ ...slot, begins: 780 }))
  await both('/owner/block', () => ({ ...slot, net: 'arm', begins: 900 }))
  await both('/owner/unblock', () => ({ ...slot, net: 'arm', begins: 915, mins: 15 })) // the middle of it
  await add({ date: '2027-01-08', net: 'arm', overs: 10, begins: 910 }) // refused: closed
  await add({ date: '2027-01-08', net: 'arm', overs: 20, begins: 960, name: 'Net' })
  await add({ date: '2027-01-08', net: 'bowl', overs: 10, begins: 970 })
  await both('/owner/block', () => ({ ...slot, begins: 960 })) // refused: two of the nets are in use
  await both('/owner/paid', (side) => ({ ref: refs[0][side], paid: true }))
  await both('/owner/cancel', (side) => ({ ref: refs[2][side] }))
  await both('/owner/cancel', () => ({ ref: 'VF-NONE22' }))
  await add({ date: '2027-01-08', begins: 420, overs: 20 }) // the hour is free again
  for (const path of ['/owner/overview', '/owner/day?date=2027-01-06', '/owner/day?date=2027-01-08', '/owner/day?date=x', '/owner/revenue?year=2027', '/owner/revenue?year=2026', '/owner/revenue?year=x']) await both(path)
  for (const words of ['asha', 'TIGERS', '100%', '43210', '%%', 'x', 'nobody']) await both('/owner/search', () => ({ words }))
  assert.equal(refs.length, 7)
})

test('two tabs booking one hour: one gets it', async () => {
  const game = { date: '2027-01-09', net: 'bowl', begins: 1200, overs: 20, name: 'Two Tabs', phone: '', team: '', players: 2 }
  const answers = await Promise.all([1, 2, 3].map(() => local('/owner/bookings', game))) as { status: unknown }[]
  assert.deepEqual(answers.map((a) => a.status).sort(), [409, 409, 'confirmed'])
})

test('nothing can be read without the password, and a backup opens elsewhere', async () => {
  const file = backup()
  const raw = await file.text()
  assert.ok(!/Asha|98765|Tigers|good password/.test(raw))
  await assert.rejects(restore(file), /already has bookings/)
  const before = await local('/owner/overview')
  put('localStorage', memory()); put('sessionStorage', memory())
  await assert.rejects(restore(new Blob(['{"a":1}'])), /not a backup/)
  await restore(file)
  assert.equal((await local('/owner/overview') as { status: number }).status, 401)
  await local('/owner/login', { password: 'a good password' })
  assert.deepEqual(await local('/owner/overview'), before)
})
