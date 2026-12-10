# Política de seguridad de dependencias y controles

## Vulnerabilidades en dependencias

| Ecosistema | Comprobación en CI | Umbral bloqueante |
| --- | --- | --- |
| npm (frontend) | `npm audit --audit-level=high` | Alta o crítica |
| Python (backend) | `pip-audit -r backend/requirements.txt` | Cualquier vulnerabilidad conocida |

- Una vulnerabilidad bloqueante se corrige actualizando la dependencia; no se
  ignora con `|| true`.
- Si no existe corrección, se registra una excepción en este archivo con:
  identificador, paquete, motivo, mitigación, responsable y **fecha de
  vencimiento** (máximo 30 días). Al vencer, el CI debe volver a bloquear.
- Dependabot (`.github/dependabot.yml`) propone actualizaciones semanales.
- Las versiones nuevas se adoptan después de al menos dos semanas de su
  publicación, salvo parches de seguridad.

### Excepciones vigentes

Ninguna (2026-12-10: `npm audit` sin hallazgos; `pip-audit` sin hallazgos).

## Controles de la aplicación

- Sesión en cookie HttpOnly `SameSite=Strict`; `COOKIE_SECURE=1` obligatorio en HTTPS.
- CSRF por encabezado `X-CSRF-Token` en toda escritura; verificación de origen en login.
- Argon2 para contraseñas; bloqueo por cuenta (5 fallos/15 min) y límite por IP en Nginx.
- Autorización siempre en backend (`security/dependencies.py`); la interfaz solo oculta.
- Escrituras críticas idempotentes (`Idempotency-Key`) y transaccionales con bloqueo de filas.
- CSV exportado con neutralización de fórmulas (servidor `core/csv_seguro.py`, cliente `shared/lib/csv.ts`).
- Logs sin URL concreta, query, cookies ni cuerpos; `X-Request-ID` para correlación.
- CSP de Nginx sin scripts en línea ni orígenes externos (fuente Inter autoalojada).

## Requisitos pendientes antes de producción

- MFA o reautenticación para la administración de plataforma (no implementado: un
  MFA incompleto daría falsa seguridad).
- Rate limit distribuido; el actual es por cuenta en PostgreSQL y por IP en Nginx.
- Recuperación de contraseña autoservicio (hoy `reset_password.py` en servidor).
- Política de retención y protección legal de datos personales.
