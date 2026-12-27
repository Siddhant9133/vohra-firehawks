import { readFileSync, writeFileSync } from 'node:fs'
import { formats, venue } from '../shared/venue.ts'

/** Fills the prices and rules of shared/venue.ts into the database setup. */
export const setupSql = () =>
  readFileSync(new URL('../supabase/setup.template.sql', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace('{{RULES}}', () => JSON.stringify({ ...venue, formats }).replaceAll("'", "''"))

if (process.argv[1]?.endsWith('setup-sql.ts')) writeFileSync('supabase/setup.sql', setupSql())
