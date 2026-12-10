/**
 * Contratos de la API (espejo de backend/models/schemas.py y respuestas de
 * servicios). Los importes llegan como cadenas decimales y no se convierten a
 * `number` para cálculos autoritativos.
 */

export type ISODate = string // AAAA-MM-DD (fecha de calendario, sin zona)
export type ISODateTime = string // instante UTC sin zona explícita
export type DecimalString = string

export type BusinessRole = 'usuario' | 'administrador'

export interface SessionBusiness {
  negocio_id: number
  nombre: string
  rol: BusinessRole
  estado_suscripcion: 'activo' | 'suspendido'
  suscripcion_vence_el: ISODate | null
}

export interface Session {
  usuario: { usuario_id: number; username: string }
  es_admin_plataforma: boolean
  /** Obsoleto: igual a `es_admin_plataforma`. */
  es_superadministrador: boolean
  negocios: SessionBusiness[]
  csrf_token: string
}

export interface SessionsSummary {
  activas: number
  otras: number
  actual: { creada_en: ISODateTime | null; expira: ISODateTime }
}

export interface Product {
  producto_id: number
  negocio_id: number
  categoria_id: number | null
  nombre: string
  sku: string | null
  precio_unitario: DecimalString
  stock_actual: number
  activo: boolean
  dado_baja_en: ISODateTime | null
  dado_baja_por: number | null
  motivo_baja: string | null
}

export type MovementType = 'entrada' | 'salida' | 'ajuste' | 'reversion_venta'

export interface Movement {
  movimiento_id: number
  producto_id: number | null
  nombre_producto: string | null
  tipo_movimiento: MovementType
  cantidad: number
  variacion: number | null
  fecha_hora: ISODateTime | null
  referencia_venta_id: number | null
  operacion_id: number | null
  saldo_anterior: number | null
  saldo_resultante: number | null
  motivo: string | null
  usuario_id: number | null
  usuario_nombre: string | null
}

export type SaleType = 'actual' | 'historica'
export type SaleStatus = 'vigente' | 'anulada'
export type SaleOrigin = 'caja' | 'legado' | 'captura_manual' | 'importacion'

export interface SaleSummary {
  venta_id: number
  negocio_id: number
  fecha_hora: ISODateTime | null
  fecha_local: ISODate | null
  total: DecimalString | null
  tipo_venta: SaleType
  origen: SaleOrigin | null
  estado: SaleStatus
  anulada_en: ISODateTime | null
  anulada_por: number | null
  anulada_por_nombre: string | null
  motivo_anulacion: string | null
  registrada_por: number | null
  registrada_por_nombre: string | null
  importacion_id: number | null
  lineas: number | null
  unidades: number | null
}

export interface SaleLine {
  producto_id: number
  nombre_producto: string | null
  sku: string | null
  cantidad: number
  precio_unitario_venta: DecimalString
  subtotal: DecimalString | null
}

export interface Sale extends SaleSummary {
  detalles: SaleLine[]
}

export interface RegisteredSale {
  venta_id: number
  negocio_id: number
  fecha_hora: ISODateTime
  total: DecimalString
  detalles: { producto_id: number; cantidad: number; precio_unitario_venta: DecimalString }[]
}

export interface ConflictProduct {
  producto_id: number
  nombre: string
  disponible?: number
  solicitado?: number
  precio_esperado?: DecimalString
  precio_actual?: DecimalString
}

export interface DashboardData {
  fecha: ISODate
  hoy: { ventas_total: DecimalString; tickets: number; ticket_promedio: DecimalString | null }
  periodo: {
    desde: ISODate
    hasta: ISODate
    ventas_total: DecimalString
    tickets: number
    serie: { fecha: ISODate; total: DecimalString; con_ventas: boolean; estado_calendario: CalendarState }[]
  }
  inventario: {
    productos_activos: number
    productos_sin_stock: number
    unidades: number
    valor_venta_potencial: DecimalString
  }
  atencion: { tipo: AttentionType; cantidad: number | null; mensaje: string }[]
}

