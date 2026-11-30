#!/usr/bin/env python3
# Versión: 1.4 | Fecha: 2026-11-27
"""Valida .devsecops.yml contra su esquema y contra lo que el esquema no puede decir.

Por qué existe: hasta el 2026-09-07 nada validaba el manifiesto. Un manifiesto
inválido se detectaba recién al fallar algo aguas abajo, o no se detectaba
nunca. La validación entró entonces en el job `preparar` de
_reusable-security.yml, escrita dentro del propio YAML; este archivo la saca de
ahí para que security-local.sh ejecute EXACTAMENTE la misma comprobación. Con
la lógica duplicada, local y CI divergen en cuanto alguien toca una de las dos
copias, que es justo el defecto que el script local existe para evitar.

Además del esquema comprueba dos cosas que un JSON Schema no puede expresar:

- `componente` de una excepción debe nombrar un `componentes[].nombre`
  declarado. El job que lee las excepciones descarta en silencio las que no
  coinciden, así que un nombre erróneo —una ruta de archivo, por ejemplo—
  desactiva la excepción sin que nadie se entere. Ocurrió en ChatbotRAG el
  2026-09-07: CI informaba «Excepciones vigentes aplicables: 0» mientras el
  informe local contaba una.
- La vigencia (`vence` - `creado`) contra los límites de la política: 90 días
  para CRITICAL/HIGH y 180 para MEDIUM. La entrada no declara severidad, así
  que solo bloquea lo que supera el techo absoluto y avisa entre 90 y 180.

- `red`, `subred` y `salida_vpc` de un ambiente (CR-10, salida directa a VPC) solo
  aplican a proveedor cloudrun; en otro se ignorarían sin aviso.

- `monitoreo` (opcional, anexo 16): un `componente` debe estar declarado (error) y
  la regla de dos vigilantes en producción y ambientes de terceros (MO-06), el
  latido junto a la sonda (MO-07) y la revisión trimestral (MO-10) producen avisos.

Lo que NO garantiza: que las excepciones estén justificadas ni que el
`aprobado_por` sea real. Eso lo revisa una persona en el PR.

Uso:
  validar-manifiesto.py [--manifiesto RUTA] [--esquema RUTA] [--formato github|texto]

Salida: 0 válido (con avisos o sin ellos) · 1 inválido · 2 no se pudo validar
(falta el esquema o falta jsonschema/PyYAML); quien lo invoca decide si un 2
bloquea. Hoy no bloquea ni en CI ni en local, pero se informa: una validación
que no corrió no es una validación limpia.

Pruebas: 02-pipelines/pruebas-workflows/validacion_manifiesto.py
"""

import argparse
import datetime as dt
import json
import pathlib
import sys

MANIFIESTO_DEFECTO = ".devsecops.yml"
ESQUEMA_DEFECTO = ".github/devsecops.schema.json"


