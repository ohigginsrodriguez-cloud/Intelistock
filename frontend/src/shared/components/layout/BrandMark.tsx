/** Isotipo de IntelliStock: tres barras de inventario sobre fondo teal. */
export function BrandMark({ className = 'brand-mark' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="7" fill="#087F8C" />
      <rect x="8" y="16" width="4" height="8" rx="1" fill="#fff" />
      <rect x="14" y="11" width="4" height="13" rx="1" fill="#fff" />
      <rect x="20" y="7" width="4" height="17" rx="1" fill="#C69A40" />
    </svg>
  )
}
