"""Regresiones de la refactorización: calendario, ventas, tablero y plataforma."""

from datetime import date, datetime, timedelta
from decimal import Decimal

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from core.csv_seguro import generar_csv, neutralizar
from core.tiempo import inicio_utc_de_fecha_local
from database import get_db
from main import app
from ml.src.evaluation import backtest, metricas, pronostico_media_movil
from models.db_models import (
    Base,
    CalendarioOperativo,
    CoberturaHistorica,
    InvitacionRegistro,
    Membresia,
    Negocio,
    Producto,
    Sesion,
    Usuario,
    Venta,
    VentaDetalle,
)
from security.permissions import hoy_negocio
from service.auth_service import hash_password

PASSWORD = "password-strong-123"
HOY = hoy_negocio()


@pytest.fixture
def db():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    with Session(engine) as session:
        session.add_all([
            Negocio(negocio_id=1, nombre="Propio", estado="activo"),
            Negocio(negocio_id=2, nombre="Ajeno", estado="activo",
                    suscripcion_vence_el=HOY + timedelta(days=5)),
            Negocio(negocio_id=3, nombre="Vencido", estado="activo",
                    suscripcion_vence_el=HOY - timedelta(days=1)),
        ])
        session.add_all([
            Usuario(usuario_id=1, username="admin", password_hash=hash_password(PASSWORD)),
            Usuario(usuario_id=2, username="cajero", password_hash=hash_password(PASSWORD)),
            Usuario(usuario_id=3, username="raiz", password_hash=hash_password(PASSWORD),
                    es_admin_plataforma=True),
            Usuario(usuario_id=4, username="ajeno", password_hash=hash_password(PASSWORD)),
        ])
        session.add_all([
            Membresia(usuario_id=1, negocio_id=1, rol="administrador"),
            Membresia(usuario_id=2, negocio_id=1, rol="usuario"),
            Membresia(usuario_id=4, negocio_id=2, rol="administrador"),
        ])
        session.add_all([
            Producto(producto_id=1, negocio_id=1, nombre="Café", sku="CAF-01",
                     precio_unitario=Decimal("10.50"), stock_actual=20),
            Producto(producto_id=2, negocio_id=1, nombre="=SUMA(1)",
                     precio_unitario=Decimal("5.00"), stock_actual=0),
            Producto(producto_id=3, negocio_id=2, nombre="Ajeno",
                     precio_unitario=Decimal("1.00"), stock_actual=5),
        ])
        session.commit()
        yield session
    engine.dispose()


@pytest.fixture
def client(db):
    def override():
        yield db

    app.dependency_overrides[get_db] = override
    try:
        with TestClient(app) as test_client:
            yield test_client
    finally:
        app.dependency_overrides.clear()


def login(client, username="admin"):
    client.cookies.clear()
    response = client.post("/auth/login", json={"username": username, "password": PASSWORD})
    assert response.status_code == 200, response.text
    return {"X-CSRF-Token": response.json()["csrf_token"]}


def venta(client, headers, lineas, clave="11111111-1111-4111-8111-111111111111"):
    return client.post(
        "/ventas/", json={"negocio_id": 1, "detalles": lineas},
        headers={**headers, "Idempotency-Key": clave},
    )


SEMANA_ABIERTA = [
    {"dia_semana": dia, "estado": "cerrado" if dia == 7 else "abierto"}
    for dia in range(1, 8)
]


# --- Calendario -------------------------------------------------------------


