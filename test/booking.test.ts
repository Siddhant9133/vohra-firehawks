import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, test } from 'node:test'
import { createApi } from '../server/api.ts'
import { fileDb } from '../server/db.ts'
import { openStore } from '../server/store.ts'
import { addDays, clock, isFree, mobile, netMinutes, netPrice, startOf, startsFor, timeOf, todayAt, venue, type Range } from '../shared/venue.ts'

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
const good = { date: addDays(today, 1), net: 'arm', begins: 1140, overs: 40, name: 'Test Captain', phone: '+91 98765 43210', team: 'Test XI', players: 12 }

test('dates and clock', () => {
  assert.equal(todayAt(Date.parse('2027-01-05T19:00:00Z')), today) // already the 6th in India
  assert.equal(addDays('2027-02-28', 1), '2027-03-01')
  assert.deepEqual([6, 12, 19, 24].map(clock), ['6 AM', '12 PM', '7 PM', '12 AM'])
  assert.deepEqual(['09876543210', '919876543210', '9198765432', '12345'].map(mobile), ['9876543210', '9876543210', '9198765432', null])
})

test('twenty teams ask for one slot at once: one gets it', async () => {
  const wide = await openStore(fileDb(':memory:'))
  const results = await Promise.all(Array.from({ length: 20 }, async () => wide.book({ date: today, net: 'turf', overs: 0, begins: 1140, mins: 60, name: 'A', phone: '9', team: '', format: 'x', players: 1, amount: 1 })))
  assert.equal(results.filter(Boolean).length, 1)
  const answers = await Promise.all(Array.from({ length: 5 }, (_, i) => post('/bookings', { ...good, phone: `987654321${i}` })))
  assert.deepEqual(answers.map((a) => a.status).sort(), [201, 409, 409, 409, 409])
  const won = answers.find((a) => a.status === 201)!.body
  assert.equal(won.amount, 650)
  assert.match(won.ref, /^VF-[A-Z2-9]{6}$/)
})

test('an overlap books nothing, not even the free part', async () => {
  assert.equal((await post('/bookings', { ...good, begins: 1200, overs: 40 })).status, 409)
  assert.deepEqual((await store.busy(good.date, 1))[good.date].arm, [[1140, 1245]])
})

test('overs become minutes and rupees', () => {
  assert.deepEqual([10, 15, 20, 30, 50].map(netMinutes), [30, 45, 55, 80, 130])
  assert.deepEqual([10, 15, 20, 30].map(netPrice), [200, 275, 350, 500])
  assert.deepEqual([360, 1165, 720, 1440].map(timeOf), ['6 AM', '7:25 PM', '12 PM', '12 AM'])
})

test('start times leave no gap that is too short for ten overs', () => {
  assert.deepEqual(startsFor([[1110, 1165]], 30, 1080).slice(0, 3).map(timeOf), ['6 PM', '7:25 PM', '8 PM'])
  assert.deepEqual(startsFor([[360, 1080], [1120, 1440]], 30), [1080]) // forty minutes: ten are lost, but nothing else fits
  assert.deepEqual(startsFor([[360, 1440]], 30), [])
  // Any day that fills up with bookings from the list has no waste, apart from holes that only one length fits
  let seed = 7
  const dice = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  for (let day = 0; day < 200; day++) {
    const taken: Range[] = []
    for (let i = 0; i < 40; i++) {
      const mins = netMinutes(venue.nets.least + dice(9) * venue.nets.step)
      const starts = startsFor(taken, mins)
      if (!starts.length) continue
      const at = starts[dice(starts.length)]
      assert.ok(at % 5 === 0 && at >= 360 && at + mins <= 1440 && isFree(taken, at, at + mins))
      const before = Math.max(360, ...taken.map(([, end]) => end).filter((end) => end <= at))
      const after = Math.min(1440, ...taken.map(([start]) => start).filter((start) => start >= at + mins))
      const short = (gap: number) => gap > 0 && gap < netMinutes(venue.nets.least)
      if (short(at - before) || short(after - at - mins)) assert.deepEqual(starts.filter((s) => s >= before && s < after), [before])
      taken.push([at, at + mins])
      taken.sort((a, b) => a[0] - b[0])
    }
  }
})

const practice = { date: addDays(today, 4), net: 'arm', overs: 10, begins: 1080, name: 'Net Player', phone: '9222222221', team: '', players: 2 }
test('nets go back to back, each on its own, and never overlap', async () => {
  time += 601_000
  const [first, second, third] = [await post('/bookings', practice), await post('/bookings', { ...practice, overs: 20, begins: 1110 }), await post('/bookings', { ...practice, begins: 1165 })]
  assert.deepEqual([first, second, third].map(({ status, body }) => [status, body.begins, body.mins, body.amount, body.format]), [[201, 1080, 30, 200, 'Net practice'], [201, 1110, 55, 350, 'Net practice'], [201, 1165, 30, 200, 'Net practice']])
  assert.equal((await post('/bookings', { ...practice, begins: 1105, phone: '9222222222' })).status, 409)
  assert.equal((await post('/bookings', { ...practice, net: 'machine', begins: 1105, phone: '9222222222' })).status, 201)
  assert.deepEqual((await store.busy(practice.date, 1))[practice.date], { arm: [[1080, 1195]], machine: [[1105, 1135]], bowl: [] })
  const together = await Promise.all(Array.from({ length: 6 }, (_, i) => post('/bookings', { ...practice, net: 'bowl', begins: 600 + i * 5, phone: `933333333${i}` })))
  assert.deepEqual(together.map((a) => a.status).sort(), [201, 409, 409, 409, 409, 409])
})