def revisar_monitoreo(manifiesto, error, aviso) -> tuple[int, int]:
    """Comprobaciones del campo `monitoreo`; devuelve (fallos, avisos).

    Tolera tipos erróneos: el esquema ya los reporta.
    """
    monitoreo = manifiesto.get("monitoreo")
    if not isinstance(monitoreo, dict):
        return 0, 0
    fallos = avisos = 0
    monitores = [m for m in (monitoreo.get("monitores") or []) if isinstance(m, dict)]
    componentes = [
        c for c in (manifiesto.get("componentes") or []) if isinstance(c, dict)
    ]
    declarados = {c.get("nombre") for c in componentes}

    for m in monitores:
        comp = m.get("componente")
        if isinstance(comp, str) and comp not in declarados:
            error(
                f"Monitor {m.get('nombre')}: componente '{comp}' no está declarado en "
                f"`componentes[].nombre` ({', '.join(sorted(n for n in declarados if isinstance(n, str))) or 'ninguno'})."
            )
            fallos += 1

    dias = 0
    if "revisado" in monitoreo:  # si falta, el esquema ya lo reportó
        try:
            dias = (
                dt.date.today() - dt.date.fromisoformat(str(monitoreo["revisado"]))
            ).days
        except (ValueError, TypeError):
            avisos += 1
            aviso(
                "monitoreo.revisado: no es una fecha válida (AAAA-MM-DD); "
                "no se puede comprobar la revisión trimestral (MO-10)."
            )
    if dias > 92:
        avisos += 1
        aviso(
            f"monitoreo.revisado: {dias} días sin revisar los límites gratuitos "
            "(MO-10, revisión trimestral)."
        )

    def urls(ambiente):
        return any(
            isinstance(c.get("ambientes"), dict)
            and isinstance(c["ambientes"].get(ambiente), dict)
            and c["ambientes"][ambiente].get("url")
            for c in componentes
        )

    terceros = monitoreo.get("ambientes_terceros")
    terceros = (
        [a for a in terceros if isinstance(a, str)]
        if isinstance(terceros, list)
        else []
    )
    criticos = []
    if urls("production"):
        criticos.append("production")
    criticos += [a for a in terceros if a not in criticos]
    for amb in criticos:
        proveedores = {
            m.get("proveedor")
            for m in monitores
            if m.get("tipo") == "disponibilidad" and m.get("ambiente") == amb
        }
        if len(proveedores) < 2:
            avisos += 1
            aviso(
                f"monitoreo: el ambiente {amb} tiene {len(proveedores)} vigilante(s) de "
                "disponibilidad de proveedores distintos; MO-06 exige dos en producción "
                "y en ambientes usados por terceros."
            )
    if "staging" not in terceros and urls("staging"):
        if not any(
            m.get("tipo") == "disponibilidad" and m.get("ambiente") == "staging"
            for m in monitores
        ):
            avisos += 1
            aviso(
                "monitoreo: staging tiene URL y ningún vigilante de disponibilidad; "
                "MO-06 exige al menos uno."
            )

    cloudrun = {
        c.get("nombre") for c in componentes if c.get("proveedor") == "cloudrun"
    }
    for m in monitores:
        ruta = m.get("ruta")
        if (
            isinstance(ruta, str)
            and ruta.endswith("z")
            and m.get("componente") in cloudrun
        ):
            avisos += 1
            aviso(
                f"monitoreo: el monitor {m.get('nombre')} vigila una ruta que termina "
                "en «z» en un componente de Cloud Run; Google la reserva en *.run.app "
                "y la petición no llega al contenedor (MO-03)."
            )

    for m in monitores:
        if m.get("tipo") == "sonda-seguridad" and not any(
            o.get("tipo") == "latido" and o.get("ambiente") == m.get("ambiente")
            for o in monitores
        ):
            avisos += 1
            aviso(
                f"monitoreo: la sonda {m.get('nombre')} no tiene un latido en el "
                f"ambiente {m.get('ambiente')}; MO-07 exige latido junto a la sonda "
                "(el silencio es una alerta)."
            )
    return fallos, avisos


