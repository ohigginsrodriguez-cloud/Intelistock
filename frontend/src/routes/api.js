const API_BASE_URL = import.meta.env.VITE_API_URL || '/api'
const TIMEOUT_MS = 15000
const INTERNAL_ERROR_PREFIXES = /^__(?:CONN|DB)_ERR__/
let csrfToken = null

export function obtenerMensajeError(err, fallback = 'Ocurrió un error inesperado.') {
  const raw = typeof err === 'string' ? err : err?.message
  const clean = raw?.replace(INTERNAL_ERROR_PREFIXES, '').trim()
  return clean || fallback
}

export function setCsrfToken(value) {
  csrfToken = value || null
}

function negocioParam(negocioId) {
  const value = Number(negocioId)
  if (!Number.isInteger(value)) throw new Error('El backend actual requiere un negocio_id numerico.')
  return value
}

async function request(endpoint, options = {}) {
  const url = `${API_BASE_URL}${endpoint}`
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS)
  let response
  try {
    const { headers: customHeaders = {}, ...fetchOptions } = options
    response = await fetch(url, {
      ...fetchOptions,
      credentials: 'same-origin',
      headers: {
        ...(options.body instanceof FormData || !options.body ? {} : { 'Content-Type': 'application/json' }),
        ...(fetchOptions.method && fetchOptions.method !== 'GET' && csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
        ...customHeaders,
      },
      signal: controller.signal,
    })
  } catch (err) {
    clearTimeout(timeoutId)
    if (err.name === 'AbortError') {
      throw new Error('La API tardo demasiado en responder.', { cause: err })
    }
    throw new Error('No se pudo conectar con el backend. Verifica que esté corriendo en ' + API_BASE_URL, { cause: err })
  }
  clearTimeout(timeoutId)
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    if (response.status === 401 && endpoint !== '/auth/login' && endpoint !== '/auth/session') {
      setCsrfToken(null)
      window.dispatchEvent(new Event('intelistock:session-expired'))
    }
    if (response.status === 503) {
      throw new Error(data?.detail || 'Base de datos no disponible. El backend funciona pero no puede acceder a PostgreSQL.')
    }
    const message = data?.detail || data?.message || `Error ${response.status} en la API`
    throw new Error(typeof message === 'string' ? message : JSON.stringify(message))
  }
  return data
}

