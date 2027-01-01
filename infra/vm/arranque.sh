#!/usr/bin/env bash
# Guion de arranque de la VM gc-postgres-1 (fase 1, bloque 4). Se ejecuta como root en cada
# arranque (metadato startup-script) y es idempotente. Sin secretos en disco: la clave privada
# de cifrado de los respaldos se genera aquí, va directo a Secret Manager (versión 1) y solo
# existe en memoria. Una edición de este guion o de gc-respaldo/gc-restauracion se aplica en los
# metadatos al instante, pero surte efecto en la VM al reiniciarla.
set -euo pipefail
umask 022
export DEBIAN_FRONTEND=noninteractive

MD="http://metadata.google.internal/computeMetadata/v1"
VERSION_PG=16
CONF_PG="/etc/postgresql/$VERSION_PG/main/conf.d/90-gobernanza.conf"
VERSION_CLAVE=1
APT=(apt-get -o DPkg::Lock::Timeout=600 -y -qq)

metadato() { curl -fsS --retry 5 --retry-delay 3 -H 'Metadata-Flavor: Google' "$MD/$1"; }

# --- Zona horaria UTC (las horas de este guion y de los temporizadores son UTC) ------------------
timedatectl set-timezone UTC || true

# --- Componente «universe»: age y zram-tools viven ahí en la imagen mínima ----------------------
if [[ -f /etc/apt/sources.list.d/ubuntu.sources ]]; then
  sed -i '/^Components:/{/universe/!s/$/ universe/}' /etc/apt/sources.list.d/ubuntu.sources
fi
if [[ -f /etc/apt/sources.list ]]; then
  sed -i '/^deb /{/universe/!s/$/ universe/}' /etc/apt/sources.list
fi

# --- Paquetes y actualizaciones de seguridad automáticas ----------------------------------------
"${APT[@]}" update
"${APT[@]}" install "postgresql-$VERSION_PG" age jq curl ca-certificates iproute2 unattended-upgrades zram-tools >/dev/null
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'CONF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
CONF
# Reinicio automático cuando una actualización lo exige, fuera de la ventana de respaldo (07:00 UTC).
cat > /etc/apt/apt.conf.d/52gc-reinicio <<'CONF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-WithUsers "true";
Unattended-Upgrade::Automatic-Reboot-Time "09:30";
CONF
systemctl enable --now unattended-upgrades >/dev/null 2>&1 || true

# --- Intercambio comprimido en memoria (zram); sin archivo de intercambio en disco ---------------
if [[ -f /swapfile ]]; then
  swapoff /swapfile 2>/dev/null || true
  rm -f /swapfile
fi
sed -i '\|^/swapfile |d' /etc/fstab
cat > /etc/default/zramswap <<'CONF'
ALGO=zstd
PERCENT=50
PRIORITY=100
CONF
systemctl enable zramswap >/dev/null 2>&1 || true
systemctl restart zramswap || true

