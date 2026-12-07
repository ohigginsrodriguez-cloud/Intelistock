function escapeCsvCell(value) {
  const str = value === null || value === undefined ? '' : String(value)
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

export function descargarCsv(nombreArchivo, encabezados, filas) {
  const lineas = [
    encabezados.map(escapeCsvCell).join(','),
    ...filas.map((fila) => fila.map(escapeCsvCell).join(',')),
  ]
  const bom = '\uFEFF'
  const blob = new Blob([bom + lineas.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const enlace = document.createElement('a')
  enlace.href = url
  enlace.download = nombreArchivo
  document.body.appendChild(enlace)
  enlace.click()
  document.body.removeChild(enlace)
  URL.revokeObjectURL(url)
}

export function imprimirReporte() {
  window.print()
}
