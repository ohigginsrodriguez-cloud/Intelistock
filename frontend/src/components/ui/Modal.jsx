import { useEffect, useRef } from 'react'
import Icon from './Icon'

export default function Modal({ title, eyebrow, children, onClose, actions }) {
  const cardRef = useRef(null)
  const closeRef = useRef(null)

  useEffect(() => {
    const previouslyFocused = document.activeElement
    const backdrop = cardRef.current?.parentElement
    const root = backdrop?.parentElement
    const backgroundElements = root
      ? [...root.children].filter((element) => element !== backdrop)
      : []
    const previousBackgroundState = backgroundElements.map((element) => ({
      element,
      ariaHidden: element.getAttribute('aria-hidden'),
      inert: element.inert,
    }))
    backgroundElements.forEach((element) => {
      element.setAttribute('aria-hidden', 'true')
      element.inert = true
    })
    closeRef.current?.focus()

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }
      if (event.key !== 'Tab') return

      const focusable = [...cardRef.current.querySelectorAll(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )]
      if (focusable.length === 0) {
        event.preventDefault()
        return
      }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      previousBackgroundState.forEach(({ element, ariaHidden, inert }) => {
        if (ariaHidden === null) element.removeAttribute('aria-hidden')
        else element.setAttribute('aria-hidden', ariaHidden)
        element.inert = inert
      })
      previouslyFocused?.focus()
    }
  }, [onClose])

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section ref={cardRef} className="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div className="modal-accent" />
        <button ref={closeRef} className="modal-close" onClick={onClose} aria-label="Cerrar modal">
          <Icon name="close" />
        </button>
        {eyebrow && <p className="modal-label">{eyebrow}</p>}
        <h2 id="modal-title">{title}</h2>
        <div className="modal-body">{children}</div>
        {actions && <div className="modal-actions">{actions}</div>}
      </section>
    </div>
  )
}
