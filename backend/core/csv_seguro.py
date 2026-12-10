"""CSV seguro para hojas de cálculo.

Las celdas de texto que empiezan con ``=``, ``+``, ``-``, ``@``, tabulador o
retorno de carro se prefijan con un apóstrofo para que Excel/LibreOffice no las
interpreten como fórmulas (CSV/formula injection). Los números se escriben como
números y no se alteran.
"""

import csv
import io
from collections.abc import Iterable
from decimal import Decimal

PREFIJOS_PELIGROSOS = ("=", "+", "-", "@", "\t", "\r")


def neutralizar(valor) -> str:
    if valor is None:
        return ""
    if isinstance(valor, (int, float, Decimal)) and not isinstance(valor, bool):
        return str(valor)
    texto = str(valor)
    if texto.startswith(PREFIJOS_PELIGROSOS):
        return "'" + texto
    return texto


def generar_csv(encabezados: list[str], filas: Iterable[list]) -> str:
    salida = io.StringIO()
    # BOM para que Excel detecte UTF-8 con acentos.
    salida.write("﻿")
    escritor = csv.writer(salida, lineterminator="\r\n")
    escritor.writerow([neutralizar(valor) for valor in encabezados])
    for fila in filas:
        escritor.writerow([neutralizar(valor) for valor in fila])
    return salida.getvalue()
