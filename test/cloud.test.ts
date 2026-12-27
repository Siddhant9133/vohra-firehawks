import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { setupSql } from '../scripts/setup-sql.ts'
import { createApi } from '../server/api.ts'
import { fileDb } from '../server/db.ts'
import { openStore } from '../server/store.ts'
import { addDays, startOf } from '../shared/venue.ts'

// The database of the website on GitHub Pages: a real Postgres, here inside Node, set up like a Supabase project
const db = new PGlite({ extensions: { pgcrypto } })
await db.exec('create schema extensions; create role anon; create role authenticated;')
await db.exec(setupSql())
await db.exec(setupSql()) // twice is safe
await db.query("select turf.set_password('a good password')")
const today = '2027-01-06' // a Wednesday
let now = startOf(today, 10) + 600_000
const setNow = (to: number) => { now = to; return db.exec(`create or replace function turf.now_ms() returns bigint language sql volatile as $$ select ${to}::bigint $$`) }
await setNow(now)

type Answer = { status: number; data?: any; error?: string; field?: string }
/** As a visitor of the website: the anon role, and an address. */
const ask = (path: string, body: unknown = {}, session = '', ip = '203.0.113.9') => db.transaction(async (tx) => {
  await tx.query("select set_config('request.headers', $1, true)", [JSON.stringify({ 'cf-connecting-ip': ip })])
  await tx.exec('set local role anon')
  return (await tx.query<{ api: Answer }>('select public.api($1, $2, $3) as api', [path, body, session])).rows[0].api
})

