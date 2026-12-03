# Requisitos: estado inicial y decisiones

Fuente: `Plantilla_especificacion_requisitos_de_software.pdf`, proporcionada
por el equipo. La fuente no se incluye en el repositorio porque contiene
datos de autoría y todavía tiene texto de plantilla sin resolver.

## Interpretación de la especificación

La descripción general enumera acceso por perfiles, varios negocios por
cuenta, inventario por almacén, registro/importación de ventas, predicciones,
alertas y reportes. La tabla de 16 RF aparece en una sección marcada como
**ejemplo** y sus códigos no coinciden con RF-1 a RF-4 detallados. Hasta que
el equipo resuelva esto, las prioridades y los releases de esa tabla no se
toman como compromisos de entrega.

| Requisito explícito | Estado del fork | Criterio de aceptación pendiente |
| --- | --- | --- |
| RF-1: inicio de sesión y perfiles | No implementado; identidad visible es ficticia | Definir permisos; impedir que una cuenta consulte o cambie datos ajenos |
| RF-4: guardar y consultar información | CRUD parcial en PostgreSQL; sin aislamiento | Recuperar datos de cada negocio y registrar cambios íntegros |
| Inventario por almacén y movimientos | Solo stock agregado por producto | Registrar entradas/salidas auditables y consultar existencias por almacén |
| Ventas e importación CSV/Excel | Importación parcial; la misma huella de archivo se rechaza por negocio. Captura normal ausente | Registrar venta transaccional y deduplicar también entre archivos distintos |
| RF-2: aviso personalizado de stock bajo (Release 1) | Avisos de pantalla ficticios | Definir responsable, canal y umbral; generar avisos verificables |
| RF-3: sugerencia de reabastecimiento (Release 2) | Predicción experimental, sin compra calculada | Explicar cantidad sugerida a partir de demanda, stock y umbral |
| Reportes y exportación | Pantallas de ejemplo | Definir formatos, períodos y alcance autorizado |
| RNF-1: 99.9 % de disponibilidad mensual | No medido | Definir despliegue, monitoreo y ventana de medición |
| RNF-2: transacciones hasta 5 segundos | No medido; frontend espera hasta 15 s | Definir cargas de prueba y mover entrenamientos largos a trabajos |

## Preguntas aún abiertas

1. ¿Cómo se recupera una cuenta sin contraseña? ¿Se requiere auditoría de accesos administrativos?
2. ¿Una sucursal equivale a un almacén? ¿Puede un negocio tener varios de cada uno?
3. ¿Quién fija el mínimo de stock y a quién se envía el aviso (aplicación o correo)?
4. ¿Qué reportes y exportaciones se requieren en Release 1?
5. ¿Dónde se despliega el sistema para medir el 99.9 % y los 5 segundos?

El plan es conservar un único backend FastAPI, PostgreSQL como fuente de verdad,
servicios de dominio para reglas de negocio y trabajos separados para
entrenamientos costosos. Docker Compose facilita el desarrollo, pero no
constituye por sí solo una garantía de disponibilidad.

## Permisos aprobados (diseño; aún no implementado)

Los nombres de perfiles proceden del RF-1 del documento. La matriz fue aprobada
para la fase de autenticación, pero **todavía no protege la API**.
Todas las operaciones de negocio se limitarán a
negocios en los que la cuenta tenga una membresía explícita, incluso para el
superadministrador. Los usuarios sin sesión no accederían a la API de datos.

| Acción en un negocio propio | Usuario | Administrador | Superadministrador |
| --- | --- | --- | --- |
| Consultar productos, ventas, existencias y predicciones | Sí | Sí | Sí |
| Registrar ventas y movimientos de inventario | Sí | Sí | Sí |
| Crear y editar productos, importar históricos | No | Sí | Sí |
| Entrenar modelos, eliminar ventas o productos | No | Sí | Sí |
| Gestionar integrantes y sus permisos del negocio | No | Sí, sin elevar a superadministrador | Sí |
| Configurar parámetros generales de la plataforma | No | No | Sí |
| Consultar o modificar negocios sin membresía | No | No | **No**, salvo aprobación explícita |

La primera cuenta superadministradora se creará mediante comando interactivo
sin contraseña predeterminada. El inicio de sesión del navegador utilizará
cookie HttpOnly y protección CSRF para escrituras. Falta definir recuperación
de acceso y auditoría administrativa. No se considerará protegida la API
hasta implementar y probar la política completa en todas sus rutas.

## Alcance de la deduplicación de importaciones

Solo se impide volver a importar **exactamente el mismo archivo** al mismo
negocio (SHA-256 del contenido); distintos archivos con las mismas ventas
todavía pueden crear duplicados. No se pueden reconocer archivos importados
antes de la migración `20261202_02`, pues no se guardaba su huella. La
importación no actualiza existencias: el tratamiento de ventas históricas
frente a ventas actuales sigue pendiente de definición. El borrado de una
venta elimina sus detalles en una transacción, pero rechaza ventas vinculadas
a movimientos de inventario hasta definir cómo revertirlas.
