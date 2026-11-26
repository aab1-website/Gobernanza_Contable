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
"${APT[@]}" install "postgresql-$VERSION_PG" age jq curl ca-certificates unattended-upgrades zram-tools >/dev/null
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

# --- PostgreSQL ajustado a 1 GB, solo en localhost ----------------------------------------------
# La red interna y pg_hba para Cloud Run llegan en el bloque 5 (con la API).
nuevo="$(mktemp)"
cat > "$nuevo" <<'CONF'
# Gestionado por infra/vm/arranque.sh; no editar a mano.
listen_addresses = 'localhost'
shared_buffers = 128MB
effective_cache_size = 384MB
work_mem = 2MB
maintenance_work_mem = 32MB
max_connections = 30
password_encryption = scram-sha-256
ssl = on
ssl_cert_file = '/etc/ssl/certs/ssl-cert-snakeoil.pem'
ssl_key_file = '/etc/ssl/private/ssl-cert-snakeoil.key'
CONF
if ! cmp -s "$nuevo" "$CONF_PG"; then
  install -m 0644 -o root -g root "$nuevo" "$CONF_PG"
  systemctl restart postgresql
fi
rm -f "$nuevo"
systemctl enable --now postgresql >/dev/null 2>&1 || true

psql_postgres() { runuser -u postgres -- psql -X -At -v ON_ERROR_STOP=1 -d postgres "$@"; }
[[ "$(psql_postgres -c "SELECT count(*) FROM pg_roles WHERE rolname = 'app'")" == "1" ]] \
  || psql_postgres -c 'CREATE ROLE app NOLOGIN'
[[ "$(psql_postgres -c "SELECT count(*) FROM pg_database WHERE datname = 'gobernanza'")" == "1" ]] \
  || runuser -u postgres -- createdb gobernanza

# --- Configuración y guiones de respaldo (vienen de los metadatos de la instancia) --------------
install -d -m 0755 /etc/gc
deposito="$(metadato instance/attributes/gc-deposito)"
secreto="$(metadato instance/attributes/gc-secreto)"
proyecto="$(metadato instance/attributes/gc-proyecto)"
for v in "$deposito" "$secreto" "$proyecto"; do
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
echo "arranque: listo"
