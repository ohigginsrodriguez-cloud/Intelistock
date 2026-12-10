# ADR 0004: TanStack Query para estado de servidor

Estado: aceptada (2026-12-09).

**Contexto.** Cada página repetía `useEffect`, banderas y contadores de recarga.
**Decisión.** TanStack Query con claves por negocio, invalidación tras
mutaciones, sin reintentos de escrituras ni actualizaciones optimistas en dinero
o inventario; limpieza total al cerrar sesión.
**Alternativas.** Redux/RTK Query (más ceremonia, sin necesidad de estado global
de cliente); SWR (menos control de mutaciones).
**Consecuencias.** Menos código y caché coherente; las claves deben incluir
siempre el negocio.
