import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Client } from '@libsql/client'

type Value = string | number | null
export type Statement = [sql: string, ...values: Value[]]
export type Result = { rows: Record<string, unknown>[]; changes: number }
/** Runs the statements in order, all of them or none: when one fails, nothing is kept. */
export type Db = { run(...statements: Statement[]): Promise<Result[]>; close(): void }

const reads = ([sql]: Statement) => /^\s*SELECT/i.test(sql)

/** A file on this computer. */
export function fileDb(file: string): Db {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 4000')
  const one = (statement: Statement): Result => {
    const [sql, ...values] = statement
    if (reads(statement)) return { rows: db.prepare(sql).all(...values), changes: 0 }
    return { rows: [], changes: Number(db.prepare(sql).run(...values).changes) }
  }
  return {
    async run(...statements) {
      if (statements.every(reads)) return statements.map(one)
      db.exec('BEGIN IMMEDIATE')
      try {
        const results = statements.map(one)
        db.exec('COMMIT')
        return results
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    close: () => db.close(),
  }
}

/** A Turso database: SQLite too, but online, for a host that does not keep files. */
export function onlineDb(client: Client): Db {
  return {
    async run(...statements) {
      const results = await client.batch(statements.map(([sql, ...args]) => ({ sql, args })), statements.every(reads) ? 'read' : 'write')
      return results.map(({ rows, columns, rowsAffected }) => ({
        rows: rows.map((row) => Object.fromEntries(columns.map((name, i) => [name, row[i]]))),
        changes: rowsAffected,
      }))
    },
    close: () => client.close(),
  }
}

/** Turso when its address is set, otherwise the file. */
export async function connect(env: NodeJS.ProcessEnv = process.env): Promise<Db> {
  const url = env.TURSO_DATABASE_URL?.trim()
  const authToken = env.TURSO_AUTH_TOKEN?.trim()
  if (url) {
    if (!authToken) throw new Error('TURSO_DATABASE_URL is set, but TURSO_AUTH_TOKEN is empty.')
    const { createClient } = await import('@libsql/client/web')
    return onlineDb(createClient({ url: url.replace(/^libsql:/, 'https:'), authToken }))
  }
  // Render's free plan forgets its files, and every booking in them, each time it restarts
  if (env.RENDER && !env.DATABASE) throw new Error('Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN first, or the bookings would be lost at the next restart.')
  return fileDb(env.DATABASE || 'data/bookings.db')
}
