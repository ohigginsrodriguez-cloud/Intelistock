import { describe, expect, it } from 'vitest'
import { fechaLocalISO, finDeMes, sumarDias, suscripcionBloqueada } from './fecha'

describe('utilidades de fecha', () => {
  it('construye la fecha local sin convertir a UTC', () => {
    const fecha = new Date(2026, 11, 7, 23, 30)
    expect(fechaLocalISO(fecha)).toBe('2026-12-07')
  })

  it('suma días respetando el cambio de mes', () => {
    expect(sumarDias('2026-12-07', 30)).toBe('2027-01-06')
    expect(sumarDias('2026-03-01', -1)).toBe('2026-02-28')
  })

  it('calcula el último día del mes, incluido febrero bisiesto', () => {
    expect(finDeMes('2026-12-08')).toBe('2026-12-31')
    expect(finDeMes('2026-02-10')).toBe('2026-02-28')
    expect(finDeMes('2028-02-10')).toBe('2028-02-29')
  })

  it('marca como bloqueada una suscripción suspendida o vencida', () => {
    expect(suscripcionBloqueada({
      estado_suscripcion: 'activo',
      suscripcion_vence_el: '2026-12-07',
    }, '2026-12-07')).toBe(false)
    expect(suscripcionBloqueada({
      estado_suscripcion: 'activo',
      suscripcion_vence_el: '2026-12-06',
    }, '2026-12-07')).toBe(true)
    expect(suscripcionBloqueada({
      estado_suscripcion: 'suspendido',
      suscripcion_vence_el: null,
    }, '2026-12-07')).toBe(true)
  })
})
