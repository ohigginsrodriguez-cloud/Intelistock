# Requisitos: trazabilidad, estado y decisiones

Fuente primaria revisada literalmente el 3 de diciembre de 2026:
`Plantilla_especificacion_requisitos_de_software.doc`, versión documental 1.
El archivo original no se incluye en el repositorio porque conserva metadatos de
autoría y contenido de plantilla pendiente de depuración.

## Cómo se interpreta la fuente

El documento contiene dos catálogos que no son equivalentes:

1. La sección descriptiva define siete grupos funcionales y no funcionales:
   accesos, inventario, ventas, IA, alertas, reportes y calidad.
2. La sección «Resumen de requisito» conserva instrucciones de plantilla y
   presenta RF-01 a RF-16 después de la palabra **Ejemplo**. No incluye
   descripciones, criterios de aceptación ni releases para esos 16 elementos.
3. Más adelante sí se detallan RF-1 a RF-4 con nombre, descripción, prioridad,
   release, conceptos y observaciones. Estos cuatro son la referencia normativa
   más concreta.

Por ello, RF-01 a RF-16 se usan como catálogo de cobertura candidato, no como
compromisos aprobados. Ninguna regla incompleta se inventa para hacer coincidir
la aplicación con una fila de ejemplo.

## Requisitos detallados y normativos

| Código | Fuente | Prioridad / release | Estado verificable | Falta para aceptar |
| --- | --- | --- | --- | --- |
| RF-1 Inicio de sesión por perfil | Cada persona inicia sesión y ve opciones según usuario, administrador o superadministrador | Alta / Release 1 | **Implementado para piloto administrado.** Sesión HttpOnly, CSRF, Argon2, membresía explícita por negocio, permisos backend, límite local de intentos y administración de integrantes. La recuperación soportada es el comando local `reset_password.py` | Cerrar la matriz exacta de perfiles. Los endpoints por token carecen de entrega, UI y rate limit dedicado; falta recuperación autoservicio y defensa distribuida contra abuso |
| RF-2 Notificaciones de stock bajo | Aviso personalizado con producto y piezas restantes cuando se cruza el mínimo | Media / Release 1 | **Fuera del piloto y bloqueado por definición.** `stock_minimo`, `/alertas-stock` y sus contratos fueron retirados mediante `20261207_16` y no forman parte del piloto | Definir umbral, destinatario, canal, frecuencia, silenciamiento y criterio de recuperación antes de reconsiderarlo |
| RF-3 Recomendaciones de reabastecimiento | Sugerir qué pedir y cuánto, sin comprar automáticamente | Alta / Release 2 | **Fuera del piloto y bloqueado por definición.** La sugerencia de reorden fue retirada. La predicción experimental de demanda no equivale a una recomendación de compra | Definir fórmula con demanda, stock, horizonte, inventario en tránsito, seguridad, múltiplos y restricciones; validar con datos representativos |
| RF-4 Registro y consulta de información | Guardar y recuperar productos, existencias, ventas y usuarios de forma ordenada y segura | Alta / Release 1 | **Parcial para piloto.** PostgreSQL conserva esos datos; la UI administra catálogo, stock agregado, entradas, ajustes, bajas lógicas, ventas actuales e históricas, anulaciones y exportaciones | Definir retención y protección legal de datos personales. Almacenes y sucursales no forman parte del alcance aprobado |

## Catálogo candidato RF-01 a RF-16

Esta matriz reconcilia la tabla de ejemplo con el producto sin convertirla en
una especificación aprobada.

