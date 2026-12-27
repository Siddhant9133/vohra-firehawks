import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, test } from 'node:test'
import { createApi } from '../server/api.ts'
import { fileDb } from '../server/db.ts'
import { openStore } from '../server/store.ts'
import { addDays, clock, mobile, priceOf, startOf, todayAt } from '../shared/venue.ts'

// Wednesday 6 January 2027, 10:30 in India
let time = startOf('2027-01-06', 10) + 30 * 60_000
const today = '2027-01-06'
const store = await openStore(fileDb(':memory:'))
const server = createServer(createApi({ store, password: 'test-only', now: () => time }))
let base = ''
let cookie = ''
before(async () => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`
})
after(() => server.close())

const post = async (path: string, body: unknown, headers = {}) => {
  // A limit counts ten minutes: step past it without changing the hour that matters
  const res = await fetch(base + path, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', cookie, ...headers } })
  return { status: res.status, body: await res.json(), headers: res.headers }
}
const good = { date: addDays(today, 1), hours: [19, 20], name: 'Test Captain', phone: '+91 98765 43210', team: 'Test XI', players: 12, format: 'Friendly match' }

test('dates, clock and prices', () => {
  assert.equal(todayAt(Date.parse('2027-01-05T19:00:00Z')), today) // already the 6th in India
  assert.equal(addDays('2027-02-28', 1), '2027-03-01')
  assert.deepEqual([6, 12, 19, 24].map(clock), ['6 AM', '12 PM', '7 PM', '12 AM'])
  assert.deepEqual([priceOf('2027-01-08', 16), priceOf('2027-01-08', 17), priceOf('2027-01-09', 6), priceOf('2027-01-10', 23)], [1000, 1500, 1200, 1800])
  assert.deepEqual(['09876543210', '919876543210', '9198765432', '12345'].map(mobile), ['9876543210', '9876543210', '9198765432', null])
})

test('twenty teams ask for one slot at once: one gets it', async () => {
  const wide = await openStore(fileDb(':memory:'))
  const results = await Promise.all(Array.from({ length: 20 }, async () => wide.book({ date: today, start: 19, hours: 1, name: 'A', phone: '9', team: '', format: 'x', players: 1, amount: 1 })))
  assert.equal(results.filter(Boolean).length, 1)
  const answers = await Promise.all(Array.from({ length: 5 }, (_, i) => post('/bookings', { ...good, phone: `987654321${i}` })))
  assert.deepEqual(answers.map((a) => a.status).sort(), [201, 409, 409, 409, 409])
  const won = answers.find((a) => a.status === 201)!.body
  assert.equal(won.amount, 3000)
  assert.match(won.ref, /^VF-[A-Z2-9]{6}$/)
})

test('an overlap books nothing, not even the free hour', async () => {
  assert.equal((await post('/bookings', { ...good, hours: [20, 21] })).status, 409)
  assert.ok(!(await store.taken(good.date, 1))[good.date].includes(21))
})

test('bad requests are refused', async () => {
  time += 601_000
  const bad: [object, string | undefined][] = [
    [{ date: today, hours: [10] }, undefined], [{ date: '2027-02-30' }, undefined], [{ date: addDays(today, 14) }, undefined],
    [{ hours: [8, 10] }, undefined], [{ hours: [23, 24] }, undefined], [{ hours: [6, 7, 8, 9, 10] }, undefined],
    [{ hours: [8], phone: '123' }, 'phone'], [{ hours: [8], name: '' }, 'name'], [{ hours: [8], players: 0 }, 'players'],
  ]
  for (const [change, field] of bad) {
    const answer = await post('/bookings', { ...good, ...change })
    assert.ok(answer.status === 400 || answer.status === 409, JSON.stringify(change))
    assert.equal(answer.body.field, field)
  }
  assert.equal((await post('/bookings', good, { 'Content-Type': 'text/plain' })).status, 415)
})

test('a player finds and cancels a booking, and the slot is free again', async () => {
  time += 601_000
  const date = addDays(today, 2)
  const { body } = await post('/bookings', { ...good, date, hours: [7], phone: '9000000001' })
  assert.equal((await post('/bookings/find', { ref: body.ref, phone: '9000000002' })).status, 404)
  assert.equal((await post('/bookings/find', { ref: body.ref.toLowerCase(), phone: '9000000001' })).body.canCancel, true)
  assert.equal((await post('/bookings/cancel', { ref: body.ref, phone: '9000000001' })).body.status, 'cancelled')
  assert.deepEqual((await store.taken(date, 1))[date], [])
  const late = (await post('/bookings', { ...good, date: today, hours: [14], phone: '9000000001' })).body
  assert.equal((await post('/bookings/cancel', { ref: late.ref, phone: '9000000001' })).status, 409)
})

test('public availability holds no personal details', async () => {
  const raw = await (await fetch(`${base}/availability`)).text()
  assert.ok(!raw.includes('Captain') && !raw.includes('98765'))
  assert.equal(Object.keys(JSON.parse(raw).taken).length, 14)
})

test('owner pages need the password', async () => {
  time += 601_000
  assert.equal((await fetch(`${base}/owner/day`)).status, 401)
  assert.equal((await post('/owner/block', { date: today, hour: 22 })).status, 401)
  assert.equal((await post('/owner/login', { password: 'wrong' })).status, 401)
  const login = await post('/owner/login', { password: 'test-only' })
  assert.match(login.headers.get('set-cookie')!, /HttpOnly; SameSite=Strict/)
  cookie = login.headers.get('set-cookie')!.split(';')[0]
  assert.equal((await post('/owner/block', { date: today, hour: 22 })).status, 200)
  assert.equal((await post('/bookings', { ...good, date: today, hours: [22] })).status, 409)
  assert.equal((await post('/owner/unblock', { date: good.date, hour: 19 })).body.ok, false) // a booking is not a block
  // The dashboard: every booking, whatever its day, and search
  const get = async (path: string, headers = {}) => { const res = await fetch(base + path, { headers }); return { status: res.status, body: await res.json() } }
  assert.equal((await get('/owner/overview')).status, 401)
  assert.equal((await post('/owner/search', { words: 'Test' }, { cookie: '' })).status, 401)
  time += 601_000
  const far = (await post('/bookings', { ...good, date: addDays(today, 9), hours: [18, 19], name: '100% Zed', phone: '9111122222' })).body
  const { latest, days } = (await get('/owner/overview', { cookie })).body
  assert.equal(latest[0].ref, far.ref)
  assert.deepEqual(days[9], { date: addDays(today, 9), bookings: 1, hours: 2, amount: far.amount, due: far.amount, closed: 0 })
  assert.equal(days[2].bookings, 0) // that one was cancelled
  const search = async (words: string) => (await post('/owner/search', { words })).body.found.map((b: { ref: string }) => b.ref)
  for (const words of ['zed', '100%', '+91 91111 22222', far.ref.toLowerCase()]) assert.deepEqual(await search(words), [far.ref], words)
  assert.deepEqual(await search('%%'), [])
  assert.deepEqual(await search("' OR 1=1 --"), [])
  for (let i = 0; i < 8; i++) await post('/owner/login', { password: 'wrong' })
  assert.equal((await post('/owner/login', { password: 'test-only' })).status, 429)
})
