import type { ReactNode } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { BrandMark } from '@/shared/components/layout/BrandMark'

/** Layout de acceso: sin navegación de la aplicación. */
export function AuthScreen({ children }: { children: ReactNode }) {
  return (
    <div className="auth-screen">
      <aside className="auth-aside" aria-hidden="true">
        <div className="sidebar-brand" style={{ padding: 0 }}><BrandMark /> IntelliStock</div>
        <div>
          <h1>Ventas, inventario y estimaciones de tu negocio en un solo lugar.</h1>
          <p>Registra cada venta, conoce tus existencias y anticipa cuánto podrías vender.</p>
          <ul>
            <li><CheckCircle2 /> Existencias que se actualizan con cada venta</li>
            <li><CheckCircle2 /> Historial y exportaciones listos para revisar</li>
            <li><CheckCircle2 /> Estimaciones explicadas con tus propios datos</li>
          </ul>
        </div>
        <small>Cada negocio ve únicamente su propia información.</small>
      </aside>
      <main className="auth-panel" id="contenido">
        <div className="auth-card">{children}</div>
      </main>
    </div>
  )
}
