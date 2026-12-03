#!/usr/bin/env bash
# Gobernanza Contable — alta de una empresa por guion (bloque 14, D10 opción a).
#
# Valida la matriz de autoridad (JSON) con jq y, por IAP y como `postgres` en la VM, corre
# db/admin/alta_empresa.sql: crea la empresa, copia las plantillas del país (los 7 flujos publicados
# con `empresa_copiar_plantillas`), crea los roles y carga la matriz. Idempotente: repetirlo no
# duplica nada. La API de matriz y roles llega en la fase 3.
#
# No toca Identity Platform ni GitHub y no maneja secretos: la razón social y la matriz viajan en
# base64 como variables de psql y el SQL, por la entrada estándar.
#
# Formato de la matriz: arreglo JSON de {familia: costo|ingreso, desde, hasta (null = sin tope), rol}.
# Los tramos de una misma familia no pueden superponerse. Ver infra/gcp/matriz-empresa-prueba.json.
#
# Uso:   bash infra/gcp/alta-empresa.sh --razon-social "Mi empresa S.R.L." --nit 1023456789 \
#                                       --matriz infra/gcp/matriz-empresa-prueba.json
#        bash infra/gcp/alta-empresa.sh --validar-solo --matriz archivo.json   (solo valida, sin red)
# Variables: GC_PROYECTO, GC_NUMERO, GC_VM, GC_ZONA (ver lib-alta.sh).
set -euo pipefail
[[ $- == *x* ]] && { echo "No se admite xtrace (expondría secretos)." >&2; exit 2; }
unset BASH_XTRACEFD
umask 077

AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=infra/gcp/lib-alta.sh
source "$AQUI/lib-alta.sh"

RAZON="" NIT="" MATRIZ="" SOLO_VALIDAR=0
while [ $# -gt 0 ]; do
  case "$1" in
    --razon-social) necesita_valor $# "$1"; RAZON="$2"; shift 2 ;;
    --nit) necesita_valor $# "$1"; NIT="$2"; shift 2 ;;
    --matriz) necesita_valor $# "$1"; MATRIZ="$2"; shift 2 ;;
    --validar-solo) SOLO_VALIDAR=1; shift ;;
    *) fallo "Opción desconocida: $1" ;;
  esac
done
[ -n "$MATRIZ" ] || fallo "Falta --matriz."
[ -f "$MATRIZ" ] || fallo "No existe el archivo de matriz: $MATRIZ"
requerir_comandos jq base64

# Estructura: arreglo no vacío; cada regla con familia válida, desde >= 0, hasta nulo o numérico, rol de
# texto y sin claves ajenas; luego el orden de cada tramo y que no se superpongan dentro de una familia.
jq -e 'type == "array" and length > 0 and all(.[]; type == "object"
    and ((keys - ["familia", "desde", "hasta", "rol", "id"]) == [])
    and (.familia | IN("costo", "ingreso"))
    and (.desde | type == "number" and . >= 0)
    and (.hasta == null or (.hasta | type == "number"))
    and (.rol | type == "string" and length > 0 and length <= 100))' "$MATRIZ" >/dev/null 2>&1 \
  || fallo "La matriz no tiene la forma esperada (arreglo de {familia, desde, hasta, rol})."
jq -e 'all(.[]; .hasta == null or .hasta > .desde)' "$MATRIZ" >/dev/null \
  || fallo "En la matriz, «hasta» debe ser mayor que «desde» o nulo."
jq -e 'all(.[]; (.desde, .hasta) | . == null or ((. * 100 | round) / 100 == .))' "$MATRIZ" >/dev/null \
  || fallo "Los importes de la matriz (desde y hasta) admiten 2 decimales como máximo."
jq -e '. as $m | [range(0; length) as $i | range($i + 1; length) as $j
      | select($m[$i].familia == $m[$j].familia
               and $m[$i].desde < ($m[$j].hasta // infinite)
               and $m[$j].desde < ($m[$i].hasta // infinite))] | length == 0' "$MATRIZ" >/dev/null \
  || fallo "La matriz tiene tramos superpuestos en una misma familia."
echo "Matriz válida: $(jq 'length' "$MATRIZ") reglas."
[ "$SOLO_VALIDAR" = 1 ] && exit 0

[ -n "$RAZON" ] || fallo "Falta --razon-social."
[ "${#RAZON}" -le 200 ] || fallo "La razón social excede 200 caracteres."
[[ "$RAZON" != *[[:cntrl:]]* ]] || fallo "La razón social tiene caracteres de control."
[ -n "$NIT" ] || fallo "Falta --nit."
validar_nit "$NIT"
requerir_comandos gcloud
comprobar_proyecto

MATRIZ_B64="$(jq -c 'map({familia, desde, hasta: (.hasta // null), rol})' "$MATRIZ" | base64 -w0)"

info "Alta de la empresa $NIT en la base (por IAP)"
sql_remoto "$AQUI/../../db/admin/alta_empresa.sql" \
  "razon_b64=$(b64 "$RAZON")" "nit=$NIT" "matriz_b64=$MATRIZ_B64"

info "Listo"
echo "Empresa $NIT con sus flujos publicados, sus roles y la matriz de autoridad."
