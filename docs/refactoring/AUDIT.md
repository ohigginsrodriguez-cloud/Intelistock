# Auditoría inicial — refactorización de producto, arquitectura y UX

Fecha: 2026-12-09 · Rama: `refactor/product-architecture-ux` · Base: `81abc10`.

Clasificación: **Defecto confirmado**, **Riesgo de seguridad**, **Problema
UX**, **Preocupación arquitectónica**, **Limitación de producto**,
**Hipótesis no verificada**. Prioridades P0–P3 según el encargo.

## 1. Línea base (antes de cambiar código)

| Comprobación | Comando | Resultado |
| --- | --- | --- |
| Backend sin PostgreSQL | `pytest -q` (desde `backend/`) | 177 pasan, 24 omitidas |
| Backend con PostgreSQL efímero | `DATABASE_URL=… alembic upgrade head && alembic check && pytest -q` | 201 pasan; `alembic check` sin diferencias |
| Ruff | `ruff check backend scripts` | Sin hallazgos |
| Frontend pruebas | `npm run test` | 65 pasan (14 archivos) |
| Frontend lint/build | `npm run lint && npm run build` | OK; JS 337 KB (98 KB gzip), CSS 63 KB |
| Dependencias npm | `npm audit --audit-level=high` | 0 vulnerabilidades |

PostgreSQL de pruebas: contenedor independiente `intelistock-refactor-pg`
(puerto 55432). El stack Docker del usuario no se tocó.

## 2. Inventario

- **Backend** (FastAPI, ~4 500 líneas): `main.py`, `routers/` (7), `service/`
  (14), `security/` (dependencias HTTP y política pura), `models/` (ORM y
  Pydantic), `ml/src/` (preprocesamiento, entrenamiento, inferencia), `worker.py`,
  18 migraciones Alembic, 16 archivos de prueba.
- **Frontend** (React 19 + Vite, JavaScript, ~4 900 líneas + 4 000 de CSS):
  `App.jsx` con navegación por estado, 11 páginas, 4 componentes, cliente
  `routes/api.js`, 22 hojas CSS en capas (`*-ux.css` sobre las originales).
- **Infra**: Compose dev/prod, Nginx, Caddy, CI en GitHub Actions, scripts de
  backup/restauración y pruebas de carga.

## 3. Hallazgos

### Seguridad y autorización

| ID | Tipo | P | Hallazgo | Evidencia |
| --- | --- | --- | --- | --- |
| S1 | Riesgo de seguridad confirmado | **P0** | El privilegio global de plataforma se deriva de **cualquier** membresía `superadministrador`. `provisionar_negocio` crea esa membresía para cada dueño aprovisionado, por lo que todo negocio dado de alta con `provision_business.py` obtiene acceso de plataforma (listar/suspender otros negocios, emitir invitaciones). Además, un superadministrador de negocio puede asignar ese rol a otra cuenta desde *Integrantes*, otorgando acceso global mediante un rol de negocio. | `service/provisioning_service.py:87`, `service/auth_service.py` (`datos_sesion`), `security/dependencies.py` (`exigir_superadministrador`), `routers/auth.py` (`_puede_asignar`) |
| S2 | Preocupación arquitectónica | P1 | Dos implementaciones de la comprobación de superadministrador. | `routers/auth.py::_exigir_superadministrador`, `security/dependencies.py::exigir_superadministrador` |
| S3 | Defecto confirmado | P2 | `GET /ventas/{id}` y `GET/PATCH /productos/{id}` responden distinto para «no existe» y «existe en otro negocio» (mensaje 404 diferente), un oráculo de existencia menor. | `routers/ventas.py::obtener_venta`, `routers/productos.py` |
| S4 | Riesgo | P2 | Exportaciones CSV sin neutralizar fórmulas (`=`, `+`, `-`, `@`). | `frontend/src/utils/exportReport.js` |
| S5 | Riesgo | P2 | No hay protección backend contra retirar o degradar al último administrador de un negocio. | `routers/auth.py::cambiar_rol/quitar_integrante` |
| S6 | Riesgo | P2 | CI ignora vulnerabilidades (`npm audit … \|\| true`). Hoy hay 0. | `.github/workflows/ci.yml` |
| S7 | Limitación | P2 | Sin MFA ni step-up para administración de plataforma; límite de login por cuenta + Nginx por IP. | — |

