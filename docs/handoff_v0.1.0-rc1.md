# Handoff de v0.1.0-rc1

> Documento histórico fechado el 3 de diciembre de 2026. Conserva la evidencia
> y decisiones del candidato en ese momento; no describe el estado vigente de
> `main`. Consulta el [README](../README.md) y el
> [changelog](../CHANGELOG.md).

## Estado

- Rama: `main`.
- Base del candidato: `origin/main` en `2f4b20d`.
- Cambios del candidato: 18 commits funcionales más este handoff.
- Tag local esperado: `v0.1.0-rc1`.
- Migración head: `20261203_08`.
- Push: pendiente de autorización.

## Arranque local

```bash
cp .env.example .env
docker compose up --build --wait --wait-timeout 120
curl --fail http://127.0.0.1:5173/api/health
```

En una base nueva, crea la primera cuenta desde una terminal interactiva:

```bash
docker compose exec api python bootstrap_admin.py --nombre-negocio "Mi negocio"
```

No existe una contraseña predeterminada.

## Verificación del candidato

```bash
docker compose run --rm --no-deps migrate alembic current
docker compose run --rm --no-deps migrate alembic check

cd frontend
npm ci
npm run lint
npm run build
```

Las pruebas Python requieren las dependencias de desarrollo:

```bash
cd backend
python -m pip install -r requirements-dev.txt
python -m pytest -q
```

La validación cerrada del candidato está registrada en
`docs/release_candidate_v0.1.0-rc1.md`.

## Operación

- Backup y restauración: `docs/operacion_postgres.md`.
- Carga reproducible: `docs/pruebas_carga.md`.
- Resultados locales: `docs/resultados_carga_2026-12-02.md`.
- Estado y decisiones: `docs/requisitos.md`.
- Límites ML: `backend/INTEGRACION_ML.md`.

## Publicación

Revisar antes:

```bash
git status --short --branch
git log --oneline origin/main..v0.1.0-rc1
git diff --check origin/main..v0.1.0-rc1
git show --no-patch --decorate v0.1.0-rc1
```

Solo con autorización explícita:

```bash
git push origin main
git push origin v0.1.0-rc1
```

No usar `--force`. Si el remoto cambió, detener la publicación y revisar la
divergencia antes de continuar.

## Regla de estabilización

El candidato solo acepta correcciones reproducibles del alcance incluido.
Almacenes, devoluciones, alertas, recuperación de acceso, rediseño visual y
garantías de precisión ML pertenecen a versiones posteriores.
