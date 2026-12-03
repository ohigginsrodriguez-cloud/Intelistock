# Resultados de carga — 2026-12-02

Medición local sobre Compose, con el fixture `LOAD_TEST_*`, PostgreSQL
existente y el commit de aplicación desplegado en ese momento. Cada escenario
duró 10 segundos salvo el escenario de idempotencia, que duró 3 segundos.

## Lecturas

| Concurrencia | Solicitudes | Req/s | Promedio ms | p50 ms | p95 ms | p99 ms | Errores |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 2.597 | 259,68 | 3,82 | 3,64 | 5,29 | 6,82 | 0 |
| 4 | 3.656 | 365,25 | 10,88 | 10,35 | 14,18 | 18,31 | 0 |
| 8 | 3.496 | 348,86 | 22,78 | 21,30 | 30,16 | 40,15 | 0 |
| 16 | 3.232 | 321,35 | 49,42 | 44,92 | 63,72 | 148,25 | 0 |

El escenario consultó productos y ventas. En este entorno, la latencia y el
p99 empeoran claramente a partir de 8–16 trabajadores, aunque no hubo errores
HTTP.

## Reintentos idempotentes

Con 2 trabajadores durante 3 segundos:

- 602 solicitudes, 0 errores.
- 300 ventas creadas y 300 reintentos de las mismas claves.
- 300 movimientos de inventario, no 600.
- Stock del producto de prueba: 10.000 → 9.700.
- Respuestas: 300 `201` de creación y 300 `200` de recuperación.

El fixture fue eliminado después y se verificó que no quedaran negocios,
usuarios, productos ni ventas con prefijo de carga.

## Límites de esta medición

No se registraron CPU, memoria, conexiones PostgreSQL ni I/O del host. La
prueba no demuestra el SLA de 99,9 %, ni representa un despliegue productivo,
ni reemplaza una prueba sostenida de disponibilidad. Falta repetirla en el
entorno objetivo con monitoreo de infraestructura y una ventana de observación
definida.
