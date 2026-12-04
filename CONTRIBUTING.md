# Contribuir a IntelliStock

IntelliStock es un prototipo. Mantén cada cambio acotado y no presentes el
proyecto como listo para producción.

## Antes de abrir un cambio

1. Crea una rama o worktree desde `main`.
2. No incluyas `.env`, credenciales, cookies, dumps ni modelos generados.
3. Conserva las reglas de dominio documentadas en `AGENTS.md` y
   `docs/requisitos.md`.
4. Incluye pruebas para el comportamiento modificado.

## Verificación local

Backend:

```bash
cd backend
python -m pip install -r requirements-dev.txt
ruff check backend scripts
python -m pytest -q
alembic check
```

Frontend:

```bash
cd frontend
npm ci
npm run test
npm run lint
npm run build
```

No ejecutes semillas demo sobre negocios que ya contienen ventas y no borres
volúmenes de Docker como parte de una prueba.
