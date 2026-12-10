# Decisiones y supuestos de la refactorización

Las decisiones de arquitectura están en `docs/architecture/ADR/`. Aquí, los
supuestos y decisiones de producto tomados durante la implementación.

| Tema | Decisión | Motivo |
| --- | --- | --- |
| Migración de privilegios | Excluir dueños aprovisionados; lista explícita opcional; revisión obligatoria | Conservar todo el acceso previo mantenía la escalada P0; quitarlo todo podía bloquear la plataforma |
| Cambio de privilegios | Solo por CLI en el servidor | Evitar una superficie web para el permiso más sensible |
| Ventas `legado` | No se cuentan como tickets | No se puede saber si eran tickets o agregados (semilla demo, previas a idempotencia) |
| Precio en la venta | Rechazar si cambió el precio visto | No cobrar un importe distinto del mostrado sin confirmación |
| Horario | Vigencia solo desde hoy; sin días preseleccionados | No reescribir historia; no asumir que el negocio abre |
| Fechas heredadas del calendario | Se interpretan como excepciones | Eran estados de fechas concretas; inferir un horario sería inventar |
| Importación con SKU | Si hay SKU no se recurre al nombre | Evitar asignar ventas a otro producto |
| Duplicados entre archivos | Solo aviso, no bloqueo | Sin número de ticket no hay certeza; bloquear podría perder ventas legítimas |
| Reportes, notificaciones, ayuda, usuarios globales, estado del sistema | No se exponen | No hay funcionalidad ni reglas reales |
| Moneda y zona | MXN y `America/Mexico_City` fijos | El esquema no los tiene por negocio; documentado como limitación |
| Estilos | CSS con tokens, sin Tailwind | ADR 0005 |
| Tipos de API | Escritos a mano + prueba de paridad de rutas | ADR 0006 |
| Borrado físico de ventas | Eliminado (`eliminar_venta`, sin uso) | Contradecía la regla de solo anular |
| Rutas heredadas (`/resumen`, `/admin/listado`, `/lote`) | **Eliminadas** (estabilización) | Sin consumidores fuera del frontend anterior, que se despliega junto con el backend; menos superficie (una era escritura masiva y otra un listado privilegiado duplicado) |
| Semilla demo | Historial como importación, hasta ayer, con horario semanal | Agregados diarios no son tickets; el día en curso no está completo |
| Backup | Formato v2 compatible con el restaurador existente | El backup anterior era incompatible con `restore_postgres.sh` |
| Migración de privilegios (revisión) | Cierre ante la duda; sin conservar candidatos para evitar bloqueo; corrección en sitio | La revisión 19 no se había aplicado fuera de bases desechables; recuperar acceso es una operación explícita por CLI |
| Venta pendiente | `localStorage` por cuenta y negocio, una operación a la vez | Sobrevive recargas y pestañas sin servidor adicional; el servidor sigue siendo la fuente de verdad (`GET /ventas/operaciones/{clave}`) |
| Liberar una venta pendiente | Solo tras 404 y 30 s desde el último envío | El tiempo límite del cliente es 20 s: después ya no puede llegar ese envío |
| Enter en la búsqueda de productos | SKU exacto, opción elegida o único resultado por nombre; nunca un parecido a un código | Un lector de códigos no debe agregar otro producto |
| Validación en tiempo de ejecución | Validadores escritos a mano solo en respuestas que deciden algo irreversible | Sin dependencia nueva ni esquema duplicado completo |
| Cifrado de backups | OpenPGP simétrico (gpg) con integridad; lectura de v2 conservada | `openssl enc` no ofrece cifrado autenticado; gpg es estándar y transmite por flujo |
| Consistencia del backup | Dump primero + verificación contra el dump, sin bloqueo | Artefactos inmutables con ruta única y sin borrado: el orden basta y la verificación lo demuestra |
