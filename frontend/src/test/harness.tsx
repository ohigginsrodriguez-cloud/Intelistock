import { render } from '@testing-library/react'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { vi } from 'vitest'
import { AppProviders, createQueryClient } from '@/app/App'
import { routes } from '@/app/router'
import type { Session, SessionBusiness } from '@/shared/api/types'

export type Handler = (request: { method: string; url: URL; body: unknown; headers: Headers }) => unknown

export interface MockRoute {
  method?: string
  path: RegExp
  status?: number
  respond: Handler | unknown
  headers?: Record<string, string>
}

export interface Call {
  method: string
  path: string
  body: unknown
  headers: Headers
}

/** Sustituye fetch por un enrutador de respuestas y registra cada llamada. */
export function mockApi(mockRoutes: MockRoute[]): Call[] {
  const calls: Call[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost')
    const path = url.pathname.replace(/^\/api/, '')
    const method = init?.method ?? 'GET'
    const headers = new Headers(init?.headers)
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body
    calls.push({ method, path: `${path}${url.search}`, body, headers })
    const route = mockRoutes.find((item) => (item.method ?? 'GET') === method && item.path.test(path))
    if (!route) return new Response(JSON.stringify({ detail: `Sin simulación: ${method} ${path}` }), { status: 404 })
    if (route.respond instanceof Error) throw route.respond
    // Un manejador puede devolver una promesa para simular respuestas lentas o desordenadas.
    const payload: unknown = typeof route.respond === 'function'
      ? await (route.respond as Handler)({ method, url, body, headers })
      : route.respond
    return new Response(route.status === 204 ? null : JSON.stringify(payload), {
      status: route.status ?? 200,
      headers: { 'Content-Type': 'application/json', ...route.headers },
    })
  }))
  return calls
}

export function business(overrides: Partial<SessionBusiness> = {}): SessionBusiness {
  return {
    negocio_id: 1, nombre: 'Abarrotes La Esquina', rol: 'administrador',
    estado_suscripcion: 'activo', suscripcion_vence_el: null, ...overrides,
  }
}

export function session(overrides: Partial<Session> = {}): Session {
  return {
    usuario: { usuario_id: 7, username: 'persona' },
    es_admin_plataforma: false,
    es_superadministrador: false,
    negocios: [business()],
    csrf_token: 'csrf-prueba',
    ...overrides,
  }
}

export function sessionRoute(value: Session | null): MockRoute {
  return value
    ? { path: /^\/auth\/session$/, respond: value }
    : { path: /^\/auth\/session$/, status: 401, respond: { detail: 'Inicia sesión para continuar' } }
}

export function renderApp(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  const client = createQueryClient()
  const view = render(
    <AppProviders client={client}>
      <RouterProvider router={router} />
    </AppProviders>,
  )
  return { router, client, ...view }
}