| Candidato de la fuente | Estado actual | Decisión o criterio pendiente | Objetivo |
| --- | --- | --- | --- |
| RF-01 Registrar productos | Administradores crean productos con nombre y precio; comienzan en stock cero. Pueden editar y dar de baja lógicamente con motivo | SKU único externo y categorías siguen pendientes; los inactivos permanecen visibles | Parcial actual |
| RF-02 Registrar entradas y salidas | Entradas, ajustes por saldo objetivo, salidas por venta y anulaciones totales están implementados y auditados | Costos, evidencia, devoluciones y reversión parcial no están definidos | Piloto |
| RF-03 Cargar histórico de ventas | CSV/XLSX validado y captura manual por ticket; no alteran stock y pueden referenciar productos inactivos | Política entre archivos distintos y formato definitivo con ID de ticket | Parcial actual |
| RF-04 Registrar usuarios y roles | Implementado como cuentas y membresías explícitas; recuperación administrada con `reset_password.py` | Entrega de token, UI y rate limit dedicado para autoservicio | Piloto administrado |
| RF-05 Consultar existencias por almacén | Stock agregado por negocio; almacenes y sucursales fueron retirados del alcance | Requiere una decisión de dominio futura antes de rediseñar datos y flujos | Fuera del piloto |
| RF-06 Consultar historial de ventas | API y vista paginadas, detalle, exportación CSV e impresión/PDF; las anuladas se identifican y no cuentan como ingreso | Filtros adicionales y formato definitivo | Parcial actual |
| RF-07 Consultar productos más vendidos | No hay ranking normativo | Período, cantidades frente a ingresos, devoluciones y desempate | Posterior |
| RF-08 Consultar recomendaciones | No forma parte del piloto; la implementación temporal fue retirada | Reglas de RF-3 | Bloqueado |
| RF-09 Entrenar modelo por negocio | Cola persistente, worker, lease y heartbeat | Versionado, vencimiento y validación multinegocio | Experimental |
| RF-10 Calcular demanda futura | Predicción experimental a 15/30 días | Calidad mínima, calendario, días sin operación y explicación | Experimental |
| RF-11 Generar sugerencia de stock | No forma parte del piloto; la sugerencia temporal fue retirada | Reglas de RF-3 | Bloqueado |
| RF-12 Generar alertas de stock | No forma parte del piloto; `stock_minimo`, `/alertas-stock` y sus contratos fueron retirados mediante `20261207_16` | Reglas de RF-2 | Bloqueado |
| RF-13 Reporte de ventas | Resumen, historial, CSV e impresión/PDF disponibles | Períodos, filtros, permisos y formato definitivo | Parcial actual |
| RF-14 Reporte de inventario | Listado, CSV e impresión/PDF disponibles sobre stock agregado | Corte temporal, valuación y formato definitivo | Parcial actual |
| RF-15 Reporte de predicciones | Consulta individual, CSV e impresión/PDF disponibles | Cobertura, comparación, incertidumbre y formato definitivo | Experimental |
| RF-16 Exportar o imprimir | Disponible en ventas, catálogo/inventario y predicciones | Privacidad, volumen y trazabilidad del formato definitivo | Parcial actual |

## Requisitos no funcionales explícitos

| Código | Requisito | Estado | Evidencia y aceptación pendiente |
| --- | --- | --- | --- |
| RNF-1 | Disponibilidad mensual mínima de 99.9 % | **No demostrado** | Requiere arquitectura de despliegue, monitoreo externo, definición de ventana y tratamiento de mantenimiento |
| RNF-2 | Toda solicitud o transacción en máximo 5 segundos | **No demostrado como garantía** | La API mide duración por ruta y el entrenamiento salió de la solicitud HTTP; falta carga representativa, percentiles, volumen y entorno objetivo |

El resto del capítulo RNF son instrucciones y ejemplos de la plantilla, no
requisitos específicos de IntelliStock.

## Preguntas que bloquean alcance

1. ¿Se incorporarán sucursales o almacenes en una fase futura y bajo qué modelo?
2. ¿Qué tipos de transferencia y devolución existirían, y quién podría
   ejecutarlos o revertirlos?
3. Si se reconsideran alertas, ¿cómo se define el mínimo de stock?
4. ¿Quién recibe cada alerta, por qué canal, con qué frecuencia y cuándo deja de
   estar activa?
5. ¿Cómo se transforma demanda prevista en cantidad recomendada de compra?
6. ¿Qué reportes se requieren, para qué períodos y en qué formatos?
7. ¿Qué canal y proveedor se usarán para recuperación de acceso?
8. ¿Dónde se desplegará el sistema para verificar 99.9 % y cinco segundos?

La arquitectura aprobada mientras se resuelven estas preguntas conserva FastAPI,
PostgreSQL como fuente de verdad, servicios de dominio y workers para trabajos
costosos. Docker Compose facilita desarrollo y aceptación local, pero no prueba
los objetivos de producción.

## Requisitos de experiencia e interfaz aprobados

> **Sustituido (2026-12-10).** Las reglas visuales y de interacción vigentes están en
> [docs/design/DESIGN_SYSTEM.md](design/DESIGN_SYSTEM.md), [UX_GUIDELINES.md](design/UX_GUIDELINES.md)
> y [ACCESSIBILITY.md](design/ACCESSIBILITY.md). En particular, la distribución «60–30–10» se
> reemplaza por tokens semánticos y 44 × 44 px aplica a botones de icono y controles táctiles.
> Lo siguiente se conserva como registro histórico.