def test_horario_semanal_no_reescribe_el_pasado_y_excepcion_tiene_prioridad(client, db):
    headers = login(client)
    pasado = client.put(
        "/negocios/1/horario-semanal",
        json={"vigente_desde": (HOY - timedelta(days=1)).isoformat(), "dias": SEMANA_ABIERTA},
        headers=headers,
    )
    assert pasado.status_code == 422

    guardado = client.put(
        "/negocios/1/horario-semanal",
        json={"vigente_desde": HOY.isoformat(), "dias": SEMANA_ABIERTA},
        headers=headers,
    )
    assert guardado.status_code == 200, guardado.text

    manana = HOY + timedelta(days=1)
    assert client.put(
        f"/negocios/1/calendario-operativo/{manana.isoformat()}",
        json={"fecha": manana.isoformat(), "estado": "cerrado"},
        headers=headers,
    ).status_code == 200

    dias = client.get(
        "/negocios/1/calendario-efectivo",
        params={"desde": (HOY - timedelta(days=1)).isoformat(),
                "hasta": (HOY + timedelta(days=8)).isoformat()},
    ).json()
    por_fecha = {dia["fecha"]: dia for dia in dias}
    assert por_fecha[(HOY - timedelta(days=1)).isoformat()]["origen"] == "sin_configurar"
    assert por_fecha[manana.isoformat()] == {
        "fecha": manana.isoformat(), "estado": "cerrado",
        "minutos_operativos": None, "origen": "excepcion",
    }
    domingo = next(
        HOY + timedelta(days=d) for d in range(2, 9)
        if (HOY + timedelta(days=d)).isoweekday() == 7
    )
    assert por_fecha[domingo.isoformat()]["estado"] == "cerrado"
    assert por_fecha[domingo.isoformat()]["origen"] == "horario"

    # Un horario futuro no cambia los días anteriores a su vigencia.
    nuevo = [{"dia_semana": dia, "estado": "cerrado"} for dia in range(1, 8)]
    desde_futuro = HOY + timedelta(days=30)
    assert client.put(
        "/negocios/1/horario-semanal",
        json={"vigente_desde": desde_futuro.isoformat(), "dias": nuevo},
        headers=headers,
    ).status_code == 200
    estado = client.get("/negocios/1/horario-semanal").json()
    assert estado["vigente"]["vigente_desde"] == HOY.isoformat()
    assert [v["vigente_desde"] for v in estado["programados"]] == [desde_futuro.isoformat()]

    assert client.delete(
        f"/negocios/1/calendario-operativo/{manana.isoformat()}", headers=headers,
    ).status_code == 204
    assert client.delete(
        f"/negocios/1/calendario-operativo/{manana.isoformat()}", headers=headers,
    ).status_code == 404


def test_horario_valida_dias_y_minutos(client):
    headers = login(client)
    incompleto = client.put(
        "/negocios/1/horario-semanal",
        json={"vigente_desde": HOY.isoformat(), "dias": SEMANA_ABIERTA[:6]},
        headers=headers,
    )
    assert incompleto.status_code == 422
    cerrado_con_minutos = [*SEMANA_ABIERTA[:6], {
        "dia_semana": 7, "estado": "cerrado", "minutos_operativos": 60,
    }]
    assert client.put(
        "/negocios/1/horario-semanal",
        json={"vigente_desde": HOY.isoformat(), "dias": cerrado_con_minutos},
        headers=headers,
    ).status_code == 422
    assert client.put(
        f"/negocios/1/calendario-operativo/{HOY.isoformat()}",
        json={"fecha": HOY.isoformat(), "estado": "cerrado", "minutos_operativos": 30},
        headers=headers,
    ).status_code == 422
    headers_cajero = login(client, "cajero")
    assert client.put(
        "/negocios/1/horario-semanal",
        json={"vigente_desde": HOY.isoformat(), "dias": SEMANA_ABIERTA},
        headers=headers_cajero,
    ).status_code == 403


def test_calidad_de_datos_distingue_cero_confirmado_de_informacion_faltante(client, db):
    ayer = HOY - timedelta(days=1)
    anteayer = HOY - timedelta(days=2)
    tres = HOY - timedelta(days=3)
    db.add_all([
        CalendarioOperativo(negocio_id=1, fecha=ayer, estado="abierto"),
        CalendarioOperativo(negocio_id=1, fecha=anteayer, estado="abierto"),
        CalendarioOperativo(negocio_id=1, fecha=tres, estado="cerrado"),
        CoberturaHistorica(
            negocio_id=1, fecha_desde=ayer, fecha_hasta=ayer, estado="confirmada",
            confirmado_por=1, confirmado_en=datetime(2026, 1, 1),
        ),
    ])
    db.commit()
    login(client)
    datos = client.get(
        "/negocios/1/calidad-datos",
        params={"desde": (HOY - timedelta(days=4)).isoformat(), "hasta": ayer.isoformat()},
    ).json()
    clases = {dia["fecha"]: dia["clase"] for dia in datos["dias"]}
    assert clases[ayer.isoformat()] == "cero_confirmado"
    assert clases[anteayer.isoformat()] == "sin_confirmar"
    assert clases[tres.isoformat()] == "cerrado"
    assert clases[(HOY - timedelta(days=4)).isoformat()] == "sin_configurar"
    assert datos["dias_elegibles"] == 1

    headers = login(client)
    assert client.post(
        "/negocios/1/cobertura-historica",
        json={"fecha_desde": ayer.isoformat(), "fecha_hasta": HOY.isoformat()},
        headers=headers,
    ).status_code == 422


