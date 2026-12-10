# Cobertura de regresión del frontend: antes y después

Línea base: commit `81abc10` (antes de la refactorización), **65 pruebas** en 14
archivos JSX. Tras la refactorización había 41; tras la estabilización hay
**75 unitarias/integración** en 9 archivos, más **9 E2E** con Playwright y axe.
El número bajó porque la suite anterior probaba pantallas y mecanismos que ya no
existen (pestañas, menús contextuales propios, paginación en cliente, aplicación
de horario a rangos); lo que importa es qué **comportamientos** siguen cubiertos.

Leyenda: **U** unitaria, **I** integración de UI (rutas, API simulada),
**E** E2E en navegador real contra el backend.

## Mapa de comportamientos de la suite anterior

| # | Prueba anterior | Estado | Prueba actual |
| --- | --- | --- | --- |
| 1–4 | Sidebar: administración y Plataforma según rol; Plataforma sin negocio | Cubierto | I `navigation.test.tsx` (operador, admin de negocio, consola independiente); E operador |
| 5 | Modal: aísla fondo y devuelve foco | Cubierto | U `Dialog.test.tsx` |
| 6 | ProductPicker: filtra y elige con teclado | Cubierto y ampliado | I `ProductPicker.test.tsx` (6 casos: lector, datos obsoletos, desorden, flechas, vacío, sin existencias) |
| 7 | ProductPicker excluye productos ya usados | Obsoleto | Ahora agregar de nuevo suma cantidad: U `cart.test.ts` |
| 8–12 | `routes/api.js`: método, cuerpo, query y token en la ruta | Cubierto | U `client.test.ts` (CSRF, query); I activación (token codificado en la ruta); contrato de rutas contra el backend (`backend/tests`) |
| 10 | Activación sin CSRF viejo | **Regresión encontrada y corregida** | I `regression.test.tsx` (el cliente enviaba el token de otra sesión en rutas públicas) |
| 13–15 | Activación: token de URL, negocio sugerido, invitación inválida | Cubierto | I `regression.test.tsx` |
| 16 | Predicción con días calendario por defecto | **Sin aserción explícita** | La consulta usa `calendario` por defecto; P3 |
| 17–18 | Enteros y sin nombres técnicos | Cubierto | I `features.test.tsx` («13 u.», sin «confianza») |
| 19 | Sin cero inventado cuando faltan datos | Cubierto | I `regression.test.tsx` |
| 20 | Motivos accionables | **Sin prueba de UI** | Backend genera los motivos; la UI los lista; P3 |
| 21 | Página usable si falla el diagnóstico | Cubierto | I `regression.test.tsx`; encontró que un valor de suficiencia desconocido rompía la pantalla (corregido) |
| 22 | Calcula todos, ordena y exporta | Parcial | Cálculo de todos: I. Exportación local de predicciones: **sin prueba** (P3) |
| 23 | Recarga diagnóstico al completar entrenamiento | **Sin prueba** | Comportamiento vigente (invalidación al cambiar el estado del trabajo); P3 |
| 24–26 | Fechas locales, sumar días, fin de mes | Cubierto | U `lib.test.ts` |
| 27 | Suscripción suspendida o vencida bloquea | Cubierto | I cuenta con negocio suspendido; backend `test_auth` |
| 28–29 | Stock inicial opcional (cero si se omite) | **Sin prueba de UI** | Backend cubre la creación; P3 |
| 30–31 | Entrada solo para productos activos | Cubierto | I `regression.test.tsx`; E entrada |
| 32 | Ajustar producto inactivo | Cubierto (permitido) | Menú «Ajustar existencias» habilitado; backend |
| 33–34 | Confirmación al bajar existencias; motivo obligatorio | Cubierto | I `regression.test.tsx` |
| 35 | Conserva la clave al reintentar | Cubierto | I `regression.test.tsx` (entrada); I venta |
| 36 | Estado y saldo accesibles | Cubierto | E axe en Inventario |
| 37 | Limpia operaciones al cambiar de negocio | Cubierto por diseño | Claves de consulta con el negocio; I negocio ajeno sin datos |
| 38–40 | Foco del formulario, menú con Escape, error de baja en el modal | Parcial | U `Dialog.test.tsx`; menú: E axe. Error de baja: **sin prueba** (P3) |
| 41–42 | Explicación de roles (incl. superadministrador) | Obsoleto/Cubierto | Ya no existe rol superadministrador de negocio; explicación en Equipo: E axe |
| 43 | Cuenta sin administración de plataforma | Cubierto | I menú de perfil; I cuenta sin negocios |
| 44–46 | Contraseña: contrato, no coincide, error conserva | Cubierto | I `regression.test.tsx` |
| 47 | Pestañas de ventas | Obsoleto | Rutas independientes: I navegación |
| 48 | Ocultar opciones históricas al operador | Cubierto | I `regression.test.tsx` (URL directa protegida) |
| 49 | Error de carga del historial | Cubierto por componente común | `ErrorState`; E |
| 50–52 | Paginación de 10 en cliente; reinicio | Sustituido | I paginación en servidor con filtros en URL (`features.test.tsx`) |
| 53 | Máximo de fecha histórica local | Cubierto | U `lib.test.ts` (fecha local del negocio) |
| 54 | KPI de plataforma y vigencia | Cubierto | I consola; backend métricas |
| 55 | Generar invitación | **Sin prueba de UI** | Backend `test_refactor_api`; P3 |
| 56–57 | Suspender con confirmación; cancelar no suspende | Cubierto | I `regression.test.tsx` |
| 58 | Precio de venta no es costo | Cubierto | Backend tablero («valor de venta potencial»); E axe |
| 59–60 | Calendario y cobertura | Cubierto | E horario y calendario; I horario sin días preseleccionados |
| 61 | Guardar fecha sin minutos vacíos | Cubierto | Backend validación de minutos; E excepción |
| 62–63 | Aplicar horario a 30 días; «este mes» | Obsoleto | Horario semanal persistente versionado |
| 64–65 | Confirmar cobertura; rango invertido | Cubierto | I `regression.test.tsx` (invertido); backend confirmación |

## Pruebas nuevas por hallazgo de la estabilización

| Hallazgo | Pruebas |
| --- | --- |
| Migración de privilegios cerrada | Backend: 5 ramas en PostgreSQL + revocación con sesión abierta |
| Ciclo de envío de ventas | I `NewSalePage.test.tsx`: congelado, recuperación tras recarga (respuesta perdida), reintento con misma clave, liberar tras 404, rechazo definitivo, otra pestaña, aislamiento por cuenta/negocio; backend: respuesta perdida tras commit y aislamiento del endpoint |
| ProductPicker | I `ProductPicker.test.tsx` (6) + U `resolveEnter` (3) |
| Cliente HTTP | U `client.test.ts` (+8: cuerpo con tiempo límite, señal cancelada, JSON inválido, forma, total ausente, cancelación vs. red, error ilegible) |
| Backup | `scripts/backup_test/run.sh` (11 comprobaciones de punta a punta) |

## Huecos que permanecen (P3)

Días calendario por defecto y motivos en Predicciones, exportación CSV de predicciones, recarga del diagnóstico al terminar un
entrenamiento, stock inicial por defecto en el formulario de producto, error de
baja dentro del diálogo y creación de invitaciones desde la consola. Todos tienen
cobertura en el backend; falta la prueba de interfaz.