La interfaz debe priorizar claridad operativa y mantener la identidad visual de
IntelliStock sin presentar reglas de negocio todavía no aprobadas. El `.doc`
original no especifica una interfaz ni criterios de usabilidad propios; estas
reglas son decisiones de calidad del proyecto y complementan, no reemplazan, los
RF/RNF de la fuente.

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
- No mostrar alertas, umbrales, sugerencias, almacenes ni devoluciones como
  funcionalidades activas hasta que sus reglas estén aprobadas. Alertas,
  umbrales y sugerencias fueron retirados y no forman parte del piloto.

### Criterios de aceptación UX/UI

| Área | Se acepta cuando |
| --- | --- |
| Jerarquía | Cada pantalla tiene un `h1`, propósito breve y una acción primaria; las acciones secundarias no compiten visualmente |
| Color 60–30–10 | Superficies ocupan la mayor proporción, navy estructura navegación y texto, y gold/teal se reservan para énfasis y estado; peligro mantiene semántica roja |
| Controles | Todo control tiene nombre accesible, foco visible y objetivo de al menos 44 × 44 px; un círculo computa ancho igual a alto y `aspect-ratio: 1` |
| Estados | Carga usa `role="status"`; errores usan `role="alert"`; vacío explica qué falta; éxito no se comunica solo por color |
| Teclado | El orden de Tab sigue la lectura; Escape cierra modal y menú móvil; el modal contiene y devuelve foco; el sidebar oculto no recibe foco |
| Responsive | A 900 px el sidebar pasa a panel; a 720 px grillas y acciones se apilan; a 560 px formularios y datos siguen sin desbordamiento horizontal |
| Contenido | Las métricas indican alcance y período; estimaciones ML no se llaman recomendaciones; funciones bloqueadas se explican sin CTA engañosa |
| Validación | Lint y build pasan; los flujos principales se prueban en claro/oscuro y escritorio/móvil; Lighthouse mantiene accesibilidad y buenas prácticas sin fallos críticos |

### Auditoría del 3 de diciembre de 2026

- Avatar, botones de icono y cierre de modal conservan 44 × 44 px y forma
  circular; el modal gestiona foco y Escape.
- La fila de cuenta reserva ancho para «Salir», trunca nombres largos y separa
  la acción del borde vertical del sidebar.
- El menú móvil usa objetivo de 44 × 44 px, declara su relación con el sidebar,
  cierra con Escape y el panel oculto no entra en el recorrido de teclado.
- Búsqueda y avatar de cuenta tienen nombre accesible.
- Carga y errores de resumen/ventas se anuncian con la semántica adecuada; los
  errores de venta ya no se presentan visualmente como éxito.
- Sigue pendiente repetir esta lista cada vez que se agregue una pantalla o se
  cambien los componentes compartidos.

## Permisos aprobados (aplicados a las rutas HTTP existentes)

> **Sustituido (2026-12-10).** El perfil «superadministrador» de negocio desapareció: el acceso
> de plataforma es independiente de las membresías. Matriz vigente:
> [docs/product/PERMISSIONS.md](product/PERMISSIONS.md).

Los nombres de perfiles proceden del RF-1 del documento. La matriz fue aprobada
para la fase de autenticación. Todas las operaciones de negocio se limitan a
negocios en los que la cuenta tenga una membresía explícita, incluso para el
superadministrador. Los usuarios sin sesión no acceden a la API de datos.

| Acción en un negocio propio | Usuario | Administrador | Superadministrador |
| --- | --- | --- | --- |
| Consultar productos, ventas, existencias y predicciones | Sí | Sí | Sí |
| Registrar ventas manuales con salida de stock agregado | Sí | Sí | Sí |
| Crear/editar/dar de baja productos, registrar entradas y ajustes, importar históricos | No | Sí | Sí |
| Anular ventas actuales y entrenar modelos | No | Sí | Sí |
| Gestionar integrantes y sus permisos del negocio | No | Sí, sin elevar a superadministrador | Sí |
| Configurar parámetros generales de la plataforma | No | No | Previsto; aún no hay ruta |
| Consultar o modificar negocios sin membresía | No | No | **No**, salvo aprobación explícita |