# --- Ventas -----------------------------------------------------------------


def test_venta_rechaza_precio_cambiado_y_stock_insuficiente_con_codigo(client, db):
    headers = login(client, "cajero")
    precio = venta(client, headers, [
        {"producto_id": 1, "cantidad": 1, "precio_unitario_esperado": "9.00"},
    ])
    assert precio.status_code == 409
    assert precio.json()["code"] == "precio_cambiado"
    assert precio.json()["productos"][0]["precio_actual"] == "10.50"

    stock = venta(client, headers, [{"producto_id": 2, "cantidad": 1}],
                  clave="22222222-2222-4222-8222-222222222222")
    assert stock.status_code == 409
    assert stock.json()["code"] == "stock_insuficiente"
    db.expire_all()
    assert db.get(Producto, 1).stock_actual == 20

    correcta = venta(client, headers, [
        {"producto_id": 1, "cantidad": 2, "precio_unitario_esperado": "10.50"},
    ], clave="33333333-3333-4333-8333-333333333333")
    assert correcta.status_code == 201, correcta.text
    assert correcta.json()["total"] == "21.00"
    registrada = db.get(Venta, correcta.json()["venta_id"])
    assert (registrada.origen, registrada.registrada_por) == ("caja", 2)


def test_historial_filtra_cuenta_y_exporta_todo_sin_formulas(client, db):
    headers = login(client)
    for indice in range(3):
        respuesta = venta(client, headers, [{"producto_id": 1, "cantidad": 1}],
                          clave=f"4444444{indice}-4444-4444-8444-444444444444")
        assert respuesta.status_code == 201
    db.add(Venta(
        negocio_id=1, fecha_hora=datetime.combine(HOY - timedelta(days=40), datetime.min.time()),
        total=Decimal("5.00"), tipo_venta="historica", origen="importacion",
    ))
    db.flush()
    db.add(VentaDetalle(venta_id=4, producto_id=2, cantidad=1,
                        precio_unitario_venta=Decimal("5.00")))
    db.commit()

    pagina = client.get("/ventas/", params={"negocio_id": 1, "limit": 2})
    assert pagina.status_code == 200
    assert pagina.headers["X-Total-Count"] == "4"
    assert len(pagina.json()) == 2
    assert pagina.json()[0]["registrada_por_nombre"] == "admin"

    solo_caja = client.get("/ventas/", params={"negocio_id": 1, "origen": "caja"})
    assert solo_caja.headers["X-Total-Count"] == "3"
    por_producto = client.get("/ventas/", params={"negocio_id": 1, "producto_id": 2})
    assert [v["venta_id"] for v in por_producto.json()] == [4]
    recientes = client.get("/ventas/", params={
        "negocio_id": 1, "desde": (HOY - timedelta(days=7)).isoformat(),
    })
    assert recientes.headers["X-Total-Count"] == "3"

    csv = client.get("/ventas/exportar", params={"negocio_id": 1})
    assert csv.status_code == 200
    filas = csv.text.strip().splitlines()
    assert len(filas) == 5  # encabezado + todas las ventas, no solo una página
    assert "Importación (total del día)" in csv.text

    detalle = client.get("/ventas/4").json()
    assert detalle["detalles"][0]["nombre_producto"] == "=SUMA(1)"
    assert detalle["origen"] == "importacion"


def test_venta_de_otro_negocio_responde_igual_que_inexistente(client, db):
    db.add(Venta(venta_id=50, negocio_id=2, fecha_hora=datetime(2026, 1, 1), total=1))
    db.commit()
    login(client)
    ajena = client.get("/ventas/50")
    inexistente = client.get("/ventas/999")
    assert ajena.status_code == inexistente.status_code == 404
    assert ajena.json() == inexistente.json()
    assert client.get("/ventas/exportar", params={"negocio_id": 2}).status_code == 404
    assert client.get("/negocios/2/movimientos").status_code == 404


