export function cantidadEntera(valor) {
  if (valor === null || valor === undefined || valor === '') return null
  const numero = Number(valor)
  if (!Number.isFinite(numero)) return null
  return Math.ceil(Number(numero.toFixed(6)))
}
