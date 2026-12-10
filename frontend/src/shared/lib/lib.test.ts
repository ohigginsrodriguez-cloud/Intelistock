import { describe, expect, it } from 'vitest'
import { buildCsv, csvCell } from './csv'
import { addDays, endOfMonth, formatDate, isoWeekday, todayISO } from './format'
import { centsToDecimal, formatMoney, multiplyCents, toCents } from './money'

describe('dinero', () => {
  it('convierte decimales del servidor a centavos exactos', () => {
    expect(toCents('68.50')).toBe(6850)
    expect(toCents('0.1')).toBe(10)
    expect(toCents('12')).toBe(1200)
    expect(toCents('1,5')).toBe(150)
    expect(toCents('10.001')).toBeNull()
    expect(toCents('abc')).toBeNull()
  })

  it('multiplica solo por cantidades enteras y vuelve a decimal', () => {
    expect(multiplyCents(6850, 3)).toBe(20550)
    expect(() => multiplyCents(100, 1.5)).toThrow()
    expect(centsToDecimal(20550)).toBe('205.50')
    expect(centsToDecimal(5)).toBe('0.05')
  })

  it('formatea pesos mexicanos', () => {
    expect(formatMoney('1234.5').replace(/\s/g, ' ')).toMatch(/\$1,234\.50/)
    expect(formatMoney(null)).toBe('—')
  })
})

describe('fechas', () => {
  it('no desplaza fechas de calendario por zona horaria', () => {
    expect(formatDate('2026-01-01')).toMatch(/1 ene/)
    expect(formatDate('2026-12-31')).toMatch(/31 dic/)
  })

  it('suma días y calcula fin de mes, incluido bisiesto', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(endOfMonth('2028-02-10')).toBe('2028-02-29')
  })

  it('usa la fecha local del negocio, no la de UTC', () => {
    // 2026-12-10 03:00 UTC sigue siendo 9 de diciembre en Ciudad de México.
    expect(todayISO(new Date('2026-12-10T03:00:00Z'))).toBe('2026-12-09')
    expect(isoWeekday('2026-12-13')).toBe(7)
  })
})

describe('CSV', () => {
  it('neutraliza fórmulas y conserva números', () => {
    expect(csvCell('=SUMA(A1)')).toBe("'=SUMA(A1)")
    expect(csvCell('+52 55')).toBe("'+52 55")
    expect(csvCell('-3')).toBe("'-3")
    expect(csvCell(-3)).toBe('-3')
    expect(csvCell('Café, molido')).toBe('"Café, molido"')
    expect(buildCsv(['a'], [['b']]).startsWith('﻿')).toBe(true)
  })
})
