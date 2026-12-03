# Pruebas de carga

`scripts/load_test.py` mide solicitudes HTTP contra un entorno de prueba y
reporta solicitudes por segundo, errores y latencias p50/p95/p99. No crea
usuarios ni datos automáticamente.

## Fixture aislado

En una base de datos de prueba, prepara un negocio exclusivo. El comando
requiere confirmación explícita y no se ha de ejecutar contra producción:

```bash
DATABASE_URL='postgresql+psycopg://...' \
python scripts/load_test_fixture.py prepare \
  --confirm \
  --username load_test_admin \
  --password 'contraseña-de-prueba'
```

Guarda el `negocio_id` y los `producto_ids` que imprime. Al terminar, limpia
solo ese fixture:

```bash
DATABASE_URL='postgresql+psycopg://...' \
python scripts/load_test_fixture.py cleanup \
  --confirm \
  --negocio-id 123 \
  --username load_test_admin
```

La limpieza exige el prefijo `LOAD_TEST_` y se niega si ya existen ventas,
salvo que se añada explícitamente `--allow-sales` para un fixture creado por
esta prueba.

Los resultados de la primera ejecución local están en
[docs/resultados_carga_2026-12-02.md](resultados_carga_2026-12-02.md).

## Lecturas

Usa una cuenta de prueba con membresía explícita y el negocio correspondiente:

```bash
LOAD_TEST_PASSWORD='contraseña-de-prueba' \
python scripts/load_test.py \
  --base-url http://127.0.0.1:8000 \
  --username load-admin \
  --negocio-id 1 \
  --scenario reads \
  --duration 30 \
  --concurrency 4
```

El escenario `reads` consulta productos y ventas. La contraseña no se imprime
ni se guarda en el repositorio.

## Reintentos idempotentes

Este escenario modifica datos y solo se habilita explícitamente. Usa un
producto de carga con existencias suficientes y nunca el volumen real de un
negocio:

```bash
LOAD_TEST_PASSWORD='contraseña-de-prueba' \
python scripts/load_test.py \
  --base-url http://127.0.0.1:8000 \
  --username load-admin \
  --negocio-id 99 \
  --producto-id 123 \
  --scenario idempotency \
  --allow-writes \
  --duration 10 \
  --concurrency 2
```

Cada trabajador registra una venta y repite la misma solicitud con la misma
clave. El resultado esperado es una sola venta por clave, no dos descuentos.

## Interpretación

Las mediciones locales sirven para comparar cambios, no prueban por sí solas el
SLA de 99,9 % ni el objetivo de cinco segundos. Registrar junto con cada
resultado el commit, CPU, memoria, número de réplicas, PostgreSQL y tamaño de
los datos. Para una medición de disponibilidad hace falta además un despliegue,
monitoreo y una ventana de observación definidos.
