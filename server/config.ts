import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync } from 'node:fs'

if (existsSync('.env')) process.loadEnvFile('.env')

/** The password of the owner page. Without one, a random password is made and kept in .env. */
export function ownerPassword() {
  if (process.env.RENDER && (process.env.OWNER_PASSWORD?.length ?? 0) < 12) throw new Error('OWNER_PASSWORD needs at least 12 characters: anybody can reach the owner page here.')
  if (!process.env.OWNER_PASSWORD) {
    process.env.OWNER_PASSWORD = randomBytes(9).toString('base64url')
    appendFileSync('.env', `\nOWNER_PASSWORD=${process.env.OWNER_PASSWORD}\n`)
    console.log('Made an owner password. It is in the .env file of this project.')
  }
  return process.env.OWNER_PASSWORD
}
