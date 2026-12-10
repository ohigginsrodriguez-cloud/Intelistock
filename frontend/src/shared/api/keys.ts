/**
 * Todas las claves de datos de negocio comienzan con el identificador del
 * negocio: cambiar de negocio nunca muestra datos en caché de otro.
 */
export const businessKeys = {
  all: (businessId: number) => ['negocio', businessId] as const,
  products: (businessId: number) => ['negocio', businessId, 'productos'] as const,
  product: (businessId: number, productId: number) => ['negocio', businessId, 'productos', 'detalle', productId] as const,
  movements: (businessId: number) => ['negocio', businessId, 'movimientos'] as const,
  sales: (businessId: number) => ['negocio', businessId, 'ventas'] as const,
  sale: (businessId: number, saleId: number) => ['negocio', businessId, 'ventas', 'detalle', saleId] as const,
  dashboard: (businessId: number) => ['negocio', businessId, 'tablero'] as const,
  calendar: (businessId: number) => ['negocio', businessId, 'calendario'] as const,
  imports: (businessId: number) => ['negocio', businessId, 'importaciones'] as const,
  dataQuality: (businessId: number) => ['negocio', businessId, 'calidad'] as const,
  team: (businessId: number) => ['negocio', businessId, 'equipo'] as const,
  info: (businessId: number) => ['negocio', businessId, 'info'] as const,
  forecast: (businessId: number) => ['negocio', businessId, 'prediccion'] as const,
}

export const platformKeys = {
  all: ['plataforma'] as const,
  summary: ['plataforma', 'resumen'] as const,
  businesses: ['plataforma', 'negocios'] as const,
  business: (id: number) => ['plataforma', 'negocios', 'detalle', id] as const,
  invitations: ['plataforma', 'invitaciones'] as const,
  jobs: ['plataforma', 'trabajos'] as const,
  audit: ['plataforma', 'auditoria'] as const,
}