### Integridad de datos y dominio

| ID | Tipo | P | Hallazgo | Evidencia |
| --- | --- | --- | --- | --- |
| D1 | Defecto confirmado | P1 | Los agregados diarios importados se cuentan como «ventas/tickets» en el resumen del negocio y en la plataforma. La semilla demo crea agregados diarios como ventas `actual`. | `negocio_service.resumen_negocio`, `_conteos_negocios`, `seed_demo.py:157` |
| D2 | Defecto confirmado | P1 | El lote semanal del calendario **sobrescribe** fechas ya registradas (excepciones). | `negocio_service.aplicar_calendario_lote` |
| D3 | Limitación | P1 | No existe horario semanal persistente; cada rango futuro debe materializarse fecha por fecha. Fechas futuras sin registro bloquean la predicción operativa. | `calendario_operativo`, `pipeline_service._calendario_futuro` |
| D4 | Defecto confirmado | P2 | Calendario acepta `cerrado` con minutos > 0 y minutos > 1440 en fecha puntual. | `schemas.CalendarioOperativoUpsert` |
| D5 | Limitación | P2 | La conciliación de importaciones depende solo del nombre exacto del producto; no hay SKU. | `etl_service`, `importacion_ventas_service` |
| D6 | Limitación | P2 | La deduplicación de importaciones es solo por SHA-256 del archivo. | `importaciones_ventas.uq_importaciones_ventas_archivo` |
| D7 | Limitación | P2 | Las importaciones no guardan nombre de archivo, autor ni fecha; no hay historial consultable. | `ImportacionVentas` |
| D8 | Limitación | P2 | `ventas` no registra quién la capturó (solo la bitácora). | `Venta` |
| D9 | Defecto confirmado | P2 | El precio usado en la venta es el del catálogo al confirmar; si cambió desde que la persona lo vio, se registra sin aviso. | `ventas_service.registrar_venta` |
| D10 | Correcto (preservar) | — | Venta actual: bloqueo de filas en orden estable, idempotencia por clave UUID + huella, Decimal en servidor, restricciones CHECK de stock y anulación. | `ventas_service`, `ciclo_vida_service`, `db_models` |

### Frontend y UX

| ID | Tipo | P | Hallazgo | Evidencia |
| --- | --- | --- | --- | --- |
| F1 | Defecto confirmado | **P1** | Venta nueva preselecciona el primer producto con stock; al agregar línea se elige un producto arbitrario; tras registrar se vuelve a preseleccionar. Lo mismo en captura histórica. | `HistoricalPage.jsx:126-149, 176-177, 193-204, 271-276` |
| F2 | Defecto confirmado | P1 | Filas dinámicas con `key={index}`. | `HistoricalPage.jsx:498, 558` |
| F3 | Defecto confirmado | P1 | «Exportar CSV» de ventas exporta solo la página cargada (10 filas). | `HistoricalPage.jsx:405-418` |
| F4 | Defecto confirmado | P1 | «Mi cuenta» es inaccesible si el negocio está suspendido para un no superadministrador sin negocio, y la cuenta sin negocios no tiene acceso a su perfil. | `App.jsx:127-151, 171` |
| F5 | Defecto confirmado | P1 | Métrica de plataforma «Suspendidos / por vencer» = total − activos; no calcula proximidad de vencimiento. | `PlatformAdminPage.jsx` |
| F6 | Defecto confirmado | P2 | Tablero con temporizador artificial «Actualizado» (2 s) y descarga del catálogo completo para calcular métricas. | `App.jsx::handleRefresh`, `DashboardPage.jsx` |
| F7 | Problema UX | P2 | Botón de notificaciones sin funcionalidad («Alertas aún no configuradas») y avatar que abre un modal informativo. | `Topbar.jsx` |
| F8 | Problema UX | P2 | «Confianza alta/media» presentada al usuario; en entrenamiento deriva del conteo de observaciones y en inferencia de una razón MAE/promedio sin validación. | `ml/src/train.py::_confianza`, `predict.py`, `PredictionsPage.jsx` |
| F9 | Preocupación arquitectónica | P1 | Navegación por cadena `activeView`; sin URL, sin back/forward, sin deep links. | `App.jsx` |
| F10 | Preocupación arquitectónica | P1 | Plataforma dentro del shell de negocio. | `Sidebar.jsx`, `PlatformAdminPage.jsx` |
| F11 | Preocupación arquitectónica | P2 | Componentes sobredimensionados: `HistoricalPage` 798 líneas/30+ estados; `PredictionsPage` 563; `ProductsPage` 503; `OperationalCalendarPage` 319. | — |
| F12 | Preocupación arquitectónica | P2 | Patrón repetido `useEffect`+banderas de carga+contadores de recarga; sin caché ni invalidación. | Todas las páginas |
| F13 | Preocupación arquitectónica | P2 | 22 hojas CSS en dos capas (`*.css` + `*-ux.css`) con sobrescrituras. | `src/styles/` |
| F14 | Problema UX | P2 | El historial de cobertura comparte pantalla con el horario; «Este mes» aplica desde hoy hasta fin de mes. | `OperationalCalendarPage.jsx` |
| F15 | Problema UX | P2 | `ErrorBoundary` con estilos en línea y gradientes; única frontera para toda la app. | `ErrorBoundary.jsx` |
| F16 | Problema UX | P3 | SKU ficticio `PROD-{id}` mostrado como si fuera un código comercial. | `api.js::normalizarProducto`, `ProductPicker.jsx` |

