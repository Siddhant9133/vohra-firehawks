import { cloud } from '../content/cloud'
import { online, showcase } from '../content/site'
import { Refusal } from '../../shared/booking.ts'
import type { Kind } from '../../shared/venue.ts'

export type Booking = {
  ref: string; date: string; net: Kind; overs: number; begins: number; mins: number; name: string; phone: string; team: string
  format: string; players: number; amount: number; status: 'confirmed' | 'cancelled'; paid: number; created: string; canCancel?: boolean; source?: 'online' | 'owner'
}

export class ApiError extends Error {
  status: number
  field?: string
  constructor(status: number, message: string, field?: string) {
    super(message)
    this.status = status
    this.field = field
  }
}

const SESSION = 'vf-owner-session'
/** One function of the database answers everything. See supabase/setup.sql. */
async function callCloud<T>(address: string, given: Record<string, unknown> = {}): Promise<T> {
  const [path, query] = address.split('?')
  const body = { ...Object.fromEntries(new URLSearchParams(query)), ...given }
  let response: Response
  try {
    response = await fetch(`${cloud.url}/rest/v1/rpc/api`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: cloud.key },
      body: JSON.stringify({ path, body, session: path.startsWith('/owner/') ? (localStorage.getItem(SESSION) ?? '') : '' }),
    })
  } catch {
    throw new ApiError(0, 'No connection. Check your internet and try again.')
  }
  const answer = await response.json().catch(() => null)
  if (!response.ok || !answer?.status) throw new ApiError(response.status, 'Something went wrong. Please try again.')
  if (answer.status !== 200) throw new ApiError(answer.status, answer.error, answer.field)
  if (path === '/owner/login') localStorage.setItem(SESSION, answer.data.session)
  if (path === '/owner/logout') localStorage.removeItem(SESSION)
  return answer.data
}

export async function call<T>(path: string, body?: unknown): Promise<T> {
  if (online) return callCloud<T>(path, body as Record<string, unknown>)
  if (showcase) {
    const { device } = await import('./device.ts')
    try {
      return await device(path, body as Record<string, unknown>) as T
    } catch (problem) {
      if (problem instanceof Refusal) throw new ApiError(problem.status, problem.message, problem.field)
      throw problem
    }
  }
  let response: Response
  try {
    response = await fetch(`/api${path}`, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  } catch {
    throw new ApiError(0, 'No connection. Check your internet and try again.')
  }
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) throw new ApiError(response.status, data?.error ?? 'Something went wrong. Please try again.', data?.field)
  return data
}
export const messageOf = (error: unknown) => (error instanceof ApiError ? error.message : 'Something went wrong. Please try again.')
