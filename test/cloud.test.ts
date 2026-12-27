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

test('nets: the database answers just like the server', async () => {
  const net = { date: addDays(today, 8), net: 'arm', overs: 10, begins: 1080, name: 'Net Player', phone: '9222222221', team: '', players: 2 }
  await both('/bookings', net)
  assert.deepEqual((({ mins, amount }) => [mins, amount])((await both('/bookings', { ...net, overs: 20, begins: 1110 })).data), [55, 350])
  await both('/bookings', { ...net, begins: 1165 })
  await both('/bookings', { ...net, begins: 1160, phone: '9222222222' }) // an overlap
  await both('/bookings', { ...net, net: 'bowl', begins: 1160, phone: '9222222222', format: 'Chess' }) // another net. What they play is known
  await both('/bookings', { ...game, date: net.date, hours: [19], phone: '9222222223' }) // a match needs all of them
  await both('/bookings', { ...game, date: net.date, hours: [21], phone: '9222222223' })
  await both('/bookings', { ...net, net: 'machine', begins: 1290, phone: '9222222223' })
  for (const change of [{ overs: 5 }, { overs: 12 }, { overs: 15 }, { overs: 25 }, { overs: 50 }, { overs: 55 }, { overs: '10' }, { overs: undefined }, { begins: 361 }, { begins: 355 }, { begins: 1415 }, { begins: 1410 }, { begins: '600' }, { begins: undefined }, { net: 'ps' }, { net: 7 }, { net: null }, { date: today, begins: 605 }, { players: 0 }])
    await both('/bookings', { ...net, date: addDays(today, 9), begins: 600, phone: `9${String(visitor).padStart(9, '3')}`, ...change })
  const { busy, taken } = (await both('/availability')).data
  assert.deepEqual(busy[net.date], { arm: [[1080, 1195], [1260, 1320]], machine: [[1260, 1320]], bowl: [[1160, 1190], [1260, 1320]] })
  assert.deepEqual(taken[net.date], [18, 19, 21])
})

test('a database from before keeps its bookings, its closed hours and what was free', async () => {
  const old = new PGlite({ extensions: { pgcrypto } })
  await old.exec(`create schema extensions; create role anon; create role authenticated; create schema turf;
    create table turf.bookings (seq bigint generated always as identity, ref text primary key, date date not null, start int not null, hours int not null, name text not null, phone text not null, team text not null, format text not null,
      players int not null, amount int not null, status text not null default 'confirmed', paid int not null default 0, created text not null, source text not null default 'online');
    create table turf.slots (date date not null, hour int not null, ref text references turf.bookings(ref), constraint one_team_per_hour primary key (date, hour));
    insert into turf.bookings (ref, date, start, hours, name, phone, team, format, players, amount, created) values ('VF-OLD222', '2027-01-08', 19, 2, 'Old', '9876543210', '', 'Friendly match', 12, 3000, '');
    insert into turf.slots values ('2027-01-08', 19, 'VF-OLD222'), ('2027-01-08', 20, 'VF-OLD222'), ('2027-01-08', 9, null);`)
  const busy = async () => (await old.query<{ busy: unknown }>("select turf.busy('2027-01-08', false) as busy")).rows[0].busy
  const nets = (ranges: number[][]) => ({ arm: ranges, machine: ranges, bowl: ranges })
  await old.exec(setupSql())
  assert.deepEqual(await busy(), nets([[540, 600], [1140, 1260]]))
  assert.deepEqual((await old.query('select net, overs, begins, mins from turf.bookings')).rows, [{ net: 'turf', overs: 0, begins: 1140, mins: 120 }])
  await old.query("select turf.cancel('VF-OLD222')")
  await old.exec(setupSql()) // running it again does not bring cancelled hours back
  assert.deepEqual(await busy(), nets([[540, 600]]))
  await old.close()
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
  const slot = { date: addDays(today, 4), begins: 720, mins: 60 }
  await both('/owner/block', slot)
  await both('/owner/block', slot)
  await both('/owner/block', { ...slot, begins: 1440 })
  await both('/owner/block', { begins: 720, mins: 60 })
  await both('/bookings', { ...game, date: slot.date, hours: [11, 12], phone: '9111111111' })
  await both('/owner/block', { ...slot, begins: 780 })
  await both('/owner/unblock', { ...slot, begins: 780 })
  await both('/owner/unblock', { ...slot, begins: 840 })
  await both('/owner/unblock', { date: today, begins: 600, mins: 60 }) // a booking is not a block
  for (const change of [{ net: 'arm' }, { net: 'arm', mins: 25 }, { net: 'ps' }, { mins: 0 }, { mins: 7 }, { begins: 1435, mins: 10 }, { begins: undefined }]) await both('/owner/block', { ...slot, begins: 900, ...change })
  await both('/owner/unblock', { ...slot, net: 'arm', begins: 915, mins: 15 }) // the middle of it
  await both('/owner/bookings', { ...walkIn, net: 'machine', overs: 30, begins: 605, amount: 450 })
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
  for (const sql of ['select * from turf.bookings', 'select * from turf.owner', "select turf.set_password('taken over now')", 'select turf.overview()', 'delete from turf.pieces'])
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
