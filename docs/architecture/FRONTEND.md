# Frontend

React 19 + Vite + TypeScript estricto (`strict`, `noUncheckedIndexedAccess`).

```
src/
├── app/        composición: App (proveedores), router, layouts, guards, páginas de estado
├── features/   auth, account, dashboard, sales, inventory, forecasting, imports, settings, platform
│   └── <feature>/ api.ts · pages/ · components/ · model/ · labels.ts · index.ts (API pública)
├── shared/     api (cliente, tipos, claves), components, context, hooks, lib, styles
└── test/       configuración y arnés de pruebas
```

## Reglas de dependencia (verificadas por ESLint)

- `app` → `features` → `shared`. `shared` no importa `features` ni `app`
  (`no-restricted-imports`).
- Una feature usa de otra solo su API pública: `index.ts` (p. ej.
  `@/features/inventory` exporta `ProductPicker`) o su `api.ts`.
- Los contextos (sesión, negocio, tema, avisos) están en `shared/context`; los
  proveedores en `app/providers`.
- Imports con alias `@/`; sin rutas relativas que crucen features.

## Rutas

React Router 8 con `createBrowserRouter` (ADR 0003). Layouts independientes:
`BusinessLayout`, `PlatformLayout`, `AccountLayout`, más las pantallas de
acceso. Guardas `RequireAuth`, `RequireAnonymous`, `RequirePlatformAdmin`,
`RequireBusinessAdmin` (solo UX: el backend decide). Cada página se carga de
forma diferida; cada shell tiene frontera de errores por ruta y migas desde
`handle.crumb`. 404 dentro y fuera de los shells.

## Estado

- Servidor: TanStack Query (ADR 0004). Claves en `shared/api/keys.ts`; las de
  negocio empiezan con `['negocio', id]`. Al cerrar sesión o expirar se eliminan
  todas las consultas privadas. Reintentos solo en lecturas ante red/503; las
  mutaciones no se reintentan. Sin actualizaciones optimistas en dinero o stock.
- Sesión: consulta `['session']` expuesta por `AuthProvider`.
- URL: filtros, orden y paginación (`useUrlState`).
- Local: formularios y carrito (`features/sales/model/cart.ts`, reductor puro).

## Cliente API

`shared/api/client.ts`: cookie de sesión, CSRF en escrituras,
`Idempotency-Key`, cancelación por `AbortSignal`, tiempo límite, `ApiError` con
`kind`, `code`, datos y errores por campo, `resultadoIncierto` para
red/timeout/5xx, `apiPage` (lee `X-Total-Count`) y `apiDownload`. Sin `fetch`
fuera de este archivo. Los contratos están tipados a mano en `shared/api/types.ts`
y `backend/tests/test_frontend_api_contract.py` verifica que toda ruta llamada
exista en FastAPI (ADR 0006).

## Pruebas

Vitest + Testing Library (unidad e integración con el router real y `fetch`
simulado) y Playwright + axe (E2E). Ver `docs/operations/DEVELOPMENT.md`.