# --- PostgreSQL ajustado a 1 GB, en localhost y en la IP interna (bloque 5) ---------------------
# Escucha también en la IP interna de la VM para que Cloud Run (Direct VPC egress) llegue por la
# subred gc-us-east1-run. Dos capas limitan el acceso: la regla de cortafuegos
# gc-permitir-run-postgres (solo tcp 5432 desde esa subred) y pg_hba (solo el rol api, solo la
# base gobernanza, solo TLS y solo desde esa subred; más abajo).
ip_interna="$(metadato instance/network-interfaces/0/ip)"
rango_run="$(metadato instance/attributes/gc-rango-run)"
[[ "$ip_interna" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || { echo "arranque: IP interna con formato inválido" >&2; exit 1; }
[[ "$rango_run" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}/[0-9]{1,2}$ ]] || { echo "arranque: gc-rango-run con formato inválido" >&2; exit 1; }
# PostgreSQL escucha en la IP interna: debe arrancar cuando la red ya la tiene asignada. Sin esto,
# tras un reinicio podría arrancar antes y escuchar solo en localhost (se comprueba al final).
install -d -m 0755 "/etc/systemd/system/postgresql@$VERSION_PG-main.service.d"
cat > "/etc/systemd/system/postgresql@$VERSION_PG-main.service.d/gc-red.conf" <<'CONF'
[Unit]
After=network-online.target
Wants=network-online.target
CONF
systemctl daemon-reload
nuevo="$(mktemp)"
cat > "$nuevo" <<CONF
# Gestionado por infra/vm/arranque.sh; no editar a mano.
listen_addresses = 'localhost,$ip_interna'
shared_buffers = 128MB
effective_cache_size = 384MB
work_mem = 2MB
maintenance_work_mem = 32MB
max_connections = 30
password_encryption = scram-sha-256
ssl = on
ssl_min_protocol_version = 'TLSv1.2'
# Registro de cada conexión y desconexión (usuario, base, origen): control compensatorio de las
# excepciones de registros de flujo de VPC (.devsecops.yml). Nunca registra contraseñas.
log_connections = on
log_disconnections = on
ssl_cert_file = '/etc/ssl/certs/ssl-cert-snakeoil.pem'
ssl_key_file = '/etc/ssl/private/ssl-cert-snakeoil.key'
CONF
if ! cmp -s "$nuevo" "$CONF_PG"; then
  install -m 0644 -o root -g root "$nuevo" "$CONF_PG"
  systemctl restart postgresql
fi
rm -f "$nuevo"
systemctl enable --now postgresql >/dev/null 2>&1 || true

# pg_hba: una sola línea gestionada (marcada «# gc-api») delante de cualquier otra línea, para que
# ninguna regla posterior pueda rechazar o desviar al rol api. Las líneas locales (peer, scram) no
# se tocan. Si la línea ya está igual no se escribe nada; si cambió, se recarga la configuración.
HBA="/etc/postgresql/$VERSION_PG/main/pg_hba.conf"
hba_nuevo="$(mktemp)"
awk -v linea="hostssl gobernanza api $rango_run scram-sha-256 # gc-api" '
  /# gc-api$/ { next }
  !puesta && $0 !~ /^[[:space:]]*(#|$)/ { print linea; puesta = 1 }
  { print }
' "$HBA" > "$hba_nuevo"
recargar_hba=0
if ! cmp -s "$hba_nuevo" "$HBA"; then
  install -m 0640 -o postgres -g postgres "$hba_nuevo" "$HBA"
  recargar_hba=1
fi
rm -f "$hba_nuevo"

psql_postgres() { runuser -u postgres -- psql -X -At -v ON_ERROR_STOP=1 -d postgres "$@"; }
[[ "$(psql_postgres -c "SELECT count(*) FROM pg_roles WHERE rolname = 'app'")" == "1" ]] \
  || psql_postgres -c 'CREATE ROLE app NOLOGIN'
[[ "$(psql_postgres -c "SELECT count(*) FROM pg_database WHERE datname = 'gobernanza'")" == "1" ]] \
  || runuser -u postgres -- createdb gobernanza
[[ "$recargar_hba" == "0" ]] || psql_postgres -c 'SELECT pg_reload_conf()' >/dev/null

# --- Rol «api» y permisos de «app» (bloque 5) -----------------------------------------------------
# «api» es el rol con el que se conecta la API: LOGIN, sin superusuario ni BYPASSRLS (la seguridad
# a nivel de fila le aplica siempre), miembro de «app» y con tope de 20 conexiones (2 revisiones
# a la vez por 2 instancias por 4 conexiones = 16, más margen; max_connections es 30). Su contraseña se fija más abajo, tras leerla del
# secreto. Todo es idempotente.
[[ "$(psql_postgres -c "SELECT count(*) FROM pg_roles WHERE rolname = 'api'")" == "1" ]] \
  || psql_postgres -c 'CREATE ROLE api LOGIN'
psql_postgres -c 'ALTER ROLE api WITH LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE CONNECTION LIMIT 20'
psql_postgres -c 'GRANT app TO api'
# Permisos de «app» sobre el esquema public: los mismos que da la prueba db/pruebas/
# aislamiento_y_parametros.sql (líneas 7 y 8), más USAGE del esquema y los privilegios por defecto
# para lo que cree el migrador (corre como postgres). No se concede nada más: la bitácora sigue
# siendo de solo inserción porque lo impone un disparador, no un permiso.
runuser -u postgres -- psql -X -q -At -v ON_ERROR_STOP=1 -d gobernanza <<'SQL'
GRANT USAGE ON SCHEMA public TO app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO app;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT USAGE ON SEQUENCES TO app;
-- La tabla de huellas del migrador (db/aplicar_migraciones.sh) no es de la aplicación: la prueba
-- no la conoce y la API no debe poder alterar las huellas. Se revoca cada vez que esta sección
-- corre (el privilegio por defecto la habría concedido al crearla el migrador).
DO $$
BEGIN
  IF to_regclass('public.esquema_migraciones') IS NOT NULL THEN
    REVOKE ALL ON public.esquema_migraciones FROM app;
  END IF;
END
$$;
-- «cupo_tasa» solo se toca por consumir_cupos() (SECURITY DEFINER de gc_definidor, migración
-- 0005): «app» no necesita ningún privilegio sobre la tabla. Se revoca en cada arranque porque la
-- concesión de ALL TABLES de arriba y el privilegio por defecto la vuelven a otorgar.
DO $$
BEGIN
  IF to_regclass('public.cupo_tasa') IS NOT NULL THEN
    REVOKE ALL ON public.cupo_tasa FROM app;
  END IF;
END
$$;
SQL

# --- Configuración y guiones de respaldo (vienen de los metadatos de la instancia) --------------
install -d -m 0755 /etc/gc
deposito="$(metadato instance/attributes/gc-deposito)"
secreto="$(metadato instance/attributes/gc-secreto)"
proyecto="$(metadato instance/attributes/gc-proyecto)"
secreto_api="$(metadato instance/attributes/gc-secreto-api)"
for v in "$deposito" "$secreto" "$proyecto" "$secreto_api"; do
  [[ "$v" =~ ^[a-z0-9][a-z0-9._-]*$ ]] || { echo "arranque: metadato con formato inválido" >&2; exit 1; }
done
printf 'GC_DEPOSITO=%q\nGC_SECRETO=%q\nGC_PROYECTO=%q\n' "$deposito" "$secreto" "$proyecto" > /etc/gc/entorno
chmod 0644 /etc/gc/entorno

for guion in gc-respaldo gc-restauracion; do
  temporal="$(mktemp)"
  metadato "instance/attributes/$guion" > "$temporal"
  install -m 0750 -o root -g postgres "$temporal" "/usr/local/sbin/$guion"
  rm -f "$temporal"
done

# --- Temporizadores de systemd (antes del paso de la clave, para que existan aunque este falle) --
# El respaldo corre a diario; al terminar bien lanza la prueba de restauración (OnSuccess=). Un
# temporizador no vuelve a lanzar un servicio que sigue en curso, así que no se pisan.
cat > /etc/systemd/system/gc-respaldo.service <<CONF
[Unit]
Description=Respaldo cifrado de la base gobernanza
After=postgresql@$VERSION_PG-main.service network-online.target
Wants=postgresql@$VERSION_PG-main.service network-online.target
OnSuccess=gc-restauracion.service

[Service]
Type=oneshot
User=postgres
ExecStart=/usr/local/sbin/gc-respaldo
TimeoutStartSec=1800
Nice=10
NoNewPrivileges=true
PrivateTmp=true
ProtectHome=true
CONF
cat > /etc/systemd/system/gc-restauracion.service <<CONF
[Unit]
Description=Prueba de restauración del último respaldo
After=postgresql@$VERSION_PG-main.service network-online.target
Wants=postgresql@$VERSION_PG-main.service network-online.target

[Service]
Type=oneshot
User=postgres
ExecStart=/usr/local/sbin/gc-restauracion
TimeoutStartSec=1800
Nice=10
NoNewPrivileges=true
PrivateTmp=true
ProtectHome=true
CONF
cat > /etc/systemd/system/gc-respaldo.timer <<'CONF'
[Unit]
Description=Programación diaria del respaldo cifrado

[Timer]
OnCalendar=*-*-* 07:00:00 UTC
Persistent=true

[Install]
WantedBy=timers.target
CONF
# El temporizador de restauración de la versión anterior ya no existe.
systemctl disable --now gc-restauracion.timer >/dev/null 2>&1 || true
rm -f /etc/systemd/system/gc-restauracion.timer
systemctl daemon-reload
systemctl enable --now gc-respaldo.timer >/dev/null

# --- Clave de cifrado de los respaldos (age), versión 1 del secreto ------------------------------
# Todo el sistema usa siempre la versión 1, nunca «latest»: una versión agregada después nunca
# se utiliza. Solo se crea si el secreto aún no tiene versión 1. En el primer arranque el IAM
# puede tardar en propagarse: ante 403 o 404 se reintenta hasta unos 10 minutos. La clave
# privada vive solo en variables (la respuesta de la API también), nunca en un archivo.
token="$(metadato instance/service-accounts/default/token | jq -r .access_token)"
url="https://secretmanager.googleapis.com/v1/projects/$proyecto/secrets/$secreto"
# Devuelve «cuerpo<LF>código»; un error de red da código 000.
curl_secreto() { curl -sS --retry 3 -H @<(printf 'Authorization: Bearer %s\n' "$token") -w '\n%{http_code}' "$@" || printf '\n000'; }
clave=""
for intento in $(seq 1 60); do
  resp="$(curl_secreto "$url/versions/$VERSION_CLAVE:access")"
  codigo="${resp##*$'\n'}"
  case "$codigo" in
    200)
      clave="$(printf '%s' "${resp%$'\n'*}" | jq -r .payload.data | base64 -d)"
      break
      ;;
    400) echo "arranque: la versión $VERSION_CLAVE del secreto no es utilizable (HTTP 400)" >&2; exit 1 ;;
    404)
      # Sin versión 1: se intenta crearla directamente. No se consulta antes si el secreto
      # existe, porque eso exige secretmanager.secrets.get, que la VM no tiene (solo accede a
      # versiones y las agrega). Si el secreto aún no existe, addVersion da 404 y se reintenta;
      # si la creación ocurrió pero la respuesta se perdió, la lectura siguiente la encuentra.
      nueva="$(age-keygen 2>/dev/null)"
      resp="$(printf '%s\n' "$nueva" | jq -Rs '{payload: {data: @base64}}' \
        | curl_secreto -X POST -H 'Content-Type: application/json' --data-binary @- "$url:addVersion")"
      unset nueva
      if [[ "${resp##*$'\n'}" == "200" ]]; then
        [[ "$(printf '%s' "${resp%$'\n'*}" | jq -r .name)" == */versions/"$VERSION_CLAVE" ]] \
          || { echo "arranque: la versión creada no es la $VERSION_CLAVE; el secreto ya tenía versiones" >&2; exit 1; }
        continue
      fi
      codigo="${resp##*$'\n'}"
      ;;
  esac
  echo "arranque: clave aún no disponible (HTTP $codigo), intento $intento de 60" >&2
  sleep 10