def main() -> int:
    p = argparse.ArgumentParser(add_help=True, description=__doc__.splitlines()[0])
    p.add_argument("--manifiesto", default=MANIFIESTO_DEFECTO)
    p.add_argument("--esquema", default=ESQUEMA_DEFECTO)
    p.add_argument(
        "--formato",
        choices=("github", "texto"),
        default="texto",
        help="github: anotaciones ::error/::warning file=…  · texto: legible en terminal",
    )
    args = p.parse_args()

    gh = args.formato == "github"
    archivo = args.manifiesto

    def error(mensaje: str) -> None:
        print(f"::error file={archivo}::{mensaje}" if gh else f"[ERROR] {mensaje}")

    def aviso(mensaje: str) -> None:
        print(f"::warning file={archivo}::{mensaje}" if gh else f"[AVISO] {mensaje}")

    if not pathlib.Path(archivo).is_file():
        print(f"Sin {archivo}: nada que validar (el manifiesto es opcional).")
        return 0

    try:
        import yaml
    except ImportError:
        aviso("PyYAML no instalado: no se valida el manifiesto (pip install pyyaml).")
        return 2
    try:
        from jsonschema import Draft202012Validator
    except ImportError:
        aviso(
            "jsonschema no instalado: no se valida el manifiesto (pip install jsonschema)."
        )
        return 2

    if not pathlib.Path(args.esquema).is_file():
        aviso(
            f"Hay {archivo} pero falta {args.esquema}; no se valida. "
            "Ejecute bootstrap-repo.sh para copiarlo."
        )
        return 2

    try:
        with open(archivo, encoding="utf-8") as f:
            manifiesto = yaml.safe_load(f) or {}
    except yaml.YAMLError as e:
        error(f"YAML inválido: {e}")
        return 1
    with open(args.esquema, encoding="utf-8") as f:
        esquema = json.load(f)

    errores = sorted(
        Draft202012Validator(esquema).iter_errors(manifiesto),
        key=lambda e: list(e.absolute_path),
    )
    # Los fallos propios (posteriores al esquema) se cuentan aparte: mezclar
    # dicts del manifiesto dentro de `errores`, que contiene objetos
    # ValidationError, funcionaba solo porque después nadie lo recorre.
    fallos_propios = 0
    for e in errores:
        ruta = ".".join(str(x) for x in e.absolute_path) or "(raíz)"
        error(f"{ruta}: {e.message}")
        # Una fecha sin comillas es el error más frecuente y su mensaje
        # ("is not of type 'string'") no dice cómo arreglarlo.
        if isinstance(e.instance, dt.date):
            campo = e.path[-1] if e.path else "campo"
            error(
                f'{ruta}: entrecomille la fecha (`{campo}: "{e.instance}"`); '
                "YAML convierte una fecha sin comillas en un objeto date."
            )

    excepciones = (manifiesto.get("seguridad", {}) or {}).get("excepciones", []) or []
    declarados = {c.get("nombre") for c in (manifiesto.get("componentes") or [])}
    avisos = 0

    # CR-03: `acceso: iam` pide --no-allow-unauthenticated y un ID token de Google;
    # solo existe para Cloud Run. En otro proveedor se ignoraría sin aviso.
    for c in manifiesto.get("componentes") or []:
        if c.get("acceso") == "iam" and c.get("proveedor") != "cloudrun":
            error(
                f"componente '{c.get('nombre')}': acceso: iam solo aplica a proveedor cloudrun"
            )
            fallos_propios += 1
        for amb, datos in (c.get("ambientes") or {}).items():
            if (
                isinstance(datos, dict)
                and "audiencia" in datos
                and c.get("acceso") != "iam"
            ):
                error(
                    f"componente '{c.get('nombre')}' ({amb}): "
                    "audiencia solo aplica con acceso: iam"
                )
                fallos_propios += 1
            # CR-10: la salida directa a VPC solo existe para Cloud Run.
            if (
                isinstance(datos, dict)
                and any(k in datos for k in ("red", "subred", "salida_vpc"))
                and c.get("proveedor") != "cloudrun"
            ):
                error(
                    f"componente '{c.get('nombre')}' ({amb}): "
                    "red, subred y salida_vpc solo aplican a proveedor cloudrun"
                )
                fallos_propios += 1

    for e in excepciones:
        comp = e.get("componente")
        if comp and comp not in declarados:
            error(
                f"Excepción {e.get('id')}: componente '{comp}' no está declarado en "
                f"`componentes[].nombre` ({', '.join(sorted(n for n in declarados if n)) or 'ninguno'}). "
                "La excepción se descartaría sin aviso; use un nombre declarado o quite el campo."
            )
            fallos_propios += 1

    for e in excepciones:
        try:
            creado = dt.date.fromisoformat(str(e["creado"]))
            vence = dt.date.fromisoformat(str(e["vence"]))
        except (KeyError, ValueError, TypeError):
            continue  # el esquema ya reportó lo que falte o esté mal formado
        dias = (vence - creado).days
        if dias > 180:
            error(
                f"Excepción {e.get('id')}: {dias} días de vigencia; "
                "el máximo es 90 (CRITICAL/HIGH) o 180 (MEDIUM)."
            )
            fallos_propios += 1
        elif dias > 90:
            avisos += 1
            aviso(
                f"Excepción {e.get('id')}: {dias} días de vigencia; "
                "solo admisible si el hallazgo es MEDIUM (CRITICAL/HIGH: máximo 90)."
            )

    fallos_mon, avisos_mon = revisar_monitoreo(manifiesto, error, aviso)
    fallos_propios += fallos_mon

    if errores or fallos_propios:
        return 1
    if avisos and avisos_mon:
        print(
            f"✓ {archivo} valida contra el esquema, con {avisos} aviso(s) de vigencia "
            f"y {avisos_mon} de monitoreo."
        )
    elif avisos_mon:
        print(
            f"✓ {archivo} valida contra el esquema, con {avisos_mon} aviso(s) de monitoreo."
        )
    elif avisos:
        print(
            f"✓ {archivo} valida contra el esquema, con {avisos} aviso(s) de vigencia."
        )
    else:
        print(
            f"✓ {archivo} valida contra el esquema y las vigencias están dentro de límite."
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
