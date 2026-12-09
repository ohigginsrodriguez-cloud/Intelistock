export function fechaLocalISO(fecha = new Date()) {
  const year = fecha.getFullYear()
  const month = String(fecha.getMonth() + 1).padStart(2, '0')
  const day = String(fecha.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function sumarDias(fechaISO, dias) {
  const [year, month, day] = fechaISO.split('-').map(Number)
  const fecha = new Date(year, month - 1, day)
  fecha.setDate(fecha.getDate() + dias)
  return fechaLocalISO(fecha)
}

export function finDeMes(fechaISO) {
  const [year, month] = fechaISO.split('-').map(Number)
  return fechaLocalISO(new Date(year, month, 0))
}

export function suscripcionBloqueada(negocio, hoy = fechaLocalISO()) {
  if (!negocio) return false
  if (negocio.estado_suscripcion === 'suspendido') return true
  return Boolean(
    negocio.suscripcion_vence_el && negocio.suscripcion_vence_el < hoy,
  )
}
