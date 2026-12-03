# Requisitos: estado actual y decisiones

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
| RF-1: inicio de sesión y perfiles | Cookie HttpOnly, CSRF, Argon2, tres perfiles, membresía explícita, límites locales de intentos y bitácora de sesiones | Recuperación de acceso y defensa de abuso para despliegue público |
| RF-4: guardar y consultar información | CRUD parcial en PostgreSQL; consultas y escrituras HTTP protegidas por negocio; bitácora administrativa y consultas paginadas | Completar operaciones de dominio y definir retención/exportación de auditoría |
| Inventario por almacén y movimientos | Stock agregado por producto; ventas manuales crean salidas vinculadas. Sin entradas ni almacenes | Definir almacenes y registrar entradas/salidas auditables por almacén |
| Ventas e importación CSV/Excel | Venta manual transaccional e idempotente con descuento de stock; importación histórica sin descuento y con deduplicación exacta por archivo | Definir devoluciones y deduplicar históricos entre archivos distintos |
| RF-2: aviso personalizado de stock bajo (Release 1) | Sin reglas definidas; avisos ficticios retirados | Definir responsable, canal y umbral; generar avisos verificables |
| RF-3: sugerencia de reabastecimiento (Release 2) | Predicción experimental, sin compra calculada | Explicar cantidad sugerida a partir de demanda, stock y umbral |
| Reportes y exportación | Pantallas de ejemplo | Definir formatos, períodos y alcance autorizado |
| RNF-1: 99.9 % de disponibilidad mensual | No medido | Definir despliegue, monitoreo y ventana de medición |
| RNF-2: transacciones hasta 5 segundos | Entrenamiento en worker separado, recuperación de trabajos abandonados y duración por ruta registrada sin datos sensibles; SLA aún no medido | Definir cargas de prueba, medir percentiles y tratar predicciones lentas |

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

## Requisitos de experiencia e interfaz aprobados

La interfaz debe priorizar claridad operativa y mantener la identidad visual de
IntelliStock sin presentar reglas de negocio todavía no aprobadas.

- Distribución visual 60–30–10: superficies predominantes, estructura navy y
  acentos dorado/teal para acciones y significado.
- Una acción primaria claramente identificable por pantalla.
- Estados explícitos de carga, vacío, error, sincronización y éxito.
- Contraste mínimo WCAG AA y foco visible en todos los controles interactivos.
- Navegación completa con teclado; los diálogos reciben el foco, lo contienen
  mientras están abiertos, cierran con Escape y lo devuelven al control origen.
- Objetivos táctiles de al menos 44 × 44 px. Avatares y acciones representadas
  como círculos deben conservar una relación de aspecto 1:1 en todos los tamaños.
- No comunicar información únicamente mediante color: acompañarla con texto,
  icono o estado accesible.
- Diseño responsive de una columna en móvil, navegación colapsable y tablas o
  grupos de datos legibles sin perder acciones esenciales.
- Las predicciones deben mostrarse como estimaciones de demanda, nunca como
  recomendaciones automáticas de compra.
- No mostrar alertas, umbrales, almacenes ni devoluciones como funcionalidades
  activas hasta que sus reglas estén aprobadas.

## Permisos aprobados (aplicados a las rutas HTTP existentes)

Los nombres de perfiles proceden del RF-1 del documento. La matriz fue aprobada
para la fase de autenticación. Todas las operaciones de negocio se limitan a
negocios en los que la cuenta tenga una membresía explícita, incluso para el
superadministrador. Los usuarios sin sesión no acceden a la API de datos.

| Acción en un negocio propio | Usuario | Administrador | Superadministrador |
| --- | --- | --- | --- |
| Consultar productos, ventas, existencias y predicciones | Sí | Sí | Sí |
| Registrar ventas manuales con salida de stock agregado | Sí | Sí | Sí |
| Crear y editar productos, importar históricos | No | Sí | Sí |
| Entrenar modelos, eliminar ventas o productos | No | Sí | Sí |
| Gestionar integrantes y sus permisos del negocio | No | Sí, sin elevar a superadministrador | Sí |
| Configurar parámetros generales de la plataforma | No | No | Previsto; aún no hay ruta |
| Consultar o modificar negocios sin membresía | No | No | **No**, salvo aprobación explícita |

La primera cuenta superadministradora se crea mediante comando interactivo
sin contraseña predeterminada. El inicio de sesión del navegador utiliza
cookie HttpOnly y protección CSRF para escrituras. El comando interactivo,
las membresías y los permisos ya están implementados; la API de datos requiere
sesión y las escrituras requieren CSRF. Se puede agregar una cuenta existente
a otro negocio solo por un administrador miembro de ese negocio. Falta definir
recuperación de acceso y defensa ante abusos distribuidos. Los límites actuales
son por cuenta en PostgreSQL y por IP en Nginx; un ataque dirigido puede
bloquear temporalmente una cuenta. La bitácora es consultable por
administradores miembros, está limitada a 100 eventos por consulta y no guarda
secretos. Estas rutas no constituyen por sí solas un despliegue seguro.

## Alcance de la deduplicación de importaciones

Solo se impide volver a importar **exactamente el mismo archivo** al mismo
negocio (SHA-256 del contenido); distintos archivos con las mismas ventas
todavía pueden crear duplicados. No se pueden reconocer archivos importados
antes de la migración `20261202_02`, pues no se guardaba su huella. La
importación no actualiza existencias: el tratamiento de ventas históricas
frente a ventas actuales sigue pendiente de definición. El borrado de una
venta elimina sus detalles en una transacción, pero rechaza ventas vinculadas
a movimientos de inventario hasta definir cómo revertirlas.

La venta manual utiliza el precio del catálogo en el momento de la operación,
bloquea los productos para evitar sobreventas y descuenta el stock agregado en
la misma transacción que crea los detalles y las salidas. Rechaza productos de
otro negocio, cantidades no positivas, productos repetidos y stock insuficiente.
Una venta manual no puede borrarse mientras tenga movimientos vinculados; queda
pendiente definir devoluciones y mecanismos de reversión.
La clave UUID por venta permite reintentar la misma solicitud sin duplicar ticket
ni salida de stock, incluso si dos solicitudes llegan a la vez.
