"""Perfil HTTP reproducible para medir IntelliStock en un entorno de prueba.

Ejemplo de lectura (no modifica datos):
  LOAD_TEST_PASSWORD='...' python scripts/load_test.py \
    --username load-admin --base-url http://127.0.0.1:8000 \
    --scenario reads --duration 30 --concurrency 4

El escenario ``idempotency`` escribe una venta por trabajador y requiere
``--allow-writes``. Úsalo solo con un negocio y productos creados para carga.
"""

from __future__ import annotations

import argparse
import json
import os
import statistics
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from time import monotonic, perf_counter
from uuid import uuid4

import httpx


@dataclass
class Sample:
    duration_ms: float
    status: int | None
    error: str | None = None


def percentil(valores: list[float], porcentaje: float) -> float:
    if not valores:
        return 0.0
    ordenados = sorted(valores)
    indice = min(len(ordenados) - 1, round((porcentaje / 100) * (len(ordenados) - 1)))
    return ordenados[indice]


def una_peticion(client: httpx.Client, method: str, path: str, **kwargs) -> Sample:
    inicio = perf_counter()
    try:
        respuesta = client.request(method, path, **kwargs)
        return Sample(
            duration_ms=(perf_counter() - inicio) * 1000,
            status=respuesta.status_code,
            error=None if respuesta.is_success else f"HTTP {respuesta.status_code}",
        )
    except httpx.HTTPError as exc:
        return Sample(
            duration_ms=(perf_counter() - inicio) * 1000,
            status=None,
            error=type(exc).__name__,
        )


def ejecutar_trabajador(args, termina: float) -> list[Sample]:
    muestras: list[Sample] = []
    with httpx.Client(base_url=args.base_url, timeout=args.timeout) as client:
        inicio_login = perf_counter()
        try:
            respuesta = client.post(
                "/auth/login",
                json={"username": args.username, "password": args.password},
            )
            login_sample = Sample(
                duration_ms=(perf_counter() - inicio_login) * 1000,
                status=respuesta.status_code,
                error=None if respuesta.is_success else f"HTTP {respuesta.status_code}",
            )
            muestras.append(login_sample)
            if not respuesta.is_success:
                return muestras
            csrf = respuesta.json()["csrf_token"]
        except (httpx.HTTPError, ValueError, KeyError) as exc:
            muestras.append(Sample(
                duration_ms=(perf_counter() - inicio_login) * 1000,
                status=None,
                error=type(exc).__name__,
            ))
            return muestras

        while monotonic() < termina:
            headers = {"X-CSRF-Token": csrf}
            if args.scenario == "reads":
                muestras.append(una_peticion(
                    client, "GET", f"/productos/?negocio_id={args.negocio_id}"
                ))
                muestras.append(una_peticion(
                    client, "GET", f"/ventas/?negocio_id={args.negocio_id}"
                ))
            else:
                clave = str(uuid4())
                cuerpo = {
                    "negocio_id": args.negocio_id,
                    "detalles": [{
                        "producto_id": args.producto_id,
                        "cantidad": args.cantidad,
                    }],
                }
                muestras.append(una_peticion(
                    client, "POST", "/ventas/",
                    headers={**headers, "Idempotency-Key": clave},
                    json=cuerpo,
                ))
                # Simula pérdida de respuesta: el reintento no debe crear otra venta.
                muestras.append(una_peticion(
                    client, "POST", "/ventas/",
                    headers={**headers, "Idempotency-Key": clave},
                    json=cuerpo,
                ))
    return muestras


def resumen(muestras: list[Sample], duracion: float) -> dict:
    latencias = [m.duration_ms for m in muestras]
    errores = [m for m in muestras if m.error]
    return {
        "solicitudes": len(muestras),
        "errores": len(errores),
        "tasa_error": round(len(errores) / len(muestras), 4) if muestras else 0,
        "solicitudes_por_segundo": round(len(muestras) / duracion, 2) if duracion else 0,
        "latencia_ms": {
            "promedio": round(statistics.mean(latencias), 2) if latencias else 0,
            "p50": round(percentil(latencias, 50), 2),
            "p95": round(percentil(latencias, 95), 2),
            "p99": round(percentil(latencias, 99), 2),
        },
        "por_estado": {
            str(status): sum(1 for muestra in muestras if muestra.status == status)
            for status in sorted({m.status for m in muestras if m.status is not None})
        },
    }


def argumentos():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--username", required=True)
    parser.add_argument("--password", default=os.getenv("LOAD_TEST_PASSWORD"))
    parser.add_argument("--negocio-id", type=int, required=True)
    parser.add_argument("--scenario", choices=("reads", "idempotency"), default="reads")
    parser.add_argument("--producto-id", type=int, default=1)
    parser.add_argument("--cantidad", type=int, default=1)
    parser.add_argument("--duration", type=float, default=30)
    parser.add_argument("--concurrency", type=int, default=4)
    parser.add_argument("--timeout", type=float, default=10)
    parser.add_argument("--allow-writes", action="store_true")
    args = parser.parse_args()
    if not args.password:
        parser.error("Usa --password o LOAD_TEST_PASSWORD")
    if args.scenario == "idempotency" and not args.allow_writes:
        parser.error("idempotency modifica datos: añade --allow-writes")
    if args.concurrency < 1 or args.duration <= 0:
        parser.error("duration y concurrency deben ser positivos")
    return args


def main():
    args = argumentos()
    inicio = monotonic()
    termina = inicio + args.duration
    with ThreadPoolExecutor(max_workers=args.concurrency) as executor:
        resultados = list(executor.map(
            lambda _: ejecutar_trabajador(args, termina),
            range(args.concurrency),
        ))
    muestras = [muestra for trabajador in resultados for muestra in trabajador]
    print(json.dumps(resumen(muestras, monotonic() - inicio), indent=2))


if __name__ == "__main__":
    main()
