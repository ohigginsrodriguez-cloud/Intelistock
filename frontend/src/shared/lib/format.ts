/**
 * Formato de fechas y cantidades para es-MX.
 *
 * - `ISODate` (AAAA-MM-DD) es una fecha de calendario: se formatea sin
 *   convertir zonas para no mover el día.
 * - Los instantes del servidor llegan en UTC sin sufijo; se muestran en la
 *   zona del negocio.
 */

export const BUSINESS_TIME_ZONE = 'America/Mexico_City'

const numberFormat = new Intl.NumberFormat('es-MX')

export function formatQuantity(value: number | null | undefined): string {
  return value === null || value === undefined || !Number.isFinite(value) ? '—' : numberFormat.format(value)
}

export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${formatQuantity(count)} ${count === 1 ? singular : pluralForm}`
}

function parseISODate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12))
}

const dateFormats = {
  short: new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }),
  long: new Intl.DateTimeFormat('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }),
  dayMonth: new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
  monthYear: new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
  weekdayShort: new Intl.DateTimeFormat('es-MX', { weekday: 'short', timeZone: 'UTC' }),
}

export function formatDate(value: string | null | undefined, style: keyof typeof dateFormats = 'short'): string {
  if (!value) return '—'
  const date = parseISODate(value.slice(0, 10))
  return date ? dateFormats[style].format(date) : '—'
}

function parseInstant(value: string): Date | null {
  const normalized = /[zZ]|[+-]\d{2}:?\d{2}$/.test(value) ? value : `${value}Z`
  const date = new Date(normalized)
  return Number.isNaN(date.getTime()) ? null : date
}

const instantFormat = new Intl.DateTimeFormat('es-MX', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: BUSINESS_TIME_ZONE,
})
const timeFormat = new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit', timeZone: BUSINESS_TIME_ZONE })

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—'
  const date = parseInstant(value)
  return date ? instantFormat.format(date) : '—'
}

export function formatTime(value: string | null | undefined): string {
  if (!value) return '—'
  const date = parseInstant(value)
  return date ? timeFormat.format(date) : '—'
}

/** Fecha de calendario local del negocio (AAAA-MM-DD) para hoy. */
export function todayISO(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now)
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

export function addDays(iso: string, days: number): string {
  const date = parseISODate(iso)
  if (!date) return iso
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export function startOfMonth(iso: string): string {
  return `${iso.slice(0, 7)}-01`
}

export function endOfMonth(iso: string): string {
  const [year, month] = iso.split('-').map(Number)
  const date = new Date(Date.UTC(year ?? 2000, month ?? 1, 0, 12))
  return date.toISOString().slice(0, 10)
}

export function isoWeekday(iso: string): number {
  const date = parseISODate(iso)
  const day = date ? date.getUTCDay() : 1
  return day === 0 ? 7 : day
}

export const WEEKDAYS = [
  { value: 1, short: 'Lun', long: 'Lunes' },
  { value: 2, short: 'Mar', long: 'Martes' },
  { value: 3, short: 'Mié', long: 'Miércoles' },
  { value: 4, short: 'Jue', long: 'Jueves' },
  { value: 5, short: 'Vie', long: 'Viernes' },
  { value: 6, short: 'Sáb', long: 'Sábado' },
  { value: 7, short: 'Dom', long: 'Domingo' },
] as const

export function formatMinutes(minutes: number | null | undefined): string {
  if (!minutes) return ''
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `${hours} h ${rest} min` : `${hours} h`
}
