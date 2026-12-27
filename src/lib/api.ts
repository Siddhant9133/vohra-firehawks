import { Refusal } from '../../shared/booking.ts'

export type Booking = {
  ref: string; date: string; start: number; hours: number; name: string; phone: string; team: string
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

export async function call<T>(path: string, body?: unknown): Promise<T> {
  if (import.meta.env.VITE_SHOWCASE === '1') {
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