La primera cuenta superadministradora se crea mediante comando interactivo
sin contraseña predeterminada. El inicio de sesión del navegador utiliza
cookie HttpOnly y protección CSRF para escrituras. El comando interactivo,
las membresías y los permisos ya están implementados; la API de datos requiere
sesión y las escrituras requieren CSRF. Se puede agregar una cuenta existente
a otro negocio solo por un administrador miembro de ese negocio. La
recuperación soportada durante el piloto es `reset_password.py`; los
endpoints por token existen sin entrega, UI ni rate limit dedicado. Faltan
recuperación autoservicio y defensa ante abusos distribuidos. Los límites actuales
son por cuenta en PostgreSQL y por IP en Nginx; un ataque dirigido puede
bloquear temporalmente una cuenta. La bitácora es consultable por
administradores miembros, está limitada a 100 eventos por consulta y no guarda
secretos. Estas rutas no constituyen por sí solas un despliegue seguro.

## Alcance de la deduplicación de importaciones

La carga histórica acepta `.csv` o `.xlsx` de hasta 10 MB y exige las columnas
`fecha`, `producto`, `cantidad` y `precio_unitario`. Los encabezados no distinguen
mayúsculas y se recortan espacios exteriores. La fecha debe ser válida, la
cantidad un entero positivo, el precio no negativo y el producto debe coincidir
exactamente con el nombre registrado en el catálogo del negocio.

Antes de guardar, la interfaz envía el archivo a una validación sin escrituras,
muestra hasta cinco filas y separa las filas reconocidas de las que se omitirían.
La importación requiere una confirmación posterior. Si una fila es
estructuralmente inválida se rechaza el archivo completo; si el formato es válido
pero el producto no existe, esa fila se señala y se omite al confirmar. Si no se
reconoce ningún producto, no se permite importar. Hay una plantilla CSV generada
con nombres del catálogo actual.

La conciliación también acepta una columna `sku` opcional y la validación avisa de
posibles duplicados por fecha y producto (ver docs/product/BUSINESS_RULES.md).
Solo se impide volver a importar **exactamente el mismo archivo** al mismo
negocio (SHA-256 del contenido); distintos archivos con las mismas ventas
todavía pueden crear duplicados. No se pueden reconocer archivos importados
antes de la migración `20261202_02`, pues no se guardaba su huella. La
importación no actualiza existencias. Las ventas históricas pueden referenciar
productos inactivos. Las ventas actuales pueden anularse por completo con
motivo: se restaura su stock y dejan de contar como ingresos o demanda ML; no
hay anulación parcial ni devoluciones.

El formato actual no contiene un identificador de ticket. Por ello, todas las
filas históricas de una misma fecha se agrupan en una venta, cuyo detalle
conserva productos, cantidades y precios. La interfaz lo explica y permite
expandir cada ID para consultar su contenido. Si se necesita conservar cada
ticket original, una versión futura del formato deberá incorporar un
`ticket_id` y definir su unicidad.

La venta manual utiliza el precio del catálogo en el momento de la operación,
bloquea los productos para evitar sobreventas y descuenta el stock agregado en
la misma transacción que crea los detalles y las salidas. Rechaza productos de
otro negocio, cantidades no positivas, productos repetidos y stock insuficiente.
La interfaz permite agregar varias líneas al mismo ticket, muestra precio,
disponibilidad, subtotal y total, y envía toda la venta como una única operación
atómica; no es necesario crear una venta separada por producto.
Una venta actual no se borra: se anula por completo mediante una operación
idempotente y auditada. Quedan pendientes devoluciones y reversión parcial.
La clave UUID por venta permite reintentar la misma solicitud sin duplicar ticket
ni salida de stock, incluso si dos solicitudes llegan a la vez.

## Catálogo y captura histórica manual

La gestión del catálogo permanece alineada con RF-1: usuario consulta y vende;
administrador y superadministrador crean, editan y dan de baja productos. El alta
exige nombre y precio no negativo, y siempre comienza con stock cero. Se evita crear o renombrar
otro producto al mismo nombre exacto dentro del negocio, porque la importación
histórica utiliza ese nombre para relacionar filas. La interfaz permite entradas
positivas y ajustes a un saldo objetivo con motivo. Una baja es lógica: el
producto permanece visible y admite ajustes, pero no ventas ni entradas nuevas.

Un administrador también puede transcribir ventas desde una libreta como un
ticket histórico con fecha común y una o varias líneas de producto, cantidad y
precio histórico. El precio se propone desde el catálogo, pero puede corregirse
para reflejar lo anotado. Esta operación:

- no descuenta ni ajusta existencias actuales;
- rechaza fechas futuras, productos repetidos y productos ajenos;
- calcula y conserva el total y cada precio histórico;
- requiere una clave idempotente para que un reintento no duplique el ticket;
- queda registrada en auditoría como `registrar_venta_historica_manual`.
