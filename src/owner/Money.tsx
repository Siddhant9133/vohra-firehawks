import { rupees } from '../../shared/venue'
import { useCount } from './shared'

/** An amount that counts up or down when it changes. A screen reader only hears the real one. */
export function Money({ value }: { value: number }) {
  const shown = useCount(value)
  return <><span aria-hidden="true">{rupees(shown)}</span><span className="sr">{rupees(value)}</span></>
}
