import { useEffect, useRef, useState } from 'react'
import { Brand } from './Mark'

const links = [['turf', 'The turf'], ['lounge', 'PS lounge'], ['nets', 'The nets'], ['play', 'Plan your overs'], ['know', 'Prices'], ['visit', 'Find us']]

export function Nav() {
  const [solid, setSolid] = useState(false)
  const [open, setOpen] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const onScroll = () => setSolid(scrollY > 40)
    onScroll()
    addEventListener('scroll', onScroll, { passive: true })
    return () => removeEventListener('scroll', onScroll)
  }, [])
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      toggle.current?.focus()
    }
    const wide = matchMedia('(min-width: 900px)')
    const close = () => setOpen(false)
    addEventListener('keydown', onKey)
    wide.addEventListener('change', close)
    return () => {
      removeEventListener('keydown', onKey)
      wide.removeEventListener('change', close)
    }
  }, [open])

  return (
    <header className="nav" data-solid={solid || open || undefined} data-open={open || undefined}>
      {open && <div className="nav-scrim" onClick={() => setOpen(false)} />}
      <nav className="nav-bar" aria-label="Main">
        <a className="nav-home" href="#top" aria-label="Vohra Firehawks, back to top" onClick={() => setOpen(false)}><Brand /></a>
        <ul id="menu" className="nav-links">
          {links.map(([id, label]) => (
            <li key={id}><a href={`#${id}`} onClick={() => setOpen(false)}>{label}</a></li>
          ))}
        </ul>
        <a className="button small" href="#book" onClick={() => setOpen(false)}>Book a slot</a>
        <button ref={toggle} type="button" className="nav-toggle" aria-expanded={open} aria-controls="menu" aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen(!open)}>
          <span /><span />
        </button>
      </nav>
    </header>
  )
}
