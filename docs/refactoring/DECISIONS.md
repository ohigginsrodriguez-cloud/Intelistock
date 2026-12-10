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
| Rutas heredadas (`/resumen`, `/admin/listado`, `/lote`) | Conservadas como `deprecated` | Compatibilidad de API; la interfaz ya no las usa |
| Semilla demo | Historial como importación, hasta ayer, con horario semanal | Agregados diarios no son tickets; el día en curso no está completo |
| Backup | Formato v2 compatible con el restaurador existente | El backup anterior era incompatible con `restore_postgres.sh` |