done
[[ -n "$clave" ]] || { echo "arranque: no se pudo obtener ni crear la clave de respaldo" >&2; exit 1; }
publica="$(printf '%s\n' "$clave" | age-keygen -y)"
unset clave resp
printf '%s\n' "$publica" > /etc/gc/clave-publica.txt
chmod 0644 /etc/gc/clave-publica.txt

# --- Contraseña del rol «api», versión 1 de otro secreto (bloque 5) ------------------------------
# Mismo patrón que la clave de arriba y mismo cuidado con IAM: la VM puede acceder a versiones y
# agregarlas, pero NO tiene secretmanager.secrets.get; por eso no se consulta el secreto, solo se
# lee la versión 1 y, ante 404, se intenta crearla. La contraseña se genera aleatoria, vive solo
# en una variable y llega a psql por la entrada estándar (nunca en argumentos ni en archivos).
url_api="https://secretmanager.googleapis.com/v1/projects/$proyecto/secrets/$secreto_api"
clave_api=""
for intento in $(seq 1 60); do
  resp="$(curl_secreto "$url_api/versions/$VERSION_CLAVE:access")"
  codigo="${resp##*$'\n'}"
  case "$codigo" in
    200)
      clave_api="$(printf '%s' "${resp%$'\n'*}" | jq -r .payload.data | base64 -d)"
      break
      ;;
    400) echo "arranque: la versión $VERSION_CLAVE del secreto de la API no es utilizable (HTTP 400)" >&2; exit 1 ;;
    404)
      nueva="$(head -c 32 /dev/urandom | base64 | tr -d '/+=\n')"
      resp="$(printf '%s' "$nueva" | jq -Rs '{payload: {data: @base64}}' \
        | curl_secreto -X POST -H 'Content-Type: application/json' --data-binary @- "$url_api:addVersion")"
      unset nueva
      if [[ "${resp##*$'\n'}" == "200" ]]; then
        [[ "$(printf '%s' "${resp%$'\n'*}" | jq -r .name)" == */versions/"$VERSION_CLAVE" ]] \
          || { echo "arranque: la versión creada del secreto de la API no es la $VERSION_CLAVE; ya tenía versiones" >&2; exit 1; }
        continue
      fi
      codigo="${resp##*$'\n'}"
      ;;
  esac
  echo "arranque: contraseña de la API aún no disponible (HTTP $codigo), intento $intento de 60" >&2
  sleep 10
