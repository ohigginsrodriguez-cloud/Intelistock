import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle } from 'lucide-react'

interface Props {
  children: ReactNode
  /** Cambiar la clave (p. ej. la ruta) reinicia la frontera. */
  resetKey?: string
}

interface State {
  error: Error | null
  key?: string
}

/**
 * Un fallo de una pantalla no destruye la aplicación: el usuario conserva la
 * navegación y puede reintentar. No se muestran trazas técnicas.
 */
export class RouteErrorBoundary extends Component<Props, State> {
  override state: State = { error: null, key: this.props.resetKey }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    if (props.resetKey !== state.key) return { error: null, key: props.resetKey }
    return null
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // Sin datos de negocio: solo el tipo de error y la pila de componentes.
    console.error('Error de interfaz', error.name, info.componentStack?.split('\n')[1]?.trim())
  }

  override render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="page">
        <div className="card">
          <div className="state" role="alert">
            <AlertTriangle aria-hidden="true" />
            <h2>Esta sección no se pudo mostrar</h2>
            <p>Tu información está a salvo. Intenta de nuevo; si el problema continúa, recarga la página.</p>
            <div className="row">
              <button type="button" className="btn btn-secondary" onClick={() => this.setState({ error: null })}>
                Reintentar
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => window.location.reload()}>
                Recargar página
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }
}
