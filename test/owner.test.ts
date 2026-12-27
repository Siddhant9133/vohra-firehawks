import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, before, test } from 'node:test'
import { createApi } from '../server/api.ts'
import { fileDb } from '../server/db.ts'
import { openStore } from '../server/store.ts'
import { startOf } from '../shared/venue.ts'

// Wednesday 6 January 2027, 19:10 in India: a game that started at 7 PM is on
const now = startOf('2027-01-06', 19) + 10 * 60_000
const today = '2027-01-06'
const store = await openStore(fileDb(':memory:'))
const server = createServer(createApi({ store, password: 'test-only', now: () => now }))
let base = ''
let cookie = ''
const send = async (path: string, body?: unknown, headers: Record<string, string> = { cookie }) => {
  const res = await fetch(base + path, body === undefined ? { headers } : { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...headers } })
  return { status: res.status, body: await res.json(), headers: res.headers }
}
before(async () => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`
  cookie = (await send('/owner/login', { password: 'test-only' })).headers.get('set-cookie')!.split(';')[0]
})
after(() => server.close())
const walkIn = { date: today, net: 'arm', begins: 1140, overs: 20, name: 'Walk In', phone: '', team: '', players: 8 }

test('the new owner pages need the password', async () => {
  assert.equal((await send('/owner/bookings', walkIn, {})).status, 401)
  assert.equal((await send('/owner/revenue?year=2027', undefined, {})).status, 401)
})

test('the owner books a walk-in for time that has started, without a number', async () => {
  assert.equal((await send('/bookings', { ...walkIn, phone: '9876543210' })).status, 409) // a customer cannot
  const made = await send('/owner/bookings', walkIn)
  assert.equal(made.status, 201)
  assert.deepEqual([made.body.amount, made.body.paid, made.body.source, made.body.phone], [350, 0, 'owner', ''])
  assert.equal((await send('/owner/bookings', walkIn)).body.field, 'time') // nobody gets it twice
  assert.ok((await send('/availability')).body.busy[today].arm.some(([from]: number[]) => from === 1140)) // and the website shows it as taken
  assert.equal((await send('/bookings/find', { ref: made.body.ref, phone: '' })).status, 404) // no number is not a key
})

test('the owner sets the price, whether it is paid, and past days', async () => {
  const day = await send('/owner/bookings', { ...walkIn, date: '2026-12-31', begins: 360, overs: 50, amount: 5000, paid: true })
  assert.deepEqual([day.status, day.body.mins, day.body.amount, day.body.paid], [201, 130, 5000, 1])
  const wrong: [object, string][] = [[{ amount: -1 }, 'amount'], [{ amount: 10.5 }, 'amount'], [{ amount: '900' }, 'amount'], [{ phone: '123' }, 'phone'], [{ name: '' }, 'name'], [{ overs: 11 }, 'overs'], [{ begins: 1441 }, 'time'], [{ date: '2030-01-01' }, 'date'], [{ date: 'x' }, 'date']]
  for (const [change, field] of wrong) {
    const answer = await send('/owner/bookings', { ...walkIn, begins: 1260, overs: 20, ...change })
    assert.deepEqual([answer.status, answer.body.field], [400, field], JSON.stringify(change))
  }
})

test('revenue adds up by day, month and year, without cancelled games', async () => {
  const book = async (date: string, begins: number, overs: number, amount: number, paid: boolean) => (await send('/owner/bookings', { ...walkIn, date, begins, overs, amount, paid })).body
  await book('2027-01-05', 1080, 20, 1000, false)
  await book('2027-01-05', 1200, 40, 3000, true)
  await book('2027-01-20', 1080, 20, 1400, false) // still to be played
  await book('2027-02-02', 1080, 20, 700, true)
  const gone = await book('2027-01-05', 600, 20, 9999, true)
  await send('/owner/cancel', { ref: gone.ref })

  const { sums, unpaid, today: day, minute } = (await send('/owner/overview')).body
  assert.deepEqual([day, minute], [today, 1150])
  assert.deepEqual(sums.today, { bookings: 1, mins: 55, amount: 350, paid: 0 })
  assert.deepEqual(sums.month, { bookings: 4, mins: 270, amount: 5750, paid: 3000 })
  assert.deepEqual(sums.year, { bookings: 5, mins: 325, amount: 6450, paid: 3700 })
  // Owed: yesterday's and the one on now, not the one still to come
  assert.deepEqual([unpaid.count, unpaid.amount, unpaid.list.map((b: { date: string }) => b.date)], [2, 1350, [today, '2027-01-05']])

  const year = (await send('/owner/revenue?year=2027')).body
  assert.deepEqual([year.first, year.last], ['2026', '2027'])
  assert.deepEqual(year.days[0], { date: '2027-01-05', bookings: 2, mins: 160, amount: 4000, paid: 3000 })
  assert.equal(year.days.reduce((n: number, d: { amount: number }) => n + d.amount, 0), sums.year.amount)
  assert.deepEqual((await send('/owner/revenue?year=2026')).body.days.map((d: { amount: number }) => d.amount), [5000])
  assert.equal((await send("/owner/revenue?year=1' OR 1")).status, 400)
})

test('a database from before keeps its bookings', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'vf-'))
  const file = join(folder, 'old.db')
  const old = new DatabaseSync(file)
  old.exec(`CREATE TABLE bookings (ref TEXT PRIMARY KEY, date TEXT NOT NULL, start INTEGER NOT NULL, hours INTEGER NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL, team TEXT NOT NULL,
    format TEXT NOT NULL, players INTEGER NOT NULL, amount INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'confirmed', paid INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL);
    INSERT INTO bookings VALUES ('VF-OLD222','2027-01-01',9,1,'Old','9876543210','','x',2,1000,'confirmed',1,'2026-12-30');
    CREATE TABLE slots (date TEXT NOT NULL, hour INTEGER NOT NULL, ref TEXT REFERENCES bookings(ref), PRIMARY KEY (date, hour));
    INSERT INTO slots VALUES ('2027-01-01',9,'VF-OLD222'), ('2027-01-01',12,NULL)`)
  old.close()
  for (let i = 0; i < 2; i++) { // the second time the column is there already
    const store = await openStore(fileDb(file))
    assert.deepEqual([(await store.find('VF-OLD222'))?.source, (await store.find('VF-OLD222'))?.amount], ['online', 1000])
    const { net, begins, mins } = (await store.find('VF-OLD222'))!
    assert.deepEqual([net, begins, mins], ['turf', 540, 60])
    const nets = (ranges: number[][]) => ({ arm: ranges, machine: ranges, bowl: ranges })
    // The hour that was booked and the one that was closed are still gone. Cancelling frees it, and it does not come back at the next start
    assert.deepEqual((await store.busy('2027-01-01', 1))['2027-01-01'], nets(i ? [[720, 780]] : [[540, 600], [720, 780]]))
    if (!i) await store.cancel('VF-OLD222')
    store.close()
  }
  rmSync(folder, { recursive: true })
})
