import { ApiError } from '@/shared/api/client'

/** Mensaje para la persona usuaria; nunca muestra detalles técnicos. */
export function errorMessage(error: unknown, fallback = 'Ocurrió un error inesperado.'): string {
  if (error instanceof ApiError) return error.message
  return fallback
}
