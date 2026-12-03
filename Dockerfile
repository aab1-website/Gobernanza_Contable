# Imagen de la API (apps/api) para Cloud Run. Contexto: la raíz del repositorio.
#
# Base: node:24-bookworm-slim fijada por digest, en las dos etapas. Se prefiere a distroless
# nodejs24 porque este último publicaba Node 24.14.0 al elegir (2026-11-26), por debajo del
# mínimo de `engines` (>=24.15.0), y para usar en producción el mismo Node que prueba el CI.
# Dependabot (ecosistema docker) propone los nuevos digests con espera de 7 días.

# --- Etapa 1: construcción -----------------------------------------------------------------------
FROM node:24-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS construir
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
WORKDIR /app
# pnpm de la versión fijada en packageManager (por Corepack).
RUN corepack enable
COPY . .
# Instalación reproducible y sin scripts de instalación (cadena de suministro, NPM-09 y NPM-10).
RUN pnpm install --frozen-lockfile --ignore-scripts
# `@gobernanza/api...` compila la API y, antes, los paquetes de los que depende (motor y paquete-bo).
RUN pnpm --filter "@gobernanza/api..." build
# `pnpm deploy` copia solo lo publicable (campo `files`: dist) y las dependencias de producción.
# pnpm 11 exige `--legacy` salvo que el espacio de trabajo use inject-workspace-packages; con --legacy
# los paquetes del espacio de trabajo (motor y paquete-bo) se copian con su `dist` a node_modules.
RUN pnpm --filter @gobernanza/api deploy --prod --legacy /prod/api

# --- Etapa 2: ejecución --------------------------------------------------------------------------
FROM node:24-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS ejecucion
ENV NODE_ENV=production
WORKDIR /app
# La imagen en ejecución no necesita npm, npx ni Corepack. Se quitan porque npm trae sus propias
# dependencias (undici, brace-expansion) con CVE de severidad alta que Trivy marca en la imagen, y
# porque reducen lo que un atacante con ejecución de código podría usar.
#
# Además se instalan las actualizaciones de seguridad de Debian: la base fijada por digest puede
# ir detrás de un parche ya publicado (p. ej. CVE-2025-6020 en libpam, corregido en deb12u3) y el
# job construir corre Trivy sobre la imagen antes de publicarla. Dependabot sigue actualizando el
# digest; este paso cubre el intervalo entre el parche de Debian y la nueva imagen de Node.
# El CI compila esta etapa sin caché (`no-cache-filters: ejecucion`): si la capa se reutilizara,
# quedaría con los paquetes del día en que se compiló por primera vez (pasó el 2026-11-29 con
# CVE-2026-124851 de zstd y CVE-2026-85091 de zlib, ya corregidos en deb12u1).
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
  && apt-get update \
  && apt-get -y --no-install-recommends upgrade \
  && apt-get clean \
  && rm -rf /var/lib/apt/lists/*
# Los archivos quedan de root y de solo lectura para el proceso: la aplicación no puede modificarse.
COPY --from=construir /prod/api/ ./
# Usuario no root con UID fijo (no existe en /etc/passwd; Node no lo necesita).
USER 10001:10001
EXPOSE 8080
# Cloud Run ignora HEALTHCHECK y sondea por su cuenta; esto sirve para Docker local y para los
# escáneres. Solo comprueba que el proceso responde: no toca la base (esa es /salud).
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8080/').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "dist/servidor.js"]