def test_csv_neutraliza_formulas_sin_alterar_numeros():
    assert neutralizar("=HYPERLINK(1)") == "'=HYPERLINK(1)"
    assert neutralizar("+1") == "'+1"
    assert neutralizar("@x") == "'@x"
    assert neutralizar(Decimal("-3.50")) == "-3.50"
    assert neutralizar(None) == ""
    contenido = generar_csv(["Nombre"], [["-cmd"]])
    assert contenido.startswith("﻿")
    assert "'-cmd" in contenido


# --- Catálogo e inventario --------------------------------------------------


def test_catalogo_busca_por_nombre_o_sku_y_protege_sku_duplicado(client):
    headers = login(client)
    respuesta = client.get("/productos/", params={"negocio_id": 1, "q": "caf-0", "limit": 10})
    assert [p["producto_id"] for p in respuesta.json()] == [1]
    assert respuesta.headers["X-Total-Count"] == "1"
    sin_stock = client.get("/productos/", params={"negocio_id": 1, "existencias": "sin_stock"})
    assert [p["producto_id"] for p in sin_stock.json()] == [2]

    duplicado = client.post("/productos/", json={
        "negocio_id": 1, "nombre": "Otro", "precio_unitario": "1.00", "sku": " caf-01 ",
    }, headers=headers)
    assert duplicado.status_code == 409
    creado = client.post("/productos/", json={
        "negocio_id": 1, "nombre": "Otro", "precio_unitario": "1.00", "sku": "otr-1",
        "stock_actual": 4,
    }, headers=headers)
    assert creado.status_code == 200, creado.text
    assert creado.json()["sku"] == "OTR-1"
    assert client.post("/productos/", json={
        "negocio_id": 1, "nombre": "Malo", "precio_unitario": "1.00", "sku": "con espacio",
    }, headers=headers).status_code == 422

    movimientos = client.get("/negocios/1/movimientos")
    assert movimientos.headers["X-Total-Count"] == "1"
    assert movimientos.json()[0]["variacion"] == 4


# --- Tablero ----------------------------------------------------------------


def test_tablero_no_cuenta_agregados_importados_como_tickets(client, db):
    headers = login(client, "cajero")
    assert venta(client, headers, [{"producto_id": 1, "cantidad": 2}]).status_code == 201
    db.add(Venta(
        negocio_id=1, fecha_hora=datetime.combine(HOY, datetime.min.time()),
        total=Decimal("100.00"), tipo_venta="historica", origen="importacion",
    ))
    db.commit()
    tablero = client.get("/negocios/1/tablero").json()
    assert tablero["hoy"]["tickets"] == 1
    assert tablero["hoy"]["ticket_promedio"] == "21.00"
    assert tablero["hoy"]["ventas_total"] == "121.00"
    assert tablero["inventario"]["productos_sin_stock"] == 1
    assert len(tablero["periodo"]["serie"]) == 30
    tipos = {aviso["tipo"] for aviso in tablero["atencion"]}
    assert {"sin_stock", "horario_sin_configurar"} <= tipos


def test_rango_utc_respeta_fecha_local():
    inicio = inicio_utc_de_fecha_local(date(2026, 12, 9))
    assert inicio == datetime(2026, 12, 9, 6, 0)


# --- Plataforma y sesiones --------------------------------------------------


def test_consola_de_plataforma_solo_para_admin_de_plataforma(client, db):
    login(client, "admin")
    for ruta in ("/plataforma/resumen", "/plataforma/negocios", "/plataforma/invitaciones",
                 "/plataforma/trabajos", "/plataforma/auditoria"):
        assert client.get(ruta).status_code == 403

    headers = login(client, "raiz")
    resumen = client.get("/plataforma/resumen").json()
    assert resumen["negocios"]["total"] == 3
    assert resumen["negocios"]["acceso"] == {"activo": 2, "suspendido": 0, "vencido": 1}
    assert resumen["negocios"]["proximidad"]["por_vencer"] == 1
    por_vencer = client.get("/plataforma/negocios", params={"estado": "por_vencer"}).json()
    assert [n["negocio_id"] for n in por_vencer] == [2]
    detalle = client.get("/plataforma/negocios/2").json()
    assert detalle["integrantes"][0]["username"] == "ajeno"
    assert "ventas" not in detalle and "productos" not in detalle

    creada = client.post("/plataforma/invitaciones", json={}, headers=headers)
    assert creada.status_code == 201
    token = creada.json()["token"]
    listado = client.get("/plataforma/invitaciones").json()
    assert "token" not in listado[0] and listado[0]["estado"] == "pendiente"
    assert client.post(
        f"/plataforma/invitaciones/{creada.json()['invitacion_id']}/revocar", headers=headers,
    ).status_code == 204
    assert client.get(f"/auth/invitaciones/{token}").status_code == 410
    assert db.query(InvitacionRegistro).one().revocada_por == 3
    eventos = client.get("/plataforma/auditoria").json()
    assert {"revocar_invitacion_registro", "consultar_negocio_plataforma"} <= {
        evento["accion"] for evento in eventos
    }


