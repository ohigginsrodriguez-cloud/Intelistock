/**
 * Comportamientos cubiertos por la suite anterior a la refactorización que
 * siguen existiendo (ver docs/refactoring/TEST_COVERAGE.md).
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setCsrfToken } from '@/shared/api/client'
import type { PlatformBusinessDetail, Product } from '@/shared/api/types'
import { mockApi, renderApp, session, sessionRoute } from '@/test/harness'

afterEach(() => {
  vi.unstubAllGlobals()
  setCsrfToken(null)
})

const producto = (overrides: Partial<Product> = {}): Product => ({
  producto_id: 1, negocio_id: 1, categoria_id: null, nombre: 'Café molido', sku: 'CAF-1',
  precio_unitario: '68.50', stock_actual: 10, activo: true, dado_baja_en: null, dado_baja_por: null, motivo_baja: null,
  ...overrides,
})

describe('activación por invitación', () => {
  it('valida el código en la ruta, sin CSRF de una sesión anterior, y precarga el negocio', async () => {
    setCsrfToken('csrf-de-otra-sesion')
    const token = 'abc/def+ghi-123456789'
    const calls = mockApi([
      sessionRoute(null),
      { path: /^\/auth\/invitaciones\/[^/]+$/, respond: { nombre_negocio_sugerido: 'Papelería Sol', expira_en: '2026-12-20T00:00:00Z' } },
      { method: 'POST', path: /^\/auth\/invitaciones\/activar$/, respond: session() },
    ])
    renderApp(`/activar?invite=${encodeURIComponent(token)}`)
    expect(await screen.findByText(/Válida hasta/)).toBeInTheDocument()
    expect(calls.some((call) => call.path === `/auth/invitaciones/${encodeURIComponent(token)}`)).toBe(true)
    expect(screen.getByRole('textbox', { name: /Nombre del negocio/ })).toHaveAttribute('placeholder', 'Papelería Sol')

    const user = userEvent.setup()
    await user.type(screen.getByRole('textbox', { name: /Usuario/ }), 'duena')
    await user.type(screen.getByLabelText(/^Contraseña/), 'frase-larga-segura')
    await user.type(screen.getByLabelText(/Confirma la contraseña/), 'frase-larga-segura')
    await user.click(screen.getByRole('button', { name: 'Activar y entrar' }))
    await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true))
    const post = calls.find((call) => call.method === 'POST')
    expect(post?.headers.get('X-CSRF-Token')).toBeNull()
    expect(post?.body).toMatchObject({ nombre_negocio: 'Papelería Sol', username: 'duena' })
  })

  it('explica una invitación inválida o vencida y no permite activar', async () => {
    mockApi([
      sessionRoute(null),
      { path: /^\/auth\/invitaciones\/[^/]+$/, status: 404, respond: { detail: 'La invitación no es válida o ya expiró' } },
    ])
    renderApp('/activar?invite=codigo-que-no-existe-0001')
    expect(await screen.findByText('La invitación no es válida o ya expiró')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Activar y entrar' })).toBeDisabled()
  })
})

describe('cambio de contraseña', () => {
  const sessionsRoute = { path: /^\/auth\/sesiones$/, respond: { activas: 1, otras: 0, actual: { creada_en: null, expira: '2026-12-11T00:00:00Z' } } }

  it('no envía contraseñas que no coinciden', async () => {
    const calls = mockApi([sessionRoute(session()), sessionsRoute])
    renderApp('/cuenta/seguridad')
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText(/Contraseña actual/), 'actual-segura-123')
    await user.type(screen.getByLabelText(/^Nueva contraseña/), 'nueva-frase-segura')
    await user.type(screen.getByLabelText(/Confirma la nueva contraseña/), 'otra-frase-distinta')
    await user.click(screen.getByRole('button', { name: 'Actualizar contraseña' }))
    expect(await screen.findByText(/no coinciden/)).toBeInTheDocument()
    expect(calls.some((call) => call.path === '/auth/change-password')).toBe(false)
  })

  it('un error del servidor conserva lo escrito; el éxito limpia los campos', async () => {
    let intento = 0
    const calls = mockApi([
      sessionRoute(session()), sessionsRoute,
      {
        method: 'POST', path: /^\/auth\/change-password$/,
        status: 200,
        respond: () => {
          intento += 1
          if (intento === 1) throw new TypeError('fetch failed')
          return { mensaje: 'Contraseña actualizada' }
        },
      },
    ])
    renderApp('/cuenta/seguridad')
    const user = userEvent.setup()
    const actual = await screen.findByLabelText(/Contraseña actual/)
    await user.type(actual, 'actual-segura-123')
    await user.type(screen.getByLabelText(/^Nueva contraseña/), 'nueva-frase-segura')
    await user.type(screen.getByLabelText(/Confirma la nueva contraseña/), 'nueva-frase-segura')
    await user.click(screen.getByRole('button', { name: 'Actualizar contraseña' }))
    await screen.findByRole('alert')
    expect(actual).toHaveValue('actual-segura-123')
    await user.click(screen.getByRole('button', { name: 'Actualizar contraseña' }))
    await waitFor(() => expect(actual).toHaveValue(''))
    const post = calls.filter((call) => call.path === '/auth/change-password').at(-1)
    expect(post?.body).toEqual({
      current_password: 'actual-segura-123', new_password: 'nueva-frase-segura', new_password_confirmation: 'nueva-frase-segura',
    })
  })
})

describe('inventario', () => {
  const lista = (items: Product[]) => ({ path: /^\/productos\/$/, respond: items, headers: { 'X-Total-Count': String(items.length) } })

  async function abrirAccion(nombre: string, accion: string) {
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: `Acciones de ${nombre}` }))
    await user.click(await screen.findByRole('menuitem', { name: accion }))
    return user
  }

  it('no ofrece registrar entradas de productos dados de baja', async () => {
    mockApi([sessionRoute(session()), lista([producto({ activo: false, dado_baja_en: '2026-12-01T00:00:00Z' })])])
    renderApp('/app/1/inventario/productos?estado=todos')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Acciones de Café molido' }))
    expect(await screen.findByRole('menuitem', { name: 'Registrar entrada' })).toHaveAttribute('aria-disabled', 'true')
  })

  it('un ajuste a la baja exige motivo y confirmación explícita', async () => {
    const calls = mockApi([
      sessionRoute(session()), lista([producto()]),
      { method: 'POST', path: /^\/productos\/1\/inventario\/ajustes$/, respond: { ok: true } },
    ])
    renderApp('/app/1/inventario/productos')
    const user = await abrirAccion('Café molido', 'Ajustar existencias')
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText(/Existencias contadas/), '4')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar ajuste' }))
    expect(await within(dialog).findByText('Escribe el motivo.')).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText(/Motivo/), 'Conteo físico')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar ajuste' }))
    expect(await within(dialog).findByText('Vas a reducir existencias')).toBeInTheDocument()
    expect(calls.some((call) => call.method === 'POST')).toBe(false)
    await user.click(within(dialog).getByRole('button', { name: 'Confirmar reducción' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(calls.find((call) => call.method === 'POST')?.body).toEqual({ saldo_objetivo: 4, motivo: 'Conteo físico' })
  })

  it('reintentar tras un resultado incierto reutiliza la clave; tras un rechazo, usa otra', async () => {
    let intento = 0
    const calls = mockApi([
      sessionRoute(session()), lista([producto()]),
      {
        method: 'POST', path: /^\/productos\/1\/inventario\/entradas$/,
        status: 201,
        respond: () => {
          intento += 1
          if (intento === 1) throw new TypeError('fetch failed')
          return { ok: true }
        },
      },
    ])
    renderApp('/app/1/inventario/productos')
    const user = await abrirAccion('Café molido', 'Registrar entrada')
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText(/Unidades que entran/), '6')
    await user.type(within(dialog).getByLabelText(/Motivo/), 'Factura 12')
    await user.click(within(dialog).getByRole('button', { name: 'Registrar entrada' }))
    await within(dialog).findByText(/No se pudo conectar/)
    await user.click(within(dialog).getByRole('button', { name: 'Registrar entrada' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const claves = calls.filter((call) => call.method === 'POST').map((call) => call.headers.get('Idempotency-Key'))
    expect(claves).toHaveLength(2)
    expect(claves[0]).toBe(claves[1])
  })
})

describe('consola de plataforma', () => {
  const detalle: PlatformBusinessDetail = {
    negocio_id: 5, nombre: 'Ferretería Norte', fecha_registro: '2026-11-01T00:00:00Z',
    estado_suscripcion: 'activo', suscripcion_vence_el: null, estado_acceso: 'activo', acceso_habilitado: true,
    proximidad_vencimiento: 'sin_vencimiento', dias_para_vencer: null, total_productos: 3, total_integrantes: 1,
    total_tickets: 0, integrantes: [], origen: 'invitacion', eventos: [],
  }

  it('suspender pide confirmación; cancelar no cambia nada', async () => {
    const calls = mockApi([
      sessionRoute(session({ es_admin_plataforma: true, es_superadministrador: true })),
      { path: /^\/plataforma\/negocios\/5$/, respond: detalle },
      { method: 'PATCH', path: /^\/plataforma\/negocios\/5\/suscripcion$/, respond: { ...detalle, estado_suscripcion: 'suspendido' } },
    ])
    renderApp('/admin/negocios/5')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Suspender' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancelar' }))
    expect(calls.some((call) => call.method !== 'GET')).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Suspender' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Suspender negocio' }))
    await waitFor(() => expect(calls.some((call) => call.method !== 'GET')).toBe(true))
    expect(calls.find((call) => call.method !== 'GET')?.body).toEqual({ estado_suscripcion: 'suspendido' })
  })
})

describe('captura histórica', () => {
  it('el operador no puede abrirla por URL', async () => {
    mockApi([sessionRoute(session({ negocios: [{ ...session().negocios[0]!, rol: 'usuario' }] }))])
    renderApp('/app/1/ventas/historica')
    expect(await screen.findByText(/No tienes permiso/)).toBeInTheDocument()
  })
})

describe('predicciones sin datos suficientes', () => {
  it('no presenta cero ventas cuando falta información y sigue usable si falla el diagnóstico', async () => {
    mockApi([
      sessionRoute(session()),
      { path: /^\/ml\/estado$/, status: 500, respond: { detail: 'error' } },
      {
        method: 'POST', path: /^\/ml\/predecir-todos$/,
        respond: {
          total: 1, omitidos: 0, limit: 200,
          resultados: [{
            producto_id: 1, nombre: 'Té verde', stock_actual: 4, cantidad_estimada: 0, metodo_usado: null,
            estado: 'sin_datos', motivo: 'Todavía no hay ventas de este producto.', observaciones: 0,
            suficiencia_historial: 'desconocida' as never, error_promedio_diario: null,
          }],
        },
      },
    ])
    renderApp('/app/1/predicciones')
    const row = (await screen.findByRole('button', { name: 'Té verde' })).closest('tr') as HTMLElement
    expect(within(row).getByText('Todavía no hay ventas de este producto.')).toBeInTheDocument()
    expect(within(row).queryByText(/^0 u\.$/)).not.toBeInTheDocument()
    expect(within(row).getByText('—')).toBeInTheDocument()
  })
})

describe('calidad de datos', () => {
  it('no permite confirmar un periodo con fechas invertidas', async () => {
    const calls = mockApi([sessionRoute(session())])
    renderApp('/app/1/importaciones/calidad-datos')
    const desde = (await screen.findAllByLabelText('Desde'))[1] as HTMLInputElement
    const hasta = screen.getAllByLabelText(/^Hasta/)[1] as HTMLInputElement
    fireEvent.change(desde, { target: { value: '2026-11-20' } })
    fireEvent.change(hasta, { target: { value: '2026-11-10' } })
    expect(await screen.findByText('La fecha inicial debe ser anterior a la final.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Revisar y confirmar' })).toBeDisabled()
    expect(calls.some((call) => call.path.includes('desde=2026-11-20'))).toBe(false)
    expect(calls.some((call) => call.method === 'POST')).toBe(false)
  })
})
