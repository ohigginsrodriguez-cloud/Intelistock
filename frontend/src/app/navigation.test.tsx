import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { business, mockApi, renderApp, session, sessionRoute } from '@/test/harness'

const dashboard = {
  fecha: '2026-12-09',
  hoy: { ventas_total: '0.00', tickets: 0, ticket_promedio: null },
  periodo: { desde: '2026-11-10', hasta: '2026-12-09', ventas_total: '0.00', tickets: 0, serie: [] },
  inventario: { productos_activos: 0, productos_sin_stock: 0, unidades: 0, valor_venta_potencial: '0.00' },
  atencion: [],
}

afterEach(() => vi.unstubAllGlobals())

describe('navegación y guardas', () => {
  it('sin sesión lleva al inicio de sesión', async () => {
    mockApi([sessionRoute(null)])
    const { router } = renderApp('/app/1/ventas')
    expect(await screen.findByRole('heading', { name: 'Iniciar sesión' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
  })

  it('el operador no ve ni puede abrir la gestión del negocio', async () => {
    mockApi([
      sessionRoute(session({ negocios: [business({ rol: 'usuario' })] })),
      { path: /\/tablero$/, respond: dashboard },
    ])
    renderApp('/app/1')
    const nav = await screen.findByRole('navigation', { name: 'Navegación del negocio' })
    expect(within(nav).getByRole('link', { name: 'Ventas' })).toBeInTheDocument()
    expect(within(nav).queryByRole('link', { name: 'Configuración' })).not.toBeInTheDocument()
    expect(within(nav).queryByRole('link', { name: 'Importaciones' })).not.toBeInTheDocument()
  })

  it('el operador recibe «sin permiso» al entrar por URL a configuración', async () => {
    mockApi([sessionRoute(session({ negocios: [business({ rol: 'usuario' })] }))])
    renderApp('/app/1/configuracion/equipo')
    expect(await screen.findByRole('heading', { name: 'No tienes permiso para ver esta sección' })).toBeInTheDocument()
  })

  it('la URL de un negocio ajeno no muestra datos', async () => {
    const calls = mockApi([sessionRoute(session())])
    renderApp('/app/99/ventas')
    expect(await screen.findByRole('heading', { name: 'No tienes acceso a este negocio' })).toBeInTheDocument()
    expect(calls.some((call) => call.path.includes('negocio_id=99'))).toBe(false)
  })

  it('un administrador de negocio no entra a la consola de plataforma', async () => {
    mockApi([sessionRoute(session())])
    renderApp('/admin')
    expect(await screen.findByText(/exclusiva de la administración de IntelliStock/)).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Navegación de la consola' })).not.toBeInTheDocument()
  })

  it('la consola tiene su propia navegación y no depende de un negocio', async () => {
    mockApi([
      sessionRoute(session({ es_admin_plataforma: true, es_superadministrador: true, negocios: [] })),
      {
        path: /^\/plataforma\/resumen$/,
        respond: {
          fecha: '2026-12-09', dias_por_vencer: 15,
          negocios: { total: 3, acceso: { activo: 2, suspendido: 1, vencido: 0 }, proximidad: { sin_vencimiento: 1, normal: 1, por_vencer: 1, vencida: 0 } },
          invitaciones_pendientes: 0, trabajos: { en_curso: 0, fallidos_7_dias: 0, completados_7_dias: 0 }, usuarios_activos: 4,
          revisiones_admin_pendientes: [{ usuario_id: 2, username: 'dueno', es_admin_plataforma: false, decision: 'excluido', criterio: 'excluye_aprovisionados' }],
        },
      },
    ])
    const { router } = renderApp('/')
    expect(await screen.findByRole('navigation', { name: 'Navegación de la consola' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/admin')
    expect(screen.queryByRole('navigation', { name: 'Navegación del negocio' })).not.toBeInTheDocument()
    expect(await screen.findByText('Por vencer')).toBeInTheDocument()
    expect((await screen.findByText('dueno')).closest('li')).toHaveTextContent('quedó sin acceso de plataforma')
  })

  it('la cuenta personal funciona con el negocio suspendido', async () => {
    mockApi([sessionRoute(session({ negocios: [business({ estado_suscripcion: 'suspendido' })] }))])
    renderApp('/app/1/ventas')
    expect(await screen.findByRole('heading', { name: 'El acceso a este negocio está suspendido' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Ventas' })).not.toBeInTheDocument()
  })

  it('una cuenta sin negocios llega a su cuenta, no a una pantalla vacía', async () => {
    mockApi([sessionRoute(session({ negocios: [] }))])
    const { router } = renderApp('/')
    expect(await screen.findByRole('heading', { name: 'Aún no tienes negocios asignados' })).toBeInTheDocument()
    await waitFor(() => expect(router.state.location.pathname).toBe('/cuenta/negocios'))
    expect(screen.getByRole('navigation', { name: 'Secciones de la cuenta' })).toBeInTheDocument()
  })

  it('el menú de perfil sustituye al modal informativo y ofrece cerrar sesión', async () => {
    mockApi([sessionRoute(session()), { path: /\/tablero$/, respond: dashboard }])
    renderApp('/app/1')
    const trigger = await screen.findByRole('button', { name: 'Cuenta de persona' })
    trigger.click()
    const menu = await screen.findByRole('menu', { name: 'Menú de la cuenta' })
    expect(within(menu).getByRole('menuitem', { name: /Cerrar sesión/ })).toBeInTheDocument()
    expect(within(menu).getByRole('menuitem', { name: /Seguridad/ })).toBeInTheDocument()
  })
})
