import { useId, type InputHTMLAttributes } from 'react'

type Props = InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string; hint?: string; optional?: boolean }

export function Field({ label, error, hint, optional, ...input }: Props) {
  const id = useId()
  return (
    <div className="field" data-wrong={error ? '' : undefined}>
      <label htmlFor={id}>{label}{optional && <span> (optional)</span>}</label>
      <input id={id} aria-invalid={error ? true : undefined} aria-describedby={error || hint ? `${id}-note` : undefined} {...input} />
      {(error || hint) && <p id={`${id}-note`} role={error ? 'alert' : undefined}>{error || hint}</p>}
    </div>
  )
}