### Machine Learning

| ID | Tipo | P | Hallazgo |
| --- | --- | --- | --- |
| M1 | Confirmado | P1 | Los lags (`venta_lag_1/7/14`) y la media móvil son por **observación operativa**, no por día calendario, porque se eliminan días cerrados antes del `shift`. Entrenamiento e inferencia usan la misma semántica. |
| M2 | Confirmado | P2 | No hay comparación contra líneas base; Random Forest se elige solo por tener ≥ 20 observaciones. La validación es de un paso, no del horizonte expuesto (15/30). |
| M3 | Limitación | P2 | Ventas censuradas por falta de stock no se modelan; un cero puede no significar demanda cero. |
| M4 | Correcto (preservar) | — | `shift(1)` antes de rolling (sin fuga), `TimeSeriesSplit`, publicación atómica de artefactos, rutas confinadas a `MODELS_DIR`, lease + heartbeat del worker. |
| M5 | Riesgo | P3 | `joblib.load` deserializa pickle; aceptable solo porque los artefactos los escribe el worker en un volumen controlado. |

### Operación

| ID | Tipo | P | Hallazgo |
| --- | --- | --- | --- |
| O1 | Limitación | P2 | El backup incluye solo PostgreSQL; no `ml_models`. Documentado en `operacion_postgres.md`. |
| O2 | Correcto | — | `/live`, `/ready`, `/health` consultan la base de datos realmente. |

## 4. Hallazgos preliminares del encargo

| Hallazgo preliminar | Resultado |
| --- | --- |
| Tamaños de `HistoricalPage`/`PredictionsPage`/`ProductsPage`/`OperationalCalendarPage` | Confirmado (798/563/503/319) |
| `activeView` en `App.jsx` | Confirmado |
| Autoselección de producto y líneas arbitrarias | Confirmado (F1) |
| Claves por índice | Confirmado (F2) |
| Exportación solo de la página | Confirmado (F3) |
| Temporizador artificial en tablero | Confirmado (F6) |
| Tablero descarga productos | Confirmado (F6) |
| Cuenta dependiente del negocio | Confirmado (F4) |
| Avatar con modal informativo / notificaciones sin función | Confirmado (F7) |
| CSS con capas de sobrescritura | Confirmado (F13) |
| Plataforma comparte layout | Confirmado (F10) |
| Privilegios globales derivados de membresías | Confirmado y agravado (S1) |
| Métrica «por vencer» incorrecta | Confirmado (F5) |
| Calendario por defecto con 7 días abiertos | Confirmado (`configuracionInicial`) |
| Horario que requiere reaplicarse por rango | Confirmado (D3) |
| Lote que sobrescribe excepciones | Confirmado (D2) |
| Cobertura mezclada con calendario | Confirmado (F14) |
| Conciliación por nombre | Confirmado (D5) |
| Agregados contados como tickets | Confirmado (D1) |
| Hash de archivo como única deduplicación | Confirmado (D6) |
| Confianza por conteo de observaciones | Confirmado (F8) |
| Lags como observaciones operativas | Confirmado (M1) |
| RF sin superioridad demostrada | Confirmado (M2) |
| Sesgo por quiebres de stock | Confirmado como limitación (M3) |
| Comprobación de plataforma duplicada | Confirmado (S2) |
| `npm audit … \|\| true` | Confirmado (S6) |


