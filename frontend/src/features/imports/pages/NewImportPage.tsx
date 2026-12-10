import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Download, FileSpreadsheet, UploadCloud } from 'lucide-react'
import { ApiError } from '@/shared/api/client'
import { businessKeys } from '@/shared/api/keys'
import type { ImportPreview } from '@/shared/api/types'
import { useBusiness } from '@/shared/context/business'
import { Button } from '@/shared/components/ui/Button'
import { Badge, PageHeader } from '@/shared/components/ui/Display'
import { Alert } from '@/shared/components/feedback/States'
import { useToast } from '@/shared/context/toast'
import { formatDate, formatQuantity, plural } from '@/shared/lib/format'
import { formatMoney } from '@/shared/lib/money'
import { downloadCsv } from '@/shared/lib/csv'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { confirmImport, validateImport } from '../api'
import { ImportsNav } from '../components/ImportsNav'

const MAX_BYTES = 10 * 1024 * 1024
const STEPS = ['Preparar archivo', 'Revisar', 'Confirmar'] as const

function Steps({ current }: { current: number }) {
  return (
    <ol className="steps" aria-label="Pasos de la importación">
      {STEPS.map((label, index) => (
        <li key={label} className={`step${index < current ? ' is-done' : ''}`} aria-current={index === current ? 'step' : undefined}>
          <span className="step-number">{index + 1}</span>{label}
        </li>
      ))}
    </ol>
  )
}

function downloadTemplate() {
  downloadCsv('plantilla_ventas_historicas.csv', ['fecha', 'producto', 'sku', 'cantidad', 'precio_unitario'], [
    ['2026-01-15', 'Nombre exacto del producto', '', 3, '25.50'],
    ['2026-01-15', 'Otro producto', 'SKU-123', 1, '12.00'],
  ])
}

