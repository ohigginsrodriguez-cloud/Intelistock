import type { SaleOrigin, SaleSummary } from '@/shared/api/types'
import type { BadgeTone } from '@/shared/components/ui/Display'

export const ORIGIN_LABELS: Record<SaleOrigin, string> = {
  caja: 'Ticket',
  legado: 'Registro anterior',
  captura_manual: 'Captura histórica',
  importacion: 'Importación (total del día)',
}

export const ORIGIN_HELP: Record<SaleOrigin, string> = {
  caja: 'Venta registrada en caja; descontó existencias.',
  legado: 'Registro creado antes de distinguir tickets; no se usa para calcular tickets.',
  captura_manual: 'Ticket de un día pasado transcrito a mano; no modificó existencias.',
  importacion: 'Total de un día importado desde archivo; no es un ticket individual y no modificó existencias.',
}

export function originLabel(sale: Pick<SaleSummary, 'origen' | 'tipo_venta'>): string {
  if (sale.origen) return ORIGIN_LABELS[sale.origen]
  return sale.tipo_venta === 'historica' ? 'Histórica' : 'Ticket'
}

export function statusBadge(sale: Pick<SaleSummary, 'estado'>): { tone: BadgeTone; label: string } {
  return sale.estado === 'anulada' ? { tone: 'danger', label: 'Anulada' } : { tone: 'success', label: 'Vigente' }
}
