import {
  useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode,
} from 'react'
import { Link } from 'react-router'

export interface MenuItem {
  key: string
  label: ReactNode
  icon?: ReactNode
  onSelect?: () => void
  to?: string
  danger?: boolean
  disabled?: boolean
  separatorBefore?: boolean
}

export interface MenuProps {
  /** Renderiza el botón disparador con los atributos ARIA necesarios. */
  trigger: (props: {
    'aria-haspopup': 'menu'
    'aria-expanded': boolean
    'aria-controls': string
    onClick: () => void
    onKeyDown: (event: KeyboardEvent) => void
    ref: React.RefObject<HTMLButtonElement | null>
  }) => ReactNode
  items: MenuItem[]
  heading?: ReactNode
  align?: 'left' | 'right'
  placement?: 'down' | 'up'
  label: string
}

/** Menú desplegable con navegación por flechas, Escape y cierre al salir. */
export function Menu({ trigger, items, heading, align = 'right', placement = 'down', label }: MenuProps) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const focusItem = (index: number) => {
    const nodes = listRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])')
    if (!nodes?.length) return
    const next = (index + nodes.length) % nodes.length
    nodes[next]?.focus()
  }

  useEffect(() => {
    if (!open) return undefined
    focusItem(0)
    const onPointer = (event: MouseEvent) => {
      if (!listRef.current?.contains(event.target as Node) && !triggerRef.current?.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onPointer)
    return () => document.removeEventListener('mousedown', onPointer)
  }, [open])

  const close = (restore = true) => {
    setOpen(false)
    if (restore) triggerRef.current?.focus()
  }

  const onListKeyDown = (event: KeyboardEvent) => {
    const nodes = [...(listRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? [])]
    const current = nodes.indexOf(document.activeElement as HTMLElement)
    if (event.key === 'ArrowDown') { event.preventDefault(); focusItem(current + 1) }
    else if (event.key === 'ArrowUp') { event.preventDefault(); focusItem(current - 1) }
    else if (event.key === 'Home') { event.preventDefault(); focusItem(0) }
    else if (event.key === 'End') { event.preventDefault(); focusItem(nodes.length - 1) }
    else if (event.key === 'Escape') { event.preventDefault(); close() }
    else if (event.key === 'Tab') { setOpen(false) }
  }

  return (
    <div className="menu">
      {trigger({
        'aria-haspopup': 'menu',
        'aria-expanded': open,
        'aria-controls': id,
        onClick: () => setOpen((value) => !value),
        onKeyDown: (event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setOpen(true)
          }
        },
        ref: triggerRef,
      })}
      {open && (
        <div
          ref={listRef}
          id={id}
          role="menu"
          aria-label={label}
          className={['menu-list', align === 'left' && 'align-left', placement === 'up' && 'open-up'].filter(Boolean).join(' ')}
          onKeyDown={onListKeyDown}
        >
          {heading && <div className="menu-heading">{heading}</div>}
          {items.map((item) => (
            <div key={item.key} role="none">
              {item.separatorBefore && <div className="menu-separator" role="separator" />}
              {item.to && !item.disabled ? (
                <Link
                  role="menuitem"
                  tabIndex={-1}
                  to={item.to}
                  className={`menu-item${item.danger ? ' is-danger' : ''}`}
                  onClick={() => close(false)}
                >
                  {item.icon}
                  {item.label}
                </Link>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  aria-disabled={item.disabled || undefined}
                  className={`menu-item${item.danger ? ' is-danger' : ''}`}
                  onClick={() => {
                    if (item.disabled) return
                    close()
                    item.onSelect?.()
                  }}
                >
                  {item.icon}
                  {item.label}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
