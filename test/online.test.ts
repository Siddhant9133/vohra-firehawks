import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { createClient } from '@libsql/client'
import { createApi } from '../server/api.ts'
import { connect, onlineDb } from '../server/db.ts'
import { openStore } from '../server/store.ts'
import { addDays, startOf } from '../shared/venue.ts'

// Turso's own client, on a file instead of over the internet
const today = '2027-01-06'
const now = startOf(today, 10)
const folder = mkdtempSync(join(tmpdir(), 'vf-online-'))
const store = await openStore(onlineDb(createClient({ url: `file:${join(folder, 'a.db').replaceAll('\\', '/')}` })))
const servers: ReturnType<typeof createServer>[] = []
after(() => {
  for (const server of servers) server.close()
  store.close()
  try { rmSync(folder, { recursive: true, maxRetries: 5 }) } catch {} // Windows can hold the file a little longer
})
/** A server on the same database, as after a restart. */
async function start(password = 'test-only') {
  const server = createServer(createApi({ store, password, now: () => now, trustProxy: true, ipHeader: 'cf-connecting-ip' }))
  servers.push(server)
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  return async (path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api${path}`, body === undefined ? { headers } : { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...headers } })
    return { status: res.status, body: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '' }
  }
}
const date = addDays(today, 1)
const game = { date, net: 'arm', begins: 1140, overs: 40, name: 'Test Captain', phone: '9876543210', team: '', players: 12 }

test('online: one team gets the slot, and an overlap leaves nothing behind', async () => {
  const send = await start()
  const answers = await Promise.all(Array.from({ length: 6 }, (_, i) => send('/bookings', { ...game, phone: `987654321${i}` })))
  assert.deepEqual(answers.map((a) => a.status).sort(), [201, 409, 409, 409, 409, 409])
  assert.equal(await store.book({ date, net: 'turf', overs: 0, begins: 1080, mins: 120, name: 'B', phone: '9', team: '', format: 'x', players: 1, amount: 1 }), null)
  assert.deepEqual((await store.busy(date, 1))[date], { arm: [[1140, 1245]], machine: [], bowl: [] })
  assert.equal((await store.day(date)).bookings.length, 1)
})

test('online: the owner page works, sees a change at once, and survives a restart', async () => {
  let send = await start()
  const { cookie } = await send('/owner/login', { password: 'test-only' })
  const overview = async () => (await send('/owner/overview', undefined, { cookie })).body
  assert.equal((await overview()).sums.month.amount, 650)
  const made = await send('/owner/bookings', { ...game, date: today, begins: 540, overs: 20, phone: '', amount: 900 }, { cookie })
  assert.equal(made.status, 201)
  assert.deepEqual([(await overview()).sums.month.amount, (await overview()).unpaid.amount], [1550, 900])
  assert.equal((await send('/owner/paid', { ref: made.body.ref, paid: true }, { cookie })).body.ok, true)
  assert.equal((await overview()).unpaid.count, 0)
  assert.equal((await send('/owner/search', { words: 'captain' }, { cookie })).body.found.length, 2)
  assert.equal((await send('/owner/revenue?year=2027', undefined, { cookie })).body.days.length, 2)
  assert.equal((await send('/owner/block', { date, begins: 360, mins: 60 }, { cookie })).status, 200)
  assert.equal((await send('/owner/block', { date, begins: 360, mins: 60 }, { cookie })).status, 409)
  assert.equal((await send('/owner/unblock', { date, begins: 360, mins: 60 }, { cookie })).body.ok, true)
  await send('/owner/cancel', { ref: made.body.ref }, { cookie })
  assert.equal((await overview()).sums.month.amount, 650)

  assert.equal((await (await start('another password'))('/owner/overview', undefined, { cookie })).status, 401)
  send = await start()
  assert.equal((await send('/owner/overview', undefined, { cookie })).status, 200)
  await send('/owner/logout', {}, { cookie })
  assert.equal((await send('/owner/overview', undefined, { cookie })).status, 401)
  assert.equal((await (await start())('/owner/overview', undefined, { cookie })).status, 401)
})

test('many bookings at once do not get one number past its limit', async () => {
  const send = await start()
  const answers = await Promise.all(Array.from({ length: 10 }, (_, i) => send('/bookings', { ...game, date: addDays(today, 3), begins: 480 + i * 60, overs: 20, phone: '9000000009' })))
  const { venue } = await import('../shared/venue.ts')
  assert.equal(answers.filter((a) => a.status === 201).length, venue.maxPerPhone)
})

test('wrong passwords from one visitor do not lock out another', async () => {
  const send = await start()
  for (let i = 0; i < 9; i++) await send('/owner/login', { password: 'wrong' }, { 'cf-connecting-ip': '203.0.113.1' })
  assert.equal((await send('/owner/login', { password: 'test-only' }, { 'cf-connecting-ip': '203.0.113.1' })).status, 429)
  assert.equal((await send('/owner/login', { password: 'test-only' }, { 'cf-connecting-ip': '203.0.113.2' })).status, 200)
})

test('a host that forgets files is refused without the online database', async () => {
  await assert.rejects(connect({ RENDER: 'true' }), /TURSO_DATABASE_URL/)
  await assert.rejects(connect({ RENDER: 'true', TURSO_DATABASE_URL: 'libsql://x.turso.io' }), /TURSO_AUTH_TOKEN/)
})