test('the owner can close all the nets at once, but only when nobody is on them', async () => {
  time += 601_000
  const date = addDays(today, 6)
  const all = { date, net: 'turf', begins: 1200, mins: 120 } as const
  const booked = await post('/bookings', { ...practice, date, net: 'bowl', begins: 1190, phone: '9444444441' })
  assert.equal(await store.block(all), false)
  await store.cancel(booked.body.ref)
  assert.equal(await store.block(all), true)
  for (const net of venue.nets.ids) assert.equal((await post('/bookings', { ...practice, date, net, begins: 1195, phone: '9444444442' })).status, 409)
  assert.equal((await post('/bookings', { ...practice, date, begins: 1320, phone: '9444444442' })).status, 201) // right after it
})

test('there is no booking for the whole turf', async () => {
  time += 601_000
  const { net: _, ...without } = practice
  for (const old of [{ ...without, begins: 480, overs: 20 }, { ...practice, net: 'turf', begins: 480 }]) assert.deepEqual([(await post('/bookings', old)).status], [400])
})

test('bad overs and bad times are refused', async () => {
  time += 601_000
  const bad: [object, string | undefined][] = [
    [{ overs: 5 }, 'overs'], [{ overs: 12 }, 'overs'], [{ overs: 55 }, 'overs'], [{ overs: '10' }, 'overs'], [{ begins: 1081 }, 'time'], [{ begins: 355 }, 'time'],
    [{ begins: 1415 }, 'time'], [{ begins: undefined }, 'time'], [{ net: 'ps' }, undefined], [{ date: today, begins: 600 }, undefined],
  ]
  for (const [change, field] of bad) {
    const answer = await post('/bookings', { ...practice, begins: 480, ...change })
    assert.ok(answer.status === 400 || answer.status === 409, JSON.stringify(change))
    assert.equal(answer.body.field, field, JSON.stringify(change))
  }
})

test('bad requests are refused', async () => {
  time += 601_000
  const bad: [object, string | undefined][] = [
    [{ date: today, begins: 600 }, undefined], [{ date: '2027-02-30' }, undefined], [{ date: addDays(today, 14) }, undefined],
    [{ begins: 480, phone: '123' }, 'phone'], [{ begins: 480, name: '' }, 'name'], [{ begins: 480, players: 0 }, 'players'], [{ begins: 480, players: 13 }, 'players'],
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
  const { body } = await post('/bookings', { ...good, date, begins: 420, overs: 20, phone: '9000000001' })
  assert.equal((await post('/bookings/find', { ref: body.ref, phone: '9000000002' })).status, 404)
  assert.equal((await post('/bookings/find', { ref: body.ref.toLowerCase(), phone: '9000000001' })).body.canCancel, true)
  assert.equal((await post('/bookings/cancel', { ref: body.ref, phone: '9000000001' })).body.status, 'cancelled')
  assert.deepEqual((await store.busy(date, 1))[date], { arm: [], machine: [], bowl: [] })
  const late = (await post('/bookings', { ...good, date: today, begins: 840, overs: 20, phone: '9000000001' })).body
  assert.equal((await post('/bookings/cancel', { ref: late.ref, phone: '9000000001' })).status, 409)
})

test('public availability holds no personal details', async () => {
  const raw = await (await fetch(`${base}/availability`)).text()
  assert.ok(!raw.includes('Captain') && !raw.includes('98765'))
  assert.equal(Object.keys(JSON.parse(raw).busy).length, 14)
})

test('owner pages need the password', async () => {
  time += 601_000
  assert.equal((await fetch(`${base}/owner/day`)).status, 401)
  assert.equal((await post('/owner/block', { date: today, begins: 1320, mins: 60 })).status, 401)
  assert.equal((await post('/owner/login', { password: 'wrong' })).status, 401)
  const login = await post('/owner/login', { password: 'test-only' })
  assert.match(login.headers.get('set-cookie')!, /HttpOnly; SameSite=Strict/)
  cookie = login.headers.get('set-cookie')!.split(';')[0]
  assert.equal((await post('/owner/block', { date: today, begins: 1320, mins: 60 })).status, 200)
  assert.equal((await post('/bookings', { ...good, date: today, begins: 1320, overs: 20 })).status, 409)
  assert.equal((await post('/owner/unblock', { date: good.date, begins: 1140, mins: 60 })).body.ok, false) // a booking is not a block
  // The dashboard: every booking, whatever its day, and search
  const get = async (path: string, headers = {}) => { const res = await fetch(base + path, { headers }); return { status: res.status, body: await res.json() } }
  assert.equal((await get('/owner/overview')).status, 401)
  assert.equal((await post('/owner/search', { words: 'Test' }, { cookie: '' })).status, 401)
  time += 601_000
  const far = (await post('/bookings', { ...good, date: addDays(today, 9), begins: 1080, overs: 40, name: '100% Zed', phone: '9111122222' })).body
  const { latest, days } = (await get('/owner/overview', { cookie })).body
  assert.equal(latest[0].ref, far.ref)
  assert.deepEqual(days[9], { date: addDays(today, 9), bookings: 1, mins: 105, amount: far.amount, due: far.amount, busy: 105 })
  assert.equal(days[2].bookings, 0) // that one was cancelled
  const search = async (words: string) => (await post('/owner/search', { words })).body.found.map((b: { ref: string }) => b.ref)
  for (const words of ['zed', '100%', '+91 91111 22222', far.ref.toLowerCase()]) assert.deepEqual(await search(words), [far.ref], words)
  assert.deepEqual(await search('%%'), [])
  assert.deepEqual(await search("' OR 1=1 --"), [])
  for (let i = 0; i < 8; i++) await post('/owner/login', { password: 'wrong' })
  assert.equal((await post('/owner/login', { password: 'test-only' })).status, 429)
})
