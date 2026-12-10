/**
 * Aritmética monetaria en centavos enteros (MXN).
 *
 * El servidor es la autoridad (Decimal/Numeric); en la interfaz solo se
 * calculan vistas previas, sin aritmética de punto flotante sobre importes.
 */

export type Cents = number

const DECIMAL = /^(-)?(\d+)(?:\.(\d{1,2}))?$/

export function toCents(value: string | number | null | undefined): Cents | null {
  if (value === null || value === undefined) return null
  const text = typeof value === 'number' ? value.toFixed(2) : value.trim().replace(',', '.')
  const match = DECIMAL.exec(text)
  if (!match) return null
  const [, sign, integer, fraction = ''] = match
  const cents = Number(integer) * 100 + Number(fraction.padEnd(2, '0'))
  return sign ? -cents : cents
}

export function centsToDecimal(cents: Cents): string {
  const sign = cents < 0 ? '-' : ''
  const absolute = Math.abs(cents)
  return `${sign}${Math.trunc(absolute / 100)}.${String(absolute % 100).padStart(2, '0')}`
}

export function multiplyCents(cents: Cents, quantity: number): Cents {
  if (!Number.isInteger(quantity)) throw new Error('La cantidad debe ser entera')
  return cents * quantity
}

const currency = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' })

export function formatCents(cents: Cents): string {
  return currency.format(cents / 100)
}

/** Formatea un importe decimal del servidor; `—` si no es válido. */
export function formatMoney(value: string | number | null | undefined): string {
  const cents = toCents(value)
  return cents === null ? '—' : formatCents(cents)
}
