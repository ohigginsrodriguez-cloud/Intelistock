import type { EffectiveDay } from '@/shared/api/types'

export const DAY_STATE_LABELS: Record<EffectiveDay['estado'], string> = {
  abierto: 'Abierto', cerrado: 'Cerrado', horario_reducido: 'Horario reducido', sin_dato: 'Sin información', sin_configurar: 'Sin configurar',
}