export const checkHealth = () => request('/health')
export const iniciarSesion = (username, password) => request('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) })
export const obtenerSesion = () => request('/auth/session')
export const cerrarSesion = () => request('/auth/logout', { method: 'POST' })
export const listarIntegrantes = (negocioId) => request(`/negocios/${negocioParam(negocioId)}/usuarios`)
export const listarAuditoria = (negocioId, limit = 100, offset = 0) => request(
  `/negocios/${negocioParam(negocioId)}/auditoria?limit=${limit}&offset=${offset}`,
)
export const crearIntegrante = (negocioId, data) => request(`/negocios/${negocioParam(negocioId)}/usuarios`, { method: 'POST', body: JSON.stringify(data) })
export const agregarMembresia = (negocioId, data) => request(`/negocios/${negocioParam(negocioId)}/membresias`, { method: 'POST', body: JSON.stringify(data) })
export const cambiarRol = (negocioId, usuarioId, rol) => request(`/negocios/${negocioParam(negocioId)}/usuarios/${usuarioId}`, { method: 'PATCH', body: JSON.stringify({ rol }) })
export const quitarIntegrante = (negocioId, usuarioId) => request(`/negocios/${negocioParam(negocioId)}/usuarios/${usuarioId}`, { method: 'DELETE' })
export const listarCalendarioOperativo = (negocioId, fechaDesde, fechaHasta) => {
  const query = new URLSearchParams()
  if (fechaDesde) query.set('fecha_desde', fechaDesde)
  if (fechaHasta) query.set('fecha_hasta', fechaHasta)
  const suffix = query.size ? `?${query}` : ''
  return request(`/negocios/${negocioParam(negocioId)}/calendario-operativo${suffix}`)
}
export const guardarFechaOperativa = (negocioId, fecha, data) => request(
  `/negocios/${negocioParam(negocioId)}/calendario-operativo/${encodeURIComponent(fecha)}`,
  { method: 'PUT', body: JSON.stringify(data) },
)
export const listarCoberturaHistorica = (negocioId) => request(`/negocios/${negocioParam(negocioId)}/cobertura-historica`)
export const confirmarCoberturaHistorica = (negocioId, data) => request(
  `/negocios/${negocioParam(negocioId)}/cobertura-historica`,
  { method: 'POST', body: JSON.stringify(data) },
)

export const listarProductos = (negocioId) => request(`/productos/?negocio_id=${negocioParam(negocioId)}`)
export const crearProducto = (negocioId, producto) => request('/productos/', { method: 'POST', body: JSON.stringify({ negocio_id: negocioParam(negocioId), categoria_id: producto.categoria_id ?? null, nombre: producto.nombre, precio_unitario: producto.precio_unitario ?? 0, stock_actual: producto.stock_actual ?? 0 }) })
export const editarProducto = (negocioId, productoId, producto) => request(`/productos/${productoId}`, { method: 'PATCH', body: JSON.stringify({ nombre: producto.nombre, precio_unitario: producto.precio_unitario, stock_actual: producto.stock_actual }) })
export const eliminarProducto = (negocioId, productoId) => request(`/productos/${productoId}`, { method: 'DELETE' })
export const listarVentas = (negocioId) => request(`/ventas/?negocio_id=${negocioParam(negocioId)}`)
export const obtenerVenta = (ventaId) => request(`/ventas/${Number(ventaId)}`)
export const registrarVenta = (negocioId, detalles, clave) => request('/ventas/', {
  method: 'POST',
  headers: { 'Idempotency-Key': clave },
  body: JSON.stringify({
    negocio_id: negocioParam(negocioId),
    detalles: detalles.map((linea) => ({
      producto_id: Number(linea.producto_id),
      cantidad: Number(linea.cantidad),
    })),
  }),
})
export const registrarVentaHistorica = (negocioId, fecha, detalles, clave) => request('/ventas/historicas', {
  method: 'POST',
  headers: { 'Idempotency-Key': clave },
  body: JSON.stringify({
    negocio_id: negocioParam(negocioId),
    fecha,
    detalles: detalles.map((linea) => ({
      producto_id: Number(linea.producto_id),
      cantidad: Number(linea.cantidad),
      precio_unitario: Number(linea.precio_unitario),
    })),
  }),
})
export const obtenerResumenNegocio = (negocioId) => request(`/negocios/${negocioParam(negocioId)}/resumen`)
export const obtenerNegocio = (negocioId) => request(`/negocios/${negocioParam(negocioId)}`)
export const estadoHistorico = (negocioId) => request(`/ml/estado?negocio_id=${negocioParam(negocioId)}`)
export const eliminarVenta = (ventaId) => request(`/ventas/${ventaId}`, { method: 'DELETE' })
export const entrenarConDatosGuardados = (negocioId) => request(`/ml/entrenar?negocio_id=${negocioParam(negocioId)}`, { method: 'POST' })
export const ultimoEntrenamiento = (negocioId) => request(`/ml/trabajos?negocio_id=${negocioParam(negocioId)}`)
export const consultarEntrenamiento = (trabajoId) => request(`/ml/trabajos/${Number(trabajoId)}`)

export const obtenerPrediccion = async (negocioId, solicitud) => {
  const productoId = Number(solicitud.producto_id)
  const dias = String(solicitud.dias ?? solicitud.horizonte_dias ?? 15)
  const query = new URLSearchParams({ negocio_id: negocioParam(negocioId), producto_id: productoId, horizonte_dias: dias })
  return request(`/ml/predecir?${query}`, { method: 'POST' })
}

function enviarArchivo(endpoint, negocioId, archivo) {
  const formData = new FormData()
  formData.append('archivo', archivo)
  return request(`${endpoint}?negocio_id=${negocioParam(negocioId)}`, { method: 'POST', body: formData })
}

export const validarImportacionVentas = (negocioId, archivo) => enviarArchivo('/importacion/ventas/validar', negocioId, archivo)
export const importarVentas = (negocioId, archivo) => enviarArchivo('/importacion/ventas', negocioId, archivo)

export function normalizarProducto(producto) {
  return {
    id: String(producto.producto_id),
    backendId: producto.producto_id,
    name: producto.nombre,
    sku: `PROD-${producto.producto_id}`,
    available: producto.stock_actual,
    precio_unitario: Number(producto.precio_unitario) || 0,
  }
}

export function normalizarVenta(venta) {
  return {
    id: venta.venta_id ?? venta.id,
    fecha: venta.fecha_hora ?? venta.fecha,
    total: Number(venta.total) || 0,
    negocio_id: venta.negocio_id,
  }
}

const api = {
  checkHealth,
  iniciarSesion,
  obtenerSesion,
  cerrarSesion,
  listarIntegrantes,
  listarAuditoria,
  crearIntegrante,
  agregarMembresia,
  cambiarRol,
  quitarIntegrante,
  listarCalendarioOperativo,
  guardarFechaOperativa,
  listarCoberturaHistorica,
  confirmarCoberturaHistorica,
  listarProductos,
  crearProducto,
  editarProducto,
  eliminarProducto,
  listarVentas,
  obtenerVenta,
  registrarVenta,
  registrarVentaHistorica,
  obtenerResumenNegocio,
  obtenerNegocio,
  estadoHistorico,
  eliminarVenta,
  entrenarConDatosGuardados,
  ultimoEntrenamiento,
  consultarEntrenamiento,
  obtenerPrediccion,
  importarVentas,
  validarImportacionVentas,
  normalizarProducto,
  normalizarVenta,
  obtenerMensajeError,
}
export default api