const server = createServer(createApi({ store: await openStore(fileDb(':memory:')), password: 'a good password', now: () => now, trustProxy: true, ipHeader: 'x-test-ip' }))
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
after(async () => { server.close(); await db.close() })
let cookie = ''
let session = ''
let visitor = 0
const real = async (path: string, body?: Record<string, unknown>): Promise<Answer> => {
  const get = ['/availability', '/owner/day', '/owner/overview', '/owner/revenue'].includes(path)
  const query = get && body ? `?${new URLSearchParams(body as Record<string, string>)}` : ''
  const headers = { cookie, 'x-test-ip': String(visitor) }
  const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api${path}${query}`, get ? { headers } : { method: 'POST', body: JSON.stringify(body ?? {}), headers: { 'Content-Type': 'application/json', ...headers } })
  cookie ||= res.headers.get('set-cookie')?.split(';')[0] ?? ''
  const data = await res.json()
  return res.ok ? { status: 200, data } : { status: res.status, error: data.error, ...(data.field && { field: data.field }) }
}
const refs: [string, string][] = []
const tidy = (value: unknown, side: 0 | 1) => JSON.parse(refs.reduce((all, pair, i) => all.replaceAll(pair[side], `#${i}`), JSON.stringify(value)).replace(/"created":"[^"]*"/g, '"created":""'))
/** Asks the server and the database the same thing. The answers have to be the same. */
async function both(path: string, body?: Record<string, unknown> | ((side: 0 | 1) => Record<string, unknown>)) {
  visitor++
  await setNow(now + 1000)
  await new Promise((r) => setTimeout(r, 2))
  const say = (side: 0 | 1) => (typeof body === 'function' ? body(side) : body)
  const [a, b] = [await real(path, say(0)), await ask(path, say(1), session, `198.51.100.${visitor}`)]
  if (a.data?.ref && b.data?.ref && path.endsWith('/bookings')) refs.push([a.data.ref, b.data.ref])
  assert.deepEqual(tidy(b, 1), tidy(a, 0), `${path} ${JSON.stringify(say(1))}`)
  return b
}
const game = { date: addDays(today, 1), hours: [19, 20], name: 'Test Captain', phone: '+91 98765 43210', team: 'Tigers', players: 12, format: 'Friendly match' }

test('the setup in the repository is up to date with the prices and rules', () => {
  assert.equal(readFileSync(new URL('../supabase/setup.sql', import.meta.url), 'utf8').replace(/\r\n/g, '\n'), setupSql(), 'Run: node scripts/setup-sql.ts')
})

test('customers: the database answers just like the server', async () => {
  await both('/availability')
  assert.equal((await both('/bookings', game)).data.amount, 3000)
  await both('/bookings', { ...game, hours: [20, 21] }) // an overlap books nothing
  assert.deepEqual((await both('/availability')).data.taken[game.date], [19, 20])
  const day = addDays(today, 2)
  for (const change of [
    { date: today, hours: [9] }, { date: today, hours: [10] }, { date: '2027-02-30' }, { date: addDays(today, 14) }, { date: addDays(today, -1) }, { date: 5 }, { date: undefined }, { hours: [8, 10] }, { hours: [23, 24] }, { hours: [5] },
    { hours: [6, 7, 8, 9, 10] }, { hours: [] }, { hours: 'x' }, { hours: ['7'] }, { hours: [7.5] }, { hours: [8, 7] }, { phone: '123' }, { phone: '' }, { phone: undefined }, { name: '' }, { name: ' A ' }, { name: 7 }, { players: 0 }, { players: 41 }, { players: 2.5 }, { players: 'x' }, { format: 'Chess' }, { format: undefined },
  ]) await both('/bookings', { ...game, date: day, hours: [8], ...change })
  await both('/bookings', { ...game, date: addDays(today, 3), hours: [15, 16, 17, 18], name: "  Asha   O'Neil; drop table  ", phone: '09876543211', team: '', players: '7' }) // Saturday, across two prices
  await both('/bookings', { ...game, date: today, hours: [14], phone: '9000000001' })
  for (const body of [(s: 0 | 1) => ({ ref: refs[0][s], phone: '9876543210' }), (s: 0 | 1) => ({ ref: refs[0][s].toLowerCase(), phone: '9876543210' }), (s: 0 | 1) => ({ ref: refs[0][s], phone: '9876543219' }), { ref: 'VF-NONE22', phone: '9876543210' }, {}]) await both('/bookings/find', body)
  await both('/bookings/cancel', (s) => ({ ref: refs[2][s], phone: '9000000001' })) // too late: today at 2 PM
  assert.equal((await both('/bookings/cancel', (s) => ({ ref: refs[0][s], phone: '9876543210' }))).data.status, 'cancelled')
  await both('/bookings/cancel', (s) => ({ ref: refs[0][s], phone: '9876543210' }))
  await both('/bookings', game) // free again
  for (const hour of [6, 7, 8, 9]) await both('/bookings', { ...game, date: addDays(today, 5), hours: [hour] }) // the fourth is one too many
  await both('/availability')
})

test('the owner: the database answers just like the server', async () => {
  await both('/owner/overview')
  assert.equal((await both('/owner/login', { password: 'wrong' })).status, 401)
  await real('/owner/login', { password: 'a good password' })
  session = (await ask('/owner/login', { password: 'a good password' })).data.session
  assert.ok(session.length > 40)
  const walkIn = { ...game, date: today, hours: [10], name: 'Ravi', phone: '', team: '' }
  await both('/owner/bookings', walkIn)
  await both('/owner/bookings', walkIn)
  await both('/owner/bookings', { ...walkIn, date: '2026-12-31', hours: [6, 7, 8, 9, 10, 11], amount: 5000, paid: true })
  await both('/owner/bookings', { ...walkIn, date: '2027-01-02', name: '100% Zed', amount: 0 })
  await both('/owner/bookings', { ...walkIn, date: '2027-01-02', hours: [12], phone: '98765 43210', amount: null })
  for (const change of [{ amount: -1 }, { amount: 1.5 }, { amount: '900' }, { amount: 500_001 }, { phone: '12' }, { name: '' }, { hours: [] }, { hours: [6, 8] }, { date: '2030-01-01' }, { date: 'x' }, { players: 99 }]) await both('/owner/bookings', { ...walkIn, hours: [21], ...change })
  const slot = { date: addDays(today, 4), hour: 12 }
  await both('/owner/block', slot)
  await both('/owner/block', slot)
  await both('/owner/block', { ...slot, hour: 24 })
  await both('/owner/block', { hour: 12 })
  await both('/bookings', { ...game, date: slot.date, hours: [11, 12], phone: '9111111111' })
  await both('/owner/block', { ...slot, hour: 13 })
  await both('/owner/unblock', { ...slot, hour: 13 })
  await both('/owner/unblock', { ...slot, hour: 14 })
  await both('/owner/unblock', { date: today, hour: 10 }) // a booking is not a block
  await both('/owner/paid', (s) => ({ ref: refs[1][s], paid: true }))
  await both('/owner/paid', { ref: 'VF-NONE22', paid: true })
  await both('/owner/cancel', (s) => ({ ref: refs[4][s] }))
  await both('/owner/cancel', { ref: 'VF-NONE22' })
  await setNow(startOf(today, 19))
  for (const date of [today, '2027-01-02', slot.date, game.date, 'x']) await both('/owner/day', { date })
  for (const year of ['2026', '2027', '2025', 'x']) await both('/owner/revenue', { year })
  for (const words of ['captain', 'TIGERS', '100%', '43210', '%%', '__', '\\\\', "o'neil", 'x', '']) await both('/owner/search', { words })
  await both('/owner/overview')
  await both('/owner/nothing')
})

test('visitors get no names, no tables and no second door', async () => {
  const open = JSON.stringify(await ask('/availability'))
  assert.ok(!/Captain|98765|Ravi/.test(open))
  for (const path of ['/owner/overview', '/owner/day', '/owner/search', '/owner/bookings', '/owner/paid', '/owner/cancel', '/owner/block']) for (const key of ['', 'x', "' or 1=1 --"]) assert.equal((await ask(path, {}, key)).status, 401, path)
  for (const sql of ['select * from turf.bookings', 'select * from turf.owner', "select turf.set_password('taken over now')", 'select turf.overview()', 'delete from turf.slots'])
    for (const role of ['anon', 'authenticated']) await assert.rejects(db.transaction(async (tx) => { await tx.exec(`set local role ${role}`); await tx.query(sql) }), /permission denied/, sql)
  assert.ok(!JSON.stringify((await db.query('select * from turf.owner')).rows).includes('a good password'))
})

test('limits: guessing stops, but only for the one who guesses', async () => {
  for (let i = 0; i < 8; i++) assert.equal((await ask('/owner/login', { password: `guess ${i}` }, '', '192.0.2.1')).status, 401)
  assert.equal((await ask('/owner/login', { password: 'a good password' }, '', '192.0.2.1')).status, 429)
  assert.equal((await ask('/owner/login', { password: 'a good password' }, '', '192.0.2.2')).status, 200)
  await setNow(now + 601_000)
  assert.equal((await ask('/owner/login', { password: 'a good password' }, '', '192.0.2.1')).status, 200)
})

test('a sign-in ends: by signing out, after twelve hours, and with a new password', async () => {
  const enter = async (password = 'a good password') => (await ask('/owner/login', { password }, '', `192.0.2.${10 + ++visitor}`)).data.session as string
  let key = await enter()
  assert.equal((await ask('/owner/overview', {}, key)).status, 200)
  await ask('/owner/logout', {}, key)
  assert.equal((await ask('/owner/overview', {}, key)).status, 401)
  key = await enter()
  await setNow(now + 12 * 3600_000 + 1)
  assert.equal((await ask('/owner/overview', {}, key)).status, 401)
  key = await enter()
  await db.query("select turf.set_password('another password')")
  assert.equal((await ask('/owner/overview', {}, key)).status, 401)
  assert.ok(await enter('another password'))
  await assert.rejects(db.query("select turf.set_password('short')"), /at least 10/)
})