def test_cerrar_otras_sesiones(client, db):
    login(client)
    otra = TestClient(app)
    otra.post("/auth/login", json={"username": "admin", "password": PASSWORD})
    headers = login(client)
    assert client.get("/auth/sesiones").json()["otras"] == 2
    assert client.post("/auth/sesiones/cerrar-otras", headers=headers).json() == {
        "sesiones_cerradas": 2,
    }
    assert db.query(Sesion).filter_by(usuario_id=1).count() == 1
    assert client.get("/auth/session").status_code == 200


# --- ML ---------------------------------------------------------------------


def test_backtest_multipaso_elige_linea_base_si_modelo_no_mejora():
    serie = pd.DataFrame({
        "fecha": pd.date_range("2026-01-01", periods=80, freq="D"),
        "cantidad_vendida": [5.0] * 80,
    })
    resultado = backtest(serie, {
        "media_movil": lambda e, p: pronostico_media_movil(
            e["cantidad_vendida"].to_numpy(), p
        ),
        "malo": lambda e, p: np.full(p, 50.0),
    })
    assert resultado["origenes"] == 3
    assert resultado["metodos"]["media_movil"]["mae"] == 0
    assert resultado["metodos"]["malo"]["mae"] == 45


def test_metricas_no_dividen_entre_cero():
    assert metricas(np.zeros(3), np.ones(3)) == {"mae": 1.0, "wape": None, "sesgo": 1.0}


def test_entrenamiento_guarda_evaluacion_y_predice_con_metodo_elegido(tmp_path):
    from ml.src.predict import predecir
    from ml.src.preprocessing import construir_dataset
    from ml.src.schema import DatosEntrenamiento, SolicitudPrediccion, VentaHistorica
    from ml.src.train import entrenar_modelo

    datos = DatosEntrenamiento(negocio_id="1", ventas=[
        VentaHistorica(
            negocio_id="1", producto_id="7",
            fecha=date(2026, 1, 1) + timedelta(days=d),
            cantidad_vendida=4 + (d % 7 == 5) * 6, estado_operativo="abierto",
        )
        for d in range(70)
    ])
    resumen = entrenar_modelo(datos, output_dir=tmp_path)["7"]
    assert resumen["suficiencia_historial"] == "amplia"
    assert resumen["evaluacion"]["horizonte"] == 15
    elegido = resumen["metodo"]
    mejor = min(resumen["evaluacion"]["metodos"].values(), key=lambda m: m["mae"])
    assert resumen["evaluacion"]["metodos"][elegido]["mae"] == mejor["mae"]

    historia = construir_dataset(datos)
    resultado = predecir(
        SolicitudPrediccion(negocio_id="1", producto_id="7", horizonte_dias="15"),
        historia, tmp_path / "modelo_1_7.joblib",
    )
    assert resultado.metodo_usado == elegido
    assert resultado.observaciones == 70
    assert resultado.suficiencia_historial == "amplia"
    assert resultado.cantidad_estimada > 0


