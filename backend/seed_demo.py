"""Siembra datos demo en un negocio vacío para probar el flujo de predicción.

Crea:
- Cuatro productos demo.
- Noventa días de ventas históricas.
- Calendario operativo y cobertura explícita para ese mismo intervalo.
- Calendario operativo de los próximos 30 días (domingos cerrados) para
  habilitar la predicción con horizonte operativo.

El entrenamiento debe solicitarse después desde la API o la interfaz para que
el worker publique un lote versionado con su lease.

Requiere que el negocio y una cuenta administradora ya existan. Se niega a
ejecutarse si el negocio tiene ventas para no alterar datos existentes.

Uso: python seed_demo.py --negocio-id 1
"""
import argparse
import random
from datetime import date, datetime, time, timedelta

from core.clock import ahora_utc
from database import SessionLocal
from models.db_models import (
    CalendarioOperativo,
    CoberturaHistorica,
    Membresia,
    Negocio,
    Producto,
    Venta,
    VentaDetalle,
)
from security.permissions import hoy_negocio

DIAS_HISTORIAL = 90
DIAS_FUTUROS = 30

DEMO_PRODUCTS = [
    {
        "nombre": "Cafe molido 250 g",
        "precio_unitario": 8.5,
        "stock_actual": 18,
        "venta_diaria_promedio": 5.0,
        "variabilidad": 2.0,
    },
    {
        "nombre": "Botella termica 750 ml",
        "precio_unitario": 14.0,
        "stock_actual": 64,
        "venta_diaria_promedio": 3.5,
        "variabilidad": 1.5,
    },
    {
        "nombre": "Kit cuidado facial",
        "precio_unitario": 22.0,
        "stock_actual": 142,
        "venta_diaria_promedio": 2.7,
        "variabilidad": 1.2,
    },
    {
        "nombre": "Libreta premium A5",
        "precio_unitario": 6.8,
        "stock_actual": 88,
        "venta_diaria_promedio": 2.1,
        "variabilidad": 1.0,
    },
]


def _cantidad_del_dia(promedio: float, variabilidad: float, fecha: date) -> int:
    factor_semana = 1.25 if fecha.weekday() in (4, 5) else 1.0
    cantidad = max(0, int(random.gauss(promedio, variabilidad) * factor_semana))
    return cantidad


def seed(negocio_id: int) -> None:
    db = SessionLocal()
    try:
        negocio = db.get(Negocio, negocio_id)
        if negocio is None:
            raise RuntimeError(
                "El negocio no existe. Crea primero la cuenta inicial con "
                "bootstrap_admin.py."
            )

        ya_hay_ventas = db.query(Venta).filter(Venta.negocio_id == negocio_id).count()
        if ya_hay_ventas > 0:
            raise RuntimeError(
                f"El negocio ya tiene {ya_hay_ventas} ventas. "
                "La semilla solo se ejecuta sobre un negocio vacío."
            )

        actor = (
            db.query(Membresia)
            .filter(
                Membresia.negocio_id == negocio_id,
                Membresia.rol == "administrador",
            )
            .order_by(Membresia.membresia_id)
            .first()
        )
        if actor is None:
            raise RuntimeError(
                "El negocio necesita una cuenta administradora para registrar "
                "la cobertura demo."
            )

        productos = []
        for datos in DEMO_PRODUCTS:
            producto = (
                db.query(Producto)
                .filter(
                    Producto.negocio_id == negocio_id,
                    Producto.nombre == datos["nombre"],
                )
                .first()
            )
            if producto is None:
                producto = Producto(
                    negocio_id=negocio_id,
                    categoria_id=None,
                    nombre=datos["nombre"],
                    precio_unitario=datos["precio_unitario"],
                    stock_actual=datos["stock_actual"],
                )
                db.add(producto)
                db.flush()
                print(f"Producto {producto.producto_id} '{producto.nombre}' creado.")
            else:
                print(f"Producto {producto.producto_id} '{producto.nombre}' ya existia.")
            productos.append((producto, datos))

        # Fecha local del negocio; el día en curso no está completo y no se siembra.
        hoy = hoy_negocio()
        fecha_desde = hoy - timedelta(days=DIAS_HISTORIAL)
        fecha_hasta = hoy - timedelta(days=1)
        total_detalles = 0
        for dia_atras in range(DIAS_HISTORIAL, 0, -1):
            fecha = hoy - timedelta(days=dia_atras)
            estado = "cerrado" if fecha.weekday() == 6 else "abierto"
            if not db.query(CalendarioOperativo).filter_by(
                negocio_id=negocio_id, fecha=fecha
            ).first():
                db.add(
                    CalendarioOperativo(
                        negocio_id=negocio_id,
                        fecha=fecha,
                        estado=estado,
                    )
                )
            if estado == "cerrado":
                continue
            for producto, datos in productos:
                cantidad = _cantidad_del_dia(
                    datos["venta_diaria_promedio"], datos["variabilidad"], fecha
                )
                if cantidad == 0:
                    continue
                # Total diario por producto: es un agregado histórico, no un ticket.
                venta = Venta(
                    negocio_id=negocio_id,
                    fecha_hora=datetime.combine(fecha, time.min),
                    total=cantidad * datos["precio_unitario"],
                    tipo_venta="historica",
                    origen="importacion",
                )
                db.add(venta)
                db.flush()
                db.add(
                    VentaDetalle(
                        venta_id=venta.venta_id,
                        producto_id=producto.producto_id,
                        cantidad=cantidad,
                        precio_unitario_venta=datos["precio_unitario"],
                    )
                )
                total_detalles += 1

        # Calendario futuro que habilita el horizonte operativo de la demo.
        # Idempotente: no duplica fechas ya registradas.
        for dias_adelante in range(1, DIAS_FUTUROS + 1):
            fecha = hoy + timedelta(days=dias_adelante)
            estado = "cerrado" if fecha.weekday() == 6 else "abierto"
            if not db.query(CalendarioOperativo).filter_by(
                negocio_id=negocio_id, fecha=fecha
            ).first():
                db.add(
                    CalendarioOperativo(
                        negocio_id=negocio_id,
                        fecha=fecha,
                        estado=estado,
                    )
                )

        db.add(
            CoberturaHistorica(
                negocio_id=negocio_id,
                fecha_desde=fecha_desde,
                fecha_hasta=fecha_hasta,
                estado="confirmada",
                confirmado_por=actor.usuario_id,
                confirmado_en=ahora_utc(),
            )
        )
        db.commit()
        print(f"Se insertaron {total_detalles} detalles de venta en ~{DIAS_HISTORIAL} dias.")

        print("Listo. Solicita ahora el entrenamiento desde la interfaz.")
    finally:
        db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--negocio-id", type=int, required=True)
    args = parser.parse_args()
    seed(args.negocio_id)