export type AttentionType = 'sin_stock' | 'horario_sin_configurar' | 'prediccion_fallida' | 'sin_historial'

export type CalendarState = 'abierto' | 'cerrado' | 'horario_reducido' | 'sin_dato' | 'sin_configurar'
export type ScheduleState = 'abierto' | 'cerrado' | 'horario_reducido'

export interface ScheduleDay {
  dia_semana: number
  estado: ScheduleState
  minutos_operativos: number | null
}

export interface ScheduleVersion {
  horario_id: number
  vigente_desde: ISODate
  creado_en: ISODateTime
  dias: ScheduleDay[]
}

export interface ScheduleStatus {
  vigente: ScheduleVersion | null
  programados: ScheduleVersion[]
  anteriores: ScheduleVersion[]
}

export interface EffectiveDay {
  fecha: ISODate
  estado: CalendarState
  minutos_operativos: number | null
  origen: 'excepcion' | 'horario' | 'sin_configurar'
}

export interface CalendarException {
  fecha: ISODate
  estado: 'abierto' | 'cerrado' | 'horario_reducido' | 'sin_dato'
  minutos_operativos: number | null
}

export type DayClass = 'con_ventas' | 'cero_confirmado' | 'sin_confirmar' | 'cerrado' | 'sin_dato' | 'sin_configurar'

export interface DataQuality {
  desde: ISODate
  hasta: ISODate
  resumen: Partial<Record<DayClass, number>>
  dias_elegibles: number
  dias: {
    fecha: ISODate
    clase: DayClass
    estado_calendario: CalendarState
    origen_calendario: string
    cubierta: boolean
    unidades_vendidas: number
  }[]
}

export interface Coverage {
  cobertura_id: number
  fecha_desde: ISODate
  fecha_hasta: ISODate
  estado: string
  confirmado_por: number
  confirmado_en: ISODateTime
}

export interface ImportPreview {
  filas_validas: number
  filas_reconocidas: number
  filas_omitidas: number
  productos_no_reconocidos: string[]
  fecha_desde: ISODate
  fecha_hasta: ISODate
  dias: number
  usa_sku: boolean
  filas_posible_duplicado: number
  ejemplos_posible_duplicado: { fila: number; fecha: ISODate; producto: string }[]
  muestra: {
    fila: number
    fecha: ISODate
    producto: string
    sku: string | null
    cantidad: number
    precio_unitario: DecimalString
    producto_reconocido: boolean
    motivo: string | null
  }[]
}

export interface ImportRecord {
  importacion_id: number
  nombre_archivo: string | null
  importada_en: ISODateTime | null
  importada_por: number | null
  importada_por_nombre: string | null
  filas_procesadas: number
  filas_insertadas: number
  filas_omitidas: number
}

export interface ImportDetail extends ImportRecord {
  ventas_vinculadas: number
  fecha_desde: ISODate | null
  fecha_hasta: ISODate | null
  total_importado: DecimalString
}

export interface ImportResult {
  insertadas: number
  omitidas: number
  ventas_creadas: number
  importacion_id: number
}

export interface Member {
  usuario_id: number
  username: string
  rol: BusinessRole
}

export interface AuditEvent {
  evento_id: number
  fecha_hora: ISODateTime
  usuario_id: number | null
  usuario_nombre?: string | null
  negocio_id?: number | null
  accion: string
  recurso: string
  recurso_id: number | null
  detalle: Record<string, unknown> | null
}

export interface BusinessInfo {
  negocio_id: number
  nombre: string
  rfc: string | null
  fecha_registro: ISODateTime | null
  estado: string
  estado_suscripcion: 'activo' | 'suspendido'
  suscripcion_vence_el: ISODate | null
}