function Preview({ preview }: { preview: ImportPreview }) {
  return (
    <div className="stack">
      <div className="metric-grid">
        <div className="metric"><div className="metric-label">Filas que se importarán</div><div className="metric-value">{formatQuantity(preview.filas_reconocidas)}</div>
          <div className="metric-hint">de {formatQuantity(preview.filas_validas)} filas válidas</div></div>
        <div className="metric"><div className="metric-label">Periodo</div>
          <div className="metric-value" style={{ fontSize: 'var(--text-lg)' }}>{formatDate(preview.fecha_desde)} – {formatDate(preview.fecha_hasta)}</div>
          <div className="metric-hint">{plural(preview.dias, 'día')}</div></div>
        <div className="metric"><div className="metric-label">Identificación de productos</div>
          <div className="metric-value" style={{ fontSize: 'var(--text-lg)' }}>{preview.usa_sku ? 'Por SKU y nombre' : 'Por nombre'}</div></div>
      </div>
      {preview.filas_omitidas > 0 && (
        <Alert tone="warning" title={`${plural(preview.filas_omitidas, 'fila no se importará', 'filas no se importarán')}`}>
          Estos productos no están en el catálogo: {preview.productos_no_reconocidos.slice(0, 12).join(', ')}
          {preview.productos_no_reconocidos.length > 12 ? '…' : ''}. Regístralos en Inventario o corrige el archivo si quieres incluirlos.
          No se crean productos automáticamente.
        </Alert>
      )}
      {preview.filas_posible_duplicado > 0 && (
        <Alert tone="warning" title="Posibles ventas repetidas">
          {plural(preview.filas_posible_duplicado, 'fila coincide', 'filas coinciden')} en fecha y producto con ventas ya registradas
          (por ejemplo: {preview.ejemplos_posible_duplicado.slice(0, 3).map((item) => `${item.producto} el ${formatDate(item.fecha)}`).join('; ')}).
          Como el archivo no trae número de ticket, IntelliStock no puede saber si son las mismas ventas. Verifica antes de confirmar.
        </Alert>
      )}
      <div className="table-wrap">
        <table className="table">
          <caption className="text-sm text-muted" style={{ padding: 'var(--space-2) 0' }}>Primeras filas del archivo</caption>
          <thead>
            <tr><th scope="col">Fila</th><th scope="col">Fecha</th><th scope="col">Producto</th><th scope="col" className="num">Cantidad</th><th scope="col" className="num">Precio</th><th scope="col">Resultado</th></tr>
          </thead>
          <tbody>
            {preview.muestra.map((row) => (
              <tr key={row.fila}>
                <td className="tabular">{row.fila}</td>
                <td>{formatDate(row.fecha)}</td>
                <td>{row.producto}{row.sku && <span className="cell-sub mono">SKU {row.sku}</span>}</td>
                <td className="num">{formatQuantity(row.cantidad)}</td>
                <td className="num">{formatMoney(row.precio_unitario)}</td>
                <td>{row.producto_reconocido ? <Badge tone="success">Se importa</Badge> : <Badge tone="warning">{row.motivo ?? 'Se omite'}</Badge>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export default function NewImportPage() {
  useDocumentTitle('Nueva importación')
  const { businessId, basePath } = useBusiness()
  const navigate = useNavigate()
  const toast = useToast()
  const queryClient = useQueryClient()
  const inputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)

  const validation = useMutation({ mutationFn: (selected: File) => validateImport(businessId, selected) })
  const importation = useMutation({
    mutationFn: () => confirmImport(businessId, file as File),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: businessKeys.all(businessId) })
      toast.success('Importación completada', `${plural(result.insertadas, 'fila importada', 'filas importadas')}.`)
      navigate(`${basePath}/importaciones/${result.importacion_id}`)
    },
  })

  const choose = (selected: File | undefined) => {
    importation.reset()
    validation.reset()
    setFileError(null)
    if (!selected) return
    if (!/\.(csv|xlsx)$/i.test(selected.name)) {
      setFile(null)
      setFileError('Elige un archivo .csv o .xlsx.')
      return
    }
    if (selected.size > MAX_BYTES) {
      setFile(null)
      setFileError('El archivo supera 10 MB. Divídelo en periodos más cortos.')
      return
    }
    setFile(selected)
    validation.mutate(selected)
  }

  const preview = validation.data
  const step = preview ? (importation.isPending ? 2 : 1) : 0

  return (
    <div className="page">
      <PageHeader title="Nueva importación" description="Importa ventas de periodos anteriores. Primero se revisa el archivo; nada se guarda hasta que confirmes." />
      <ImportsNav />
      <Steps current={step} />

      <section className="card" aria-labelledby="archivo-titulo">
        <div className="card-header">
          <h2 id="archivo-titulo">1. Prepara tu archivo</h2>
          <Button size="sm" icon={<Download aria-hidden="true" />} onClick={downloadTemplate}>Descargar plantilla</Button>
        </div>
        <div className="card-body stack">
          <ul className="text-secondary" style={{ margin: 0, paddingLeft: 'var(--space-5)' }}>
            <li>Columnas obligatorias: <code>fecha</code>, <code>producto</code>, <code>cantidad</code>, <code>precio_unitario</code>. Opcional: <code>sku</code>.</li>
            <li>Si la fila trae SKU, se usa el SKU para identificar el producto; si no, el nombre debe ser idéntico al del catálogo.</li>
            <li>Formato CSV o Excel (.xlsx), hasta 10 MB. Fechas como 2026-01-15 y precios con punto decimal.</li>
            <li>Las filas de un mismo día se guardan como el total vendido ese día. No modifican tus existencias actuales.</li>
          </ul>
          <div
            className={`dropzone${dragging ? ' is-active' : ''}`}
            onDragOver={(event) => { event.preventDefault(); setDragging(true) }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => { event.preventDefault(); setDragging(false); choose(event.dataTransfer.files[0]) }}
          >
            {file ? <FileSpreadsheet aria-hidden="true" /> : <UploadCloud aria-hidden="true" />}
            <strong>{file ? file.name : 'Arrastra tu archivo aquí'}</strong>
            <span className="text-sm text-muted">{file ? `${(file.size / 1024).toFixed(0)} KB` : 'o selecciónalo desde tu equipo'}</span>
            <input ref={inputRef} type="file" accept=".csv,.xlsx" className="sr-only" id="archivo-importacion" aria-label="Archivo de ventas (CSV o Excel)" tabIndex={-1}
              onChange={(event) => { choose(event.target.files?.[0]); event.target.value = '' }} />
            <Button onClick={() => inputRef.current?.click()} disabled={validation.isPending || importation.isPending}>
              {file ? 'Elegir otro archivo' : 'Elegir archivo'}
            </Button>
          </div>
          {fileError && <Alert tone="danger" live="assertive">{fileError}</Alert>}
          {validation.isPending && <p role="status" className="row"><span className="spinner" aria-hidden="true" />Revisando el archivo…</p>}
          {validation.error instanceof ApiError && (
            <Alert tone="danger" live="assertive" title="El archivo no se puede importar">{validation.error.message}</Alert>
          )}
        </div>
      </section>

      {preview && (
        <section className="card" aria-labelledby="revision-titulo">
          <div className="card-header"><h2 id="revision-titulo">2. Revisa lo que se importará</h2></div>
          <div className="card-body stack">
            <Preview preview={preview} />
            {importation.error instanceof ApiError && (
              <Alert tone="danger" live="assertive" title="No se completó la importación">
                {importation.error.message}
                {importation.error.resultadoIncierto && ' Revisa el historial de importaciones antes de reintentar: si ya se guardó, el mismo archivo será rechazado.'}
              </Alert>
            )}
            <div className="form-actions">
              <Link to={`${basePath}/importaciones`} className="btn btn-ghost">Cancelar</Link>
              <Button variant="primary" loading={importation.isPending} disabled={preview.filas_reconocidas === 0}
                onClick={() => importation.mutate()}>
                3. Confirmar e importar {plural(preview.filas_reconocidas, 'fila')}
              </Button>
            </div>
          </div>
        </section>
      )}
    </div>
  )
}