done
[[ -n "$clave_api" ]] || { echo "arranque: no se pudo obtener ni crear la contraseña del rol api" >&2; exit 1; }
[[ "$clave_api" =~ ^[A-Za-z0-9]{20,}$ ]] || { echo "arranque: la contraseña del rol api tiene un formato inesperado" >&2; exit 1; }
# El texto de la sentencia no debe llegar al registro de PostgreSQL ni siquiera si falla.
printf "SET log_statement = 'none';\nSET log_min_error_statement = 'panic';\nALTER ROLE api WITH PASSWORD '%s';\n" "$clave_api" \
  | psql_postgres -q -f -
unset clave_api resp
# --- PostgreSQL debe escuchar en la IP interna (Cloud Run llega por ahí) --------------------------
# Si arrancó antes de que la red tuviera la IP, solo escucha en localhost: se reinicia y se vuelve a
# comprobar. Sin esto, la API vería la base caída sin que nada lo avisara.
escucha_interna() { ss -ltn "sport = :5432" | grep -qF "$ip_interna:5432"; }
if ! escucha_interna; then
  echo "arranque: PostgreSQL no escucha en $ip_interna:5432; se reinicia" >&2
  systemctl restart postgresql
  for _ in $(seq 1 10); do escucha_interna && break; sleep 3; done
  escucha_interna || { echo "arranque: PostgreSQL sigue sin escuchar en $ip_interna:5432" >&2; exit 1; }
fi
echo "arranque: listo"