export interface ForecastReadiness {
  puede_entrenar: boolean
  razon: string | null
  advertencia: string | null
  dias_historial: number
  productos_activos: number
  productos_entrenables: number
  dias_minimo: number
  dias_recomendado: number
  cobertura_confirmada: boolean
  fechas_futuras_operativas: number
  fechas_futuras_requeridas: number
  puede_predecir_operativo: boolean
  motivos: string[]
}

export type DataSufficiency = 'limitada' | 'moderada' | 'amplia' | 'sin_datos'

export interface ForecastResult {
  producto_id: string
  horizonte_dias: number
  unidad_horizonte: 'calendario' | 'operativo'
  cantidad_estimada: number
  metodo_usado: string
  observaciones: number
  suficiencia_historial: DataSufficiency
  error_promedio_diario: number | null
  wape: number | null
  horizonte_evaluado: number | null
}

export interface ForecastCatalogItem {
  producto_id: number
  nombre: string
  stock_actual: number
  cantidad_estimada: number
  metodo_usado: string
  estado: 'ok' | 'sin_datos' | 'error'
  motivo: string | null
  observaciones: number
  suficiencia_historial: DataSufficiency
  error_promedio_diario: number | null
}

export interface ForecastCatalog {
  total: number
  omitidos: number
  limit: number
  resultados: ForecastCatalogItem[]
}

export type JobState = 'pendiente' | 'ejecutando' | 'completado' | 'fallido'

export interface TrainingJob {
  trabajo_id: number
  negocio_id: number
  estado: JobState
  solicitado_en: ISODateTime
  iniciado_en: ISODateTime | null
  terminado_en: ISODateTime | null
  error: string | null
}

// --- Plataforma -------------------------------------------------------------

export type AccessState = 'activo' | 'suspendido' | 'vencido'
export type ExpiryProximity = 'sin_vencimiento' | 'normal' | 'por_vencer' | 'vencida'

export interface PlatformBusiness {
  negocio_id: number
  nombre: string
  fecha_registro: ISODateTime | null
  estado_suscripcion: 'activo' | 'suspendido'
  suscripcion_vence_el: ISODate | null
  estado_acceso: AccessState
  acceso_habilitado: boolean
  proximidad_vencimiento: ExpiryProximity
  dias_para_vencer: number | null
  total_productos: number
  total_integrantes: number
  total_tickets: number
}

export interface PlatformBusinessDetail extends PlatformBusiness {
  integrantes: { usuario_id: number; username: string; rol: BusinessRole; activo: boolean }[]
  origen: 'invitacion' | 'aprovisionamiento'
  eventos: AuditEvent[]
}

export interface PlatformSummary {
  fecha: ISODate
  dias_por_vencer: number
  negocios: {
    total: number
    acceso: Record<AccessState, number>
    proximidad: Record<ExpiryProximity, number>
  }
  invitaciones_pendientes: number
  trabajos: { en_curso: number; fallidos_7_dias: number; completados_7_dias: number }
  usuarios_activos: number
  revisiones_admin_pendientes: {
    usuario_id: number
    username: string
    es_admin_plataforma: boolean
    decision: 'concedido' | 'excluido'
    criterio: string | null
  }[]
}

export type InvitationState = 'pendiente' | 'usada' | 'expirada' | 'revocada'

export interface Invitation {
  invitacion_id: number
  nombre_negocio_sugerido: string | null
  creado_en: ISODateTime
  creado_por_nombre: string | null
  expira_en: ISODateTime
  usado_en: ISODateTime | null
  revocada_en: ISODateTime | null
  negocio_creado_id: number | null
  negocio_creado_nombre: string | null
  estado: InvitationState
}

export interface PlatformJob {
  trabajo_id: number
  negocio_id: number
  negocio_nombre: string
  estado: JobState
  solicitado_en: ISODateTime
  iniciado_en: ISODateTime | null
  terminado_en: ISODateTime | null
  ultimo_latido: ISODateTime | null
  error: string | null
  productos_entrenados: number | null
}