## 5. Resolución (auditoría final, 2026-12-10)

| ID | Estado | Cómo / dónde |
| --- | --- | --- |
| S1 | Resuelto | `usuarios.es_admin_plataforma`; migración 19 excluye dueños aprovisionados, admite lista explícita, audita y exige revisión (`docs/operations/PLATFORM_ADMIN_MIGRATION.md`) |
| S2 | Resuelto | Una sola política `exigir_admin_plataforma` |
| S3 | Resuelto | Venta, producto y trabajo ajenos responden igual que inexistentes |
| S4 | Resuelto | CSV neutralizado en servidor y cliente |
| S5 | Resuelto | Backend impide quedar sin administradores |
| S6 | Resuelto | `npm audit` bloqueante + `pip-audit` en CI; política en `SECURITY_POLICY.md` |
| S7 | Documentado | MFA pendiente antes de producción |
| D1 | Resuelto | `ventas.origen`; tickets solo de caja |
| D2 | Resuelto | Lote preserva excepciones salvo solicitud explícita |
| D3 | Resuelto | Horario semanal versionado y calendario efectivo compartido |
| D4 | Resuelto | Validación de minutos y estados |
| D5 | Resuelto | SKU por negocio y conciliación por SKU |
| D6 | Mitigado | Aviso de posibles duplicados; sin ticket no hay certeza |
| D7 | Resuelto | Historial y detalle de importaciones |
| D8 | Resuelto | `ventas.registrada_por` |
| D9 | Resuelto | 409 `precio_cambiado` |
| F1–F16 | Resueltos | Frontend reescrito (ver `docs/architecture/FRONTEND.md`) |
| M1 | Documentado | Rezagos por observación operativa (`docs/ml/FORECASTING.md`) |
| M2 | Resuelto | Backtest multipaso contra líneas base |
| M3 | Documentado | Advertencia en la interfaz |
| M5 | Mitigado | Carga solo de artefactos registrados y confinados |
| O1 | Resuelto | Backup v2 con modelos, manifiesto y sumas; formato alineado con el restaurador |

Hallazgos adicionales de la auditoría final, corregidos: backup incompatible con
`restore_postgres.sh`; función de borrado físico de ventas sin uso
(`eliminar_venta`); la CSP de Nginx bloqueaba la fuente externa y el script en
línea del tema; semilla demo con fechas UTC y ventas «actuales» que eran
agregados; contrastes insuficientes (primario, peligro en oscuro, mapa de días);
desbordamiento de tablas en móvil; input de archivo sin nombre accesible;
oráculo de existencia en `GET /ml/trabajos/{id}`.

## 6. Seguimiento priorizado

| P | Pendiente |
| --- | --- |
| P1 | Ejecutar en el despliegue real la revisión de accesos de plataforma tras migrar |
| P1 | Simulacro completo de recuperación en staging (`restore_postgres.sh`) y medir RPO/RTO |
| P1 | MFA o reautenticación para la administración de plataforma |
| P2 | Rate limit distribuido; recuperación de contraseña autoservicio |
| P2 | `response_model` en todas las rutas y generación de tipos desde OpenAPI (ADR 0006) |
| P2 | Zona horaria y moneda por negocio |
| P2 | Prueba con lectores de pantalla y usuarios; pruebas de carga |
| P3 | Protección de cambios sin guardar en formularios de producto y horario |
| P3 | Candidatos adicionales de predicción (Croston/ETS) con datos intermitentes |