def test_simplificar_solo_quita_fechas_futuras_identicas_al_horario(client, db):
    headers = login(client)
    assert client.put(
        "/negocios/1/horario-semanal",
        json={"vigente_desde": HOY.isoformat(), "dias": SEMANA_ABIERTA},
        headers=headers,
    ).status_code == 200
    futuras = [HOY + timedelta(days=d) for d in range(1, 15)]
    for fecha in futuras:
        db.add(CalendarioOperativo(
            negocio_id=1, fecha=fecha,
            estado="cerrado" if fecha.isoweekday() == 7 else "abierto",
        ))
    distinta = next(f for f in futuras if f.isoweekday() == 3)
    db.flush()
    db.query(CalendarioOperativo).filter_by(negocio_id=1, fecha=distinta).one().estado = "cerrado"
    pasada = HOY - timedelta(days=3)
    db.add(CalendarioOperativo(negocio_id=1, fecha=pasada, estado="abierto"))
    db.commit()

    assert client.get("/negocios/1/calendario-operativo/redundantes").json() == {"total": 13}
    assert client.post(
        "/negocios/1/calendario-operativo/simplificar", headers=headers,
    ).json() == {"eliminadas": 13}
    restantes = {
        registro.fecha
        for registro in db.query(CalendarioOperativo).filter_by(negocio_id=1)
    }
    assert restantes == {distinta, pasada}


def test_trabajo_ajeno_responde_igual_que_inexistente(client, db):
    from core.clock import ahora_utc
    from models.db_models import TrabajoEntrenamiento

    db.add(TrabajoEntrenamiento(
        trabajo_id=70, negocio_id=2, solicitado_por=4, estado="completado", solicitado_en=ahora_utc(),
    ))
    db.commit()
    login(client)
    ajeno = client.get("/ml/trabajos/70")
    inexistente = client.get("/ml/trabajos/999")
    assert ajeno.status_code == inexistente.status_code == 404
    assert ajeno.json() == inexistente.json()


def test_admin_de_plataforma_revocado_pierde_acceso_con_su_sesion_abierta(client, db):
    import manage_platform_admins as cli

    db.add(Usuario(usuario_id=9, username="respaldo", password_hash="x", es_admin_plataforma=True))
    db.commit()
    login(client, "raiz")
    assert client.get("/plataforma/resumen").status_code == 200
    assert cli.cambiar(db, "raiz", False) is True
    # El privilegio se lee en cada solicitud: la sesión existente ya no basta.
    assert client.get("/plataforma/resumen").status_code == 403
    assert client.get("/auth/session").json()["es_admin_plataforma"] is False


def test_respuesta_perdida_se_recupera_sin_duplicar_la_venta(client, db):
    """La base confirma la venta pero el cliente no recibe la respuesta."""
    from models.schemas import VentaCreate
    from service.ventas_service import registrar_venta

    clave = "55555555-5555-4555-8555-555555555555"
    lineas = [{"producto_id": 1, "cantidad": 2}]
    registrar_venta(VentaCreate(negocio_id=1, detalles=lineas), db, clave, usuario_id=2)
    db.expire_all()
    assert db.get(Producto, 1).stock_actual == 18

    headers = login(client, "cajero")
    consulta = client.get(f"/ventas/operaciones/{clave}", params={"negocio_id": 1})
    assert consulta.status_code == 200, consulta.text
    assert consulta.headers["Cache-Control"] == "no-store"
    venta_id = consulta.json()["venta_id"]

    # Reenviar la misma operación devuelve la venta original sin descontar otra vez.
    reenvio = venta(client, headers, lineas, clave=clave)
    assert reenvio.json()["venta_id"] == venta_id
    db.expire_all()
    assert db.get(Producto, 1).stock_actual == 18
    assert db.query(Venta).filter_by(idempotency_key=clave).count() == 1

    inexistente = client.get(
        "/ventas/operaciones/66666666-6666-4666-8666-666666666666", params={"negocio_id": 1},
    )
    assert inexistente.status_code == 404
    assert inexistente.json()["code"] == "operacion_no_encontrada"


def test_operacion_de_otra_cuenta_o_negocio_no_se_expone(client, db):
    from models.schemas import VentaCreate
    from service.ventas_service import registrar_venta

    clave = "77777777-7777-4777-8777-777777777777"
    registrar_venta(
        VentaCreate(negocio_id=1, detalles=[{"producto_id": 1, "cantidad": 1}]),
        db, clave, usuario_id=2,
    )
    login(client, "admin")  # mismo negocio, otra cuenta
    assert client.get(f"/ventas/operaciones/{clave}", params={"negocio_id": 1}).status_code == 404
    login(client, "ajeno")  # otro negocio
    assert client.get(f"/ventas/operaciones/{clave}", params={"negocio_id": 1}).status_code == 404
    assert client.get(f"/ventas/operaciones/{clave}", params={"negocio_id": 2}).status_code == 404
