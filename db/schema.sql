-- Gobernanza Contable · Bolivia
-- Esquema central (fuente única de verdad). PostgreSQL 16. Plataforma multiempresa.
--
-- Dos niveles de datos:
--   GLOBAL  (sin empresa_id): definiciones de parámetros, valores por país, plantillas de flujo y
--           controles obligatorios. Los leen todas las empresas; solo los escribe el administrador
--           de la plataforma.
--   EMPRESA (con empresa_id): parámetros propios, flujos, matriz de autoridad, personas, bitácora
--           y tabla unificada. Aislados entre empresas por seguridad a nivel de fila.
-- BORRADOR DE DISEÑO: no se ha ejecutado contra una base de datos. Se aplica mediante
-- migraciones versionadas una vez aprobado el plan maestro (docs/01-plan-maestro-arquitectura.md).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------- Tenencia e identidad ----------
CREATE TABLE empresa (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  razon_social text NOT NULL,
  nit          text NOT NULL UNIQUE,
  pais         char(2) NOT NULL DEFAULT 'BO',
  moneda       char(3) NOT NULL DEFAULT 'BOB',
  creado_en    timestamptz NOT NULL DEFAULT now()
);

-- Identidad global: una persona puede pertenecer a varias empresas (p. ej. un estudio contable).
CREATE TABLE usuario (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sub_idp    text NOT NULL UNIQUE,       -- identificador en el proveedor de identidad (OIDC)
  nombre     text NOT NULL,
  activo     boolean NOT NULL DEFAULT true
);

CREATE TABLE membresia (
  empresa_id uuid NOT NULL REFERENCES empresa(id),
  usuario_id uuid NOT NULL REFERENCES usuario(id),
  activa     boolean NOT NULL DEFAULT true,
  desde      date NOT NULL DEFAULT current_date,
  PRIMARY KEY (empresa_id, usuario_id)
);

CREATE TABLE rol (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresa(id),
  nombre     text NOT NULL,
  UNIQUE (empresa_id, nombre)
);

CREATE TABLE usuario_rol (
  empresa_id uuid NOT NULL REFERENCES empresa(id),
  usuario_id uuid NOT NULL REFERENCES usuario(id),
  rol_id     uuid NOT NULL REFERENCES rol(id),
  desde      date NOT NULL DEFAULT current_date,
  hasta      date,
  PRIMARY KEY (usuario_id, rol_id, desde)
);

-- ---------- Parámetros globales (comunes a todas las empresas) ----------
-- Catálogo de parámetros: qué existe, y si una empresa puede ajustarlo y en qué sentido.
CREATE TABLE parametro_def (
  clave          text PRIMARY KEY,        -- p. ej. iva_alicuota, umbral_bancarizacion, tope_agente
  descripcion    text NOT NULL,
  tipo           text NOT NULL CHECK (tipo IN ('numero', 'texto', 'booleano')),
  personalizable boolean NOT NULL DEFAULT false,
  -- Sentido en que la empresa puede apartarse del global: siempre hacia lo más estricto.
  sentido        text CHECK (sentido IN ('menor_o_igual', 'mayor_o_igual')),
  CHECK (NOT personalizable OR (tipo = 'numero' AND sentido IS NOT NULL))
);

-- Valor global de cada parámetro por país, con vigencia.
CREATE TABLE parametro_pais (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pais           char(2) NOT NULL,
  clave          text NOT NULL REFERENCES parametro_def(clave),
  valor          jsonb NOT NULL,          -- {"v": 13}
  base_normativa text NOT NULL,
  verificado     boolean NOT NULL DEFAULT false,
  vigente_desde  date NOT NULL,
  vigente_hasta  date,
  CHECK (vigente_hasta IS NULL OR vigente_hasta > vigente_desde),
  UNIQUE (pais, clave, vigente_desde)
);

-- Controles de diseño que ninguna empresa puede desactivar.
CREATE TABLE control_obligatorio (
  codigo      text PRIMARY KEY,           -- p. ej. segregacion_funciones
  descripcion text NOT NULL,
  norma       text NOT NULL,
  severidad   text NOT NULL CHECK (severidad IN ('error', 'aviso'))
);

-- ---------- Parámetros propios de cada empresa ----------
CREATE TABLE parametro_empresa (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id    uuid NOT NULL REFERENCES empresa(id),
  clave         text NOT NULL REFERENCES parametro_def(clave),
  valor         jsonb NOT NULL,
  vigente_desde date NOT NULL DEFAULT current_date,
  vigente_hasta date,
  definido_por  uuid NOT NULL REFERENCES usuario(id),
  CHECK (vigente_hasta IS NULL OR vigente_hasta > vigente_desde),
  UNIQUE (empresa_id, clave, vigente_desde)
);

-- Una empresa solo puede fijar parámetros personalizables y solo hacia lo más estricto.
CREATE FUNCTION parametro_empresa_valido() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  d parametro_def%ROWTYPE;
  g numeric;
  v numeric := (NEW.valor ->> 'v')::numeric;
BEGIN
  SELECT * INTO d FROM parametro_def WHERE clave = NEW.clave;
  IF NOT d.personalizable THEN
    RAISE EXCEPTION 'El parámetro % es global y no admite valor por empresa', NEW.clave;
  END IF;
  SELECT (p.valor ->> 'v')::numeric INTO g
    FROM parametro_pais p JOIN empresa e ON e.pais = p.pais
   WHERE e.id = NEW.empresa_id AND p.clave = NEW.clave
     AND p.vigente_desde <= NEW.vigente_desde
     AND (p.vigente_hasta IS NULL OR p.vigente_hasta > NEW.vigente_desde)
   ORDER BY p.vigente_desde DESC LIMIT 1;
  IF g IS NOT NULL AND ((d.sentido = 'menor_o_igual' AND v > g) OR (d.sentido = 'mayor_o_igual' AND v < g)) THEN
    RAISE EXCEPTION 'El valor % de % es menos estricto que el global %', v, NEW.clave, g;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER parametro_empresa_control BEFORE INSERT OR UPDATE ON parametro_empresa
  FOR EACH ROW EXECUTE FUNCTION parametro_empresa_valido();

-- ---------- Diseño de flujos ----------
CREATE TYPE familia_flujo AS ENUM ('costo', 'ingreso');
CREATE TYPE tipo_paso AS ENUM ('manual', 'automatico', 'decision', 'registro');
CREATE TYPE modo_decision AS ENUM ('matriz', 'humano', 'agente');

-- Plantillas globales: flujos estándar que cada empresa copia y adapta.
CREATE TABLE plantilla_flujo (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pais       char(2) NOT NULL,
  nombre     text NOT NULL,
  familia    familia_flujo NOT NULL,
  tratamiento_fiscal text NOT NULL CHECK (tratamiento_fiscal IN ('iva', 'sin_iva')),
  codigo_apqc text,
  version    integer NOT NULL DEFAULT 1,
  definicion jsonb NOT NULL,              -- pasos de la plantilla
  UNIQUE (pais, nombre, version)
);

CREATE TABLE flujo (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresa(id),
  plantilla_id uuid REFERENCES plantilla_flujo(id),  -- nulo si la empresa lo creó desde cero
  nombre     text NOT NULL,
  familia    familia_flujo NOT NULL,
  tratamiento_fiscal text NOT NULL CHECK (tratamiento_fiscal IN ('iva', 'sin_iva')),
  codigo_apqc text,                       -- referencia al PCF, p. ej. 9.6.1
  UNIQUE (empresa_id, nombre)
);

CREATE TABLE flujo_version (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id   uuid NOT NULL REFERENCES empresa(id),
  flujo_id     uuid NOT NULL REFERENCES flujo(id),
  version      integer NOT NULL,
  publicada_en timestamptz,
  publicada_por uuid REFERENCES usuario(id),
  UNIQUE (flujo_id, version)
);

CREATE TABLE paso (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id       uuid NOT NULL REFERENCES empresa(id),
  flujo_version_id uuid NOT NULL REFERENCES flujo_version(id),
  orden            integer NOT NULL,
  nombre           text NOT NULL,
  tipo             tipo_paso NOT NULL,
  rol_id           uuid REFERENCES rol(id),
  norma            text,                  -- p. ej. 'ISO 37001:2025, 8.3'
  evidencia_exigida text,
  regla            text,                  -- pasos automáticos: identificador de la regla
  modo             modo_decision,         -- pasos de decisión
  autonomia_limite numeric(18,2),         -- agente: importe máximo que decide sin confirmación humana
  criterios        text,
  configuracion    jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (flujo_version_id, orden),
  CHECK (tipo <> 'decision' OR modo IS NOT NULL),
  CHECK (tipo <> 'automatico' OR regla IS NOT NULL)
);

CREATE TABLE regla_autoridad (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresa(id),
  familia    familia_flujo NOT NULL,
  desde      numeric(18,2) NOT NULL,
  hasta      numeric(18,2),
  rol_id     uuid NOT NULL REFERENCES rol(id),
  vigente_desde date NOT NULL DEFAULT current_date,
  vigente_hasta date,
  CHECK (hasta IS NULL OR hasta > desde)
);

-- ---------- Ejecución ----------
CREATE TYPE estado_instancia AS ENUM ('en_curso', 'bloqueada', 'rechazada', 'completada');
CREATE TYPE tipo_actor AS ENUM ('persona', 'sistema', 'agente');

CREATE TABLE instancia (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id       uuid NOT NULL REFERENCES empresa(id),
  codigo           text NOT NULL,
  flujo_version_id uuid NOT NULL REFERENCES flujo_version(id),
  solicitante_id   uuid NOT NULL REFERENCES usuario(id),
  estado           estado_instancia NOT NULL DEFAULT 'en_curso',
  paso_actual      integer NOT NULL DEFAULT 1,
  datos            jsonb NOT NULL,        -- descripción, contraparte, importe, documento, medio de pago
  creado_en        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (empresa_id, codigo)
);

-- Bitácora de acciones: solo inserción, encadenada por huella dentro de cada empresa.
CREATE TABLE accion (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  empresa_id     uuid NOT NULL REFERENCES empresa(id),
  secuencia      bigint NOT NULL,          -- correlativo por empresa
  instancia_id   uuid NOT NULL REFERENCES instancia(id),
  paso_id        uuid REFERENCES paso(id),
  paso_nombre    text NOT NULL,
  actor_tipo     tipo_actor NOT NULL,
  usuario_id     uuid REFERENCES usuario(id),
  rol_nombre     text,
  agente_modelo  text,                     -- agente: modelo y versión del prompt
  resultado      text NOT NULL,
  fundamento     text,
  norma          text,
  datos          jsonb NOT NULL DEFAULT '{}'::jsonb,
  creado_en      timestamptz NOT NULL DEFAULT now(),
  huella_previa  char(64) NOT NULL,
  huella         char(64) NOT NULL,
  UNIQUE (empresa_id, secuencia),
  CHECK (actor_tipo <> 'persona' OR usuario_id IS NOT NULL),
  CHECK (actor_tipo <> 'agente' OR agente_modelo IS NOT NULL)
);
CREATE INDEX accion_instancia_idx ON accion (instancia_id, secuencia);

CREATE TABLE evidencia (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id  uuid NOT NULL REFERENCES empresa(id),
  accion_id   bigint NOT NULL REFERENCES accion(id),
  tipo        text NOT NULL,
  nombre      text NOT NULL,
  sha256      char(64) NOT NULL,           -- huella del archivo
  ubicacion   text NOT NULL,               -- clave en almacenamiento de objetos
  conservar_hasta date NOT NULL
);

CREATE FUNCTION accion_inmutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'La bitácora de acciones es de solo inserción';
END;
$$;
CREATE TRIGGER accion_sin_cambios BEFORE UPDATE OR DELETE ON accion
  FOR EACH ROW EXECUTE FUNCTION accion_inmutable();

-- ---------- Tabla unificada de costos e ingresos ----------
CREATE TABLE registro_unificado (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id       uuid NOT NULL REFERENCES empresa(id),
  codigo           text NOT NULL,
  fecha            date NOT NULL,
  familia          familia_flujo NOT NULL,
  instancia_id     uuid NOT NULL UNIQUE REFERENCES instancia(id),
  flujo_version_id uuid NOT NULL REFERENCES flujo_version(id),
  concepto         text NOT NULL,
  contraparte      text NOT NULL,
  contraparte_nit  text,
  documento_tipo   text NOT NULL,
  documento_numero text,
  codigo_autorizacion text,                -- código de la factura ante el SIN
  moneda           char(3) NOT NULL,
  tipo_cambio      numeric(18,6) NOT NULL DEFAULT 1,
  importe_neto     numeric(18,2) NOT NULL,
  iva              numeric(18,2) NOT NULL DEFAULT 0,
  importe_total    numeric(18,2) NOT NULL,
  retencion_iue    numeric(18,2) NOT NULL DEFAULT 0,
  retencion_it     numeric(18,2) NOT NULL DEFAULT 0,
  it               numeric(18,2) NOT NULL DEFAULT 0,
  importe_liquido  numeric(18,2) NOT NULL,
  estado           text NOT NULL DEFAULT 'listo' CHECK (estado IN ('listo', 'exportado', 'contabilizado', 'revertido')),
  accion_cierre_id bigint NOT NULL REFERENCES accion(id),
  huella_cierre    char(64) NOT NULL,
  UNIQUE (empresa_id, codigo),
  CHECK (importe_total >= 0 AND importe_neto >= 0)
);
CREATE INDEX registro_fecha_idx ON registro_unificado (empresa_id, fecha);

-- Asiento propuesto: líneas al debe y al haber de cada registro.
CREATE TABLE registro_linea (
  registro_id uuid NOT NULL REFERENCES registro_unificado(id),
  empresa_id  uuid NOT NULL REFERENCES empresa(id),
  linea       integer NOT NULL,
  cuenta      text NOT NULL,
  debe        numeric(18,2) NOT NULL DEFAULT 0,
  haber       numeric(18,2) NOT NULL DEFAULT 0,
  PRIMARY KEY (registro_id, linea),
  CHECK ((debe = 0) <> (haber = 0))
);

-- ---------- Seguridad a nivel de fila ----------
-- La aplicación fija app.empresa_id en cada transacción (SET LOCAL) con el valor del token.
-- El rol de la aplicación no es dueño de las tablas ni tiene BYPASSRLS.
ALTER TABLE membresia          ENABLE ROW LEVEL SECURITY;
ALTER TABLE parametro_empresa  ENABLE ROW LEVEL SECURITY;
ALTER TABLE rol                ENABLE ROW LEVEL SECURITY;
ALTER TABLE usuario_rol        ENABLE ROW LEVEL SECURITY;
ALTER TABLE flujo              ENABLE ROW LEVEL SECURITY;
ALTER TABLE flujo_version      ENABLE ROW LEVEL SECURITY;
ALTER TABLE paso               ENABLE ROW LEVEL SECURITY;
ALTER TABLE regla_autoridad    ENABLE ROW LEVEL SECURITY;
ALTER TABLE instancia          ENABLE ROW LEVEL SECURITY;
ALTER TABLE accion             ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidencia          ENABLE ROW LEVEL SECURITY;
ALTER TABLE registro_unificado ENABLE ROW LEVEL SECURITY;
ALTER TABLE registro_linea     ENABLE ROW LEVEL SECURITY;

ALTER TABLE membresia          FORCE ROW LEVEL SECURITY;
ALTER TABLE parametro_empresa  FORCE ROW LEVEL SECURITY;
ALTER TABLE rol                FORCE ROW LEVEL SECURITY;
ALTER TABLE usuario_rol        FORCE ROW LEVEL SECURITY;
ALTER TABLE flujo              FORCE ROW LEVEL SECURITY;
ALTER TABLE flujo_version      FORCE ROW LEVEL SECURITY;
ALTER TABLE paso               FORCE ROW LEVEL SECURITY;
ALTER TABLE regla_autoridad    FORCE ROW LEVEL SECURITY;
ALTER TABLE instancia          FORCE ROW LEVEL SECURITY;
ALTER TABLE accion             FORCE ROW LEVEL SECURITY;
ALTER TABLE evidencia          FORCE ROW LEVEL SECURITY;
ALTER TABLE registro_unificado FORCE ROW LEVEL SECURITY;
ALTER TABLE registro_linea     FORCE ROW LEVEL SECURITY;

CREATE FUNCTION empresa_actual() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.empresa_id', true), '')::uuid
$$;

CREATE FUNCTION usuario_actual() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.usuario_id', true), '')::uuid
$$;
CREATE FUNCTION es_admin_plataforma() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT coalesce(current_setting('app.rol_plataforma', true), '') = 'admin'
$$;

-- Membresía: la empresa activa ve a sus miembros; cada persona ve sus propias membresías
-- (para elegir empresa al iniciar sesión).
CREATE POLICY aislamiento ON membresia
  USING (empresa_id = empresa_actual() OR usuario_id = usuario_actual())
  WITH CHECK (empresa_id = empresa_actual());
CREATE POLICY aislamiento ON parametro_empresa  USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
CREATE POLICY aislamiento ON rol                USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
CREATE POLICY aislamiento ON usuario_rol        USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
CREATE POLICY aislamiento ON flujo              USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
CREATE POLICY aislamiento ON flujo_version      USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
CREATE POLICY aislamiento ON paso               USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
CREATE POLICY aislamiento ON regla_autoridad    USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
CREATE POLICY aislamiento ON instancia          USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
CREATE POLICY aislamiento ON accion             USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
CREATE POLICY aislamiento ON evidencia          USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
CREATE POLICY aislamiento ON registro_unificado USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
CREATE POLICY aislamiento ON registro_linea     USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());

-- ---------- Tablas globales: lectura para todos, escritura solo del administrador de plataforma ----------
ALTER TABLE parametro_def       ENABLE ROW LEVEL SECURITY;
ALTER TABLE parametro_pais      ENABLE ROW LEVEL SECURITY;
ALTER TABLE control_obligatorio ENABLE ROW LEVEL SECURITY;
ALTER TABLE plantilla_flujo     ENABLE ROW LEVEL SECURITY;
ALTER TABLE parametro_def       FORCE ROW LEVEL SECURITY;
ALTER TABLE parametro_pais      FORCE ROW LEVEL SECURITY;
ALTER TABLE control_obligatorio FORCE ROW LEVEL SECURITY;
ALTER TABLE plantilla_flujo     FORCE ROW LEVEL SECURITY;

CREATE POLICY lectura_global ON parametro_def       FOR SELECT USING (true);
CREATE POLICY lectura_global ON parametro_pais      FOR SELECT USING (true);
CREATE POLICY lectura_global ON control_obligatorio FOR SELECT USING (true);
CREATE POLICY lectura_global ON plantilla_flujo     FOR SELECT USING (true);
CREATE POLICY escritura_plataforma ON parametro_def       FOR ALL USING (es_admin_plataforma()) WITH CHECK (es_admin_plataforma());
CREATE POLICY escritura_plataforma ON parametro_pais      FOR ALL USING (es_admin_plataforma()) WITH CHECK (es_admin_plataforma());
CREATE POLICY escritura_plataforma ON control_obligatorio FOR ALL USING (es_admin_plataforma()) WITH CHECK (es_admin_plataforma());
CREATE POLICY escritura_plataforma ON plantilla_flujo     FOR ALL USING (es_admin_plataforma()) WITH CHECK (es_admin_plataforma());

-- Valor vigente de un parámetro para la empresa activa: el propio si existe, si no el global del país.
CREATE FUNCTION parametro_vigente(p_clave text, p_fecha date DEFAULT current_date) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT coalesce(
    (SELECT pe.valor FROM parametro_empresa pe
      WHERE pe.empresa_id = empresa_actual() AND pe.clave = p_clave
        AND pe.vigente_desde <= p_fecha AND (pe.vigente_hasta IS NULL OR pe.vigente_hasta > p_fecha)
      ORDER BY pe.vigente_desde DESC LIMIT 1),
    (SELECT pp.valor FROM parametro_pais pp JOIN empresa e ON e.pais = pp.pais
      WHERE e.id = empresa_actual() AND pp.clave = p_clave
        AND pp.vigente_desde <= p_fecha AND (pp.vigente_hasta IS NULL OR pp.vigente_hasta > p_fecha)
      ORDER BY pp.vigente_desde DESC LIMIT 1))
$$;

-- Empresa: visible la activa y aquellas donde la persona tiene membresía.
ALTER TABLE empresa ENABLE ROW LEVEL SECURITY;
ALTER TABLE empresa FORCE ROW LEVEL SECURITY;
CREATE POLICY visibilidad ON empresa FOR SELECT
  USING (id = empresa_actual() OR EXISTS (
    SELECT 1 FROM membresia m WHERE m.empresa_id = empresa.id AND m.usuario_id = usuario_actual() AND m.activa));
CREATE POLICY alta_plataforma ON empresa FOR ALL USING (es_admin_plataforma()) WITH CHECK (es_admin_plataforma());

-- Usuario: visible para sí mismo y para las empresas donde es miembro.
ALTER TABLE usuario ENABLE ROW LEVEL SECURITY;
ALTER TABLE usuario FORCE ROW LEVEL SECURITY;
CREATE POLICY visibilidad ON usuario FOR SELECT
  USING (id = usuario_actual() OR EXISTS (
    SELECT 1 FROM membresia m WHERE m.usuario_id = usuario.id AND m.empresa_id = empresa_actual()));
CREATE POLICY alta_plataforma ON usuario FOR ALL USING (es_admin_plataforma()) WITH CHECK (es_admin_plataforma());
-- Migración 0002 · Resolución de la persona por su identificador en el proveedor de identidad.
--
-- La seguridad a nivel de fila de «usuario» solo deja ver a la persona misma o a sus compañeros de
-- la empresa activa (policy «visibilidad»). Antes de saber quién es la persona la API no puede
-- fijar app.usuario_id, así que no puede buscarla por sub_idp. Esta función resuelve esa búsqueda
-- y nada más: recibe el «sub» ya verificado del token y devuelve solo el id de una persona ACTIVA
-- (nada de nombre ni de otras filas). Desactivar a una persona (usuario.activo = false) le corta
-- el acceso en la siguiente petición, sin esperar a que venza su token.
--
-- SECURITY DEFINER: corre con los privilegios de quien aplica la migración (el superusuario
-- «postgres» en la VM, que no está sujeto a la seguridad a nivel de fila). Si el dueño no fuera
-- superusuario, FORCE ROW LEVEL SECURITY le ocultaría las filas y la función devolvería siempre
-- NULL. El search_path fijo y los nombres calificados impiden que un objeto de otro esquema
-- suplante a «usuario».
CREATE FUNCTION usuario_por_sub(p_sub text) RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, public
AS $$
  SELECT u.id FROM public.usuario u WHERE u.sub_idp = p_sub AND u.activo
$$;

REVOKE ALL ON FUNCTION usuario_por_sub(text) FROM PUBLIC;

-- Solo el rol «app» (el de la API) la ejecuta. En la VM el rol existe antes de migrar
-- (infra/vm/arranque.sh); en las pruebas se crea antes de aplicar las migraciones.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app') THEN
    GRANT EXECUTE ON FUNCTION usuario_por_sub(text) TO app;
  END IF;
END
$$;

-- Membresía: la política única «aislamiento» (0001) valía para todas las órdenes, así que una
-- persona sin empresa activa podía BORRAR o ACTUALIZAR sus propias membresías (le bastaba que
-- usuario_id = usuario_actual()). Ahora se separa: la LECTURA admite las membresías propias (para
-- elegir empresa al iniciar sesión, GET /empresas) y la ESCRITURA exige la empresa activa.
DROP POLICY aislamiento ON membresia;
CREATE POLICY lectura ON membresia FOR SELECT
  USING (empresa_id = empresa_actual() OR usuario_id = usuario_actual());
CREATE POLICY alta ON membresia FOR INSERT
  WITH CHECK (empresa_id = empresa_actual());
CREATE POLICY cambio ON membresia FOR UPDATE
  USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
CREATE POLICY baja ON membresia FOR DELETE
  USING (empresa_id = empresa_actual());
-- Migración 0003 · Dueño sin login de usuario_por_sub.
--
-- La 0002 dejó como dueño de la función SECURITY DEFINER al superusuario que migra («postgres»):
-- si alguien lograra ejecutar código con esa función, lo haría con un superusuario. Ahora el dueño
-- es «gc_definidor», un rol sin login, sin superusuario, sin BYPASSRLS y sin herencia, con solo lo
-- que la función necesita: leer id, sub_idp y activo de «usuario». «usuario» tiene FORCE ROW LEVEL
-- SECURITY y gc_definidor no es su dueño, así que necesita una política propia que le deje ver las
-- filas (resolucion_sub); sin ella la función devolvería siempre NULL.
-- No se concede gc_definidor a ningún rol: nadie puede hacer SET ROLE hacia él.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gc_definidor') THEN
    CREATE ROLE gc_definidor NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT;
  END IF;
END
$$;
-- Si el rol ya existía (de otra manera), se le imponen igualmente los atributos seguros.
ALTER ROLE gc_definidor NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT;

GRANT USAGE ON SCHEMA public TO gc_definidor;
GRANT SELECT (id, sub_idp, activo) ON usuario TO gc_definidor;
-- Esta política debe seguir siendo USING (true): la política «visibilidad» de «usuario» consulta
-- «membresia», sobre la que gc_definidor no tiene permiso. Con otra condición, usuario_por_sub
-- fallaría para todos.
CREATE POLICY resolucion_sub ON usuario FOR SELECT TO gc_definidor USING (true);
ALTER FUNCTION usuario_por_sub(text) OWNER TO gc_definidor;
-- Migración 0004 · Esquema de ejecución y bitácora (fase 2, bloque 10).
--
-- 1. Aislamiento por clave foránea compuesta (empresa_id).
-- 2. Diseño publicado inmutable.
-- 3. Bitácora encadenada dentro de la base (secuencia y huella SHA-256 por empresa).
-- 4. verificar_cadena().
-- 5. Correlativos por empresa.
-- 6. Claves de idempotencia.
-- 7. Parámetro vigente: el más estricto, con detalle de origen.
-- 8. Copia de plantillas a una empresa.
--
-- Solo hacia adelante. Antes de aplicarla en una base con datos se comprueba que «accion» esté
-- vacía: las huellas escritas antes de esta migración no siguen el contenido canónico de abajo.

-- Guarda: las huellas escritas antes de esta migración no siguen el contenido canónico de abajo,
-- así que no se encadena sobre ellas.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.accion) THEN
    RAISE EXCEPTION 'La tabla accion ya tiene filas: la migración 0004 no encadena sobre huellas anteriores';
  END IF;
END
$$;

-- Sin tablas temporales para PUBLIC: una persona con acceso a la base no puede crear en su sesión
-- una tabla temporal homónima de una tabla de la aplicación (las funciones nuevas, además, fijan
-- su search_path con pg_temp al final).
DO $$
BEGIN
  EXECUTE format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC', current_database());
END
$$;

-- ---------- 1. Claves foráneas compuestas ----------
-- Una clave foránea comprueba la fila referida sin pasar por la seguridad a nivel de fila, así que
-- con las claves simples una empresa podía apuntar a filas de otra. Con (id, empresa_id) en la
-- referencia, la base rechaza cualquier cruce entre empresas.
ALTER TABLE rol                ADD CONSTRAINT rol_id_empresa_uq                UNIQUE (id, empresa_id);
ALTER TABLE flujo              ADD CONSTRAINT flujo_id_empresa_uq              UNIQUE (id, empresa_id);
ALTER TABLE flujo_version      ADD CONSTRAINT flujo_version_id_empresa_uq      UNIQUE (id, empresa_id);
ALTER TABLE paso               ADD CONSTRAINT paso_id_empresa_uq               UNIQUE (id, empresa_id);
ALTER TABLE instancia          ADD CONSTRAINT instancia_id_empresa_uq          UNIQUE (id, empresa_id);
ALTER TABLE accion             ADD CONSTRAINT accion_id_empresa_uq             UNIQUE (id, empresa_id);
ALTER TABLE registro_unificado ADD CONSTRAINT registro_unificado_id_empresa_uq UNIQUE (id, empresa_id);

ALTER TABLE usuario_rol        DROP CONSTRAINT usuario_rol_rol_id_fkey;
ALTER TABLE flujo_version      DROP CONSTRAINT flujo_version_flujo_id_fkey;
ALTER TABLE paso               DROP CONSTRAINT paso_flujo_version_id_fkey;
ALTER TABLE paso               DROP CONSTRAINT paso_rol_id_fkey;
ALTER TABLE regla_autoridad    DROP CONSTRAINT regla_autoridad_rol_id_fkey;
ALTER TABLE instancia          DROP CONSTRAINT instancia_flujo_version_id_fkey;
ALTER TABLE accion             DROP CONSTRAINT accion_instancia_id_fkey;
ALTER TABLE accion             DROP CONSTRAINT accion_paso_id_fkey;
ALTER TABLE evidencia          DROP CONSTRAINT evidencia_accion_id_fkey;
ALTER TABLE registro_unificado DROP CONSTRAINT registro_unificado_instancia_id_fkey;
ALTER TABLE registro_unificado DROP CONSTRAINT registro_unificado_flujo_version_id_fkey;
ALTER TABLE registro_unificado DROP CONSTRAINT registro_unificado_accion_cierre_id_fkey;
ALTER TABLE registro_linea     DROP CONSTRAINT registro_linea_registro_id_fkey;

ALTER TABLE usuario_rol ADD CONSTRAINT usuario_rol_rol_fk
  FOREIGN KEY (rol_id, empresa_id) REFERENCES rol (id, empresa_id);
-- Quien recibe un rol debe ser miembro de la empresa (la membresía puede estar inactiva: la vigencia
-- del rol y de la membresía se valoran aparte).
ALTER TABLE usuario_rol ADD CONSTRAINT usuario_rol_membresia_fk
  FOREIGN KEY (empresa_id, usuario_id) REFERENCES membresia (empresa_id, usuario_id);
ALTER TABLE flujo_version ADD CONSTRAINT flujo_version_flujo_fk
  FOREIGN KEY (flujo_id, empresa_id) REFERENCES flujo (id, empresa_id);
ALTER TABLE paso ADD CONSTRAINT paso_flujo_version_fk
  FOREIGN KEY (flujo_version_id, empresa_id) REFERENCES flujo_version (id, empresa_id);
ALTER TABLE paso ADD CONSTRAINT paso_rol_fk
  FOREIGN KEY (rol_id, empresa_id) REFERENCES rol (id, empresa_id);
ALTER TABLE regla_autoridad ADD CONSTRAINT regla_autoridad_rol_fk
  FOREIGN KEY (rol_id, empresa_id) REFERENCES rol (id, empresa_id);
ALTER TABLE instancia ADD CONSTRAINT instancia_flujo_version_fk
  FOREIGN KEY (flujo_version_id, empresa_id) REFERENCES flujo_version (id, empresa_id);
ALTER TABLE accion ADD CONSTRAINT accion_instancia_fk
  FOREIGN KEY (instancia_id, empresa_id) REFERENCES instancia (id, empresa_id);
ALTER TABLE accion ADD CONSTRAINT accion_paso_fk
  FOREIGN KEY (paso_id, empresa_id) REFERENCES paso (id, empresa_id);
ALTER TABLE evidencia ADD CONSTRAINT evidencia_accion_fk
  FOREIGN KEY (accion_id, empresa_id) REFERENCES accion (id, empresa_id);
ALTER TABLE registro_unificado ADD CONSTRAINT registro_unificado_instancia_fk
  FOREIGN KEY (instancia_id, empresa_id) REFERENCES instancia (id, empresa_id);
ALTER TABLE registro_unificado ADD CONSTRAINT registro_unificado_flujo_version_fk
  FOREIGN KEY (flujo_version_id, empresa_id) REFERENCES flujo_version (id, empresa_id);
ALTER TABLE registro_unificado ADD CONSTRAINT registro_unificado_accion_cierre_fk
  FOREIGN KEY (accion_cierre_id, empresa_id) REFERENCES accion (id, empresa_id);
ALTER TABLE registro_linea ADD CONSTRAINT registro_linea_registro_fk
  FOREIGN KEY (registro_id, empresa_id) REFERENCES registro_unificado (id, empresa_id);

-- ---------- 2. Diseño publicado inmutable ----------
-- Una instancia conserva la versión con la que nació: una versión publicada no cambia, y tampoco
-- sus pasos. FOR SHARE sobre la versión impide que una publicación concurrente deje pasar un
-- cambio de pasos a medias.
CREATE FUNCTION paso_version_publicada() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_id uuid;
  v_version integer;
  v_publicada timestamptz;
BEGIN
  FOR v_id IN SELECT DISTINCT x FROM unnest(ARRAY[
      CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN OLD.flujo_version_id END,
      CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN NEW.flujo_version_id END]) AS x WHERE x IS NOT NULL
  LOOP
    SELECT fv.version, fv.publicada_en INTO v_version, v_publicada
      FROM flujo_version fv WHERE fv.id = v_id FOR SHARE;
    IF v_publicada IS NOT NULL THEN
      RAISE EXCEPTION 'La versión % del flujo está publicada y no admite cambios', v_version;
    END IF;
  END LOOP;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER paso_publicado_inmutable BEFORE INSERT OR UPDATE OR DELETE ON paso
  FOR EACH ROW EXECUTE FUNCTION paso_version_publicada();

CREATE FUNCTION flujo_version_publicada_inmutable() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.publicada_en IS NOT NULL THEN
      RAISE EXCEPTION 'La versión % del flujo no puede nacer publicada: se crea, se le agregan los pasos y se publica', NEW.version;
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.publicada_en IS NOT NULL THEN
    RAISE EXCEPTION 'La versión % del flujo está publicada y no admite cambios', OLD.version;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF NEW.publicada_en IS NOT NULL AND NOT EXISTS (SELECT 1 FROM paso p WHERE p.flujo_version_id = NEW.id) THEN
    RAISE EXCEPTION 'La versión % del flujo no puede publicarse sin pasos', NEW.version;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER flujo_version_publicada_sin_cambios BEFORE INSERT OR UPDATE OR DELETE ON flujo_version
  FOR EACH ROW EXECUTE FUNCTION flujo_version_publicada_inmutable();

CREATE FUNCTION instancia_sobre_version_publicada() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_publicada timestamptz;
  v_version integer;
BEGIN
  SELECT fv.version, fv.publicada_en INTO v_version, v_publicada
    FROM flujo_version fv WHERE fv.id = NEW.flujo_version_id FOR SHARE;
  IF v_publicada IS NULL THEN
    RAISE EXCEPTION 'Una instancia solo nace sobre una versión publicada del flujo';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER instancia_version_publicada BEFORE INSERT ON instancia
  FOR EACH ROW EXECUTE FUNCTION instancia_sobre_version_publicada();

-- Una instancia conserva la versión con la que nació: no se le cambian la versión, la empresa ni el
-- solicitante (el resto de sus columnas, como estado y paso actual, sí avanza).
CREATE FUNCTION instancia_campos_fijos() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.flujo_version_id IS DISTINCT FROM OLD.flujo_version_id THEN
    RAISE EXCEPTION 'La instancia conserva la versión del flujo con la que nació y no admite cambiarla';
  END IF;
  IF NEW.empresa_id IS DISTINCT FROM OLD.empresa_id THEN
    RAISE EXCEPTION 'La empresa de una instancia no admite cambios';
  END IF;
  IF NEW.solicitante_id IS DISTINCT FROM OLD.solicitante_id THEN
    RAISE EXCEPTION 'El solicitante de una instancia no admite cambios';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER instancia_sin_cambio_de_version BEFORE UPDATE ON instancia
  FOR EACH ROW EXECUTE FUNCTION instancia_campos_fijos();

-- ---------- 3. Bitácora encadenada en la base ----------
-- Contenido canónico de una acción: lo que entra en la huella. Un arreglo JSON (el orden de los
-- campos es fijo), con la fecha en UTC y microsegundos. Cambiarlo invalida toda huella anterior.
CREATE FUNCTION accion_contenido_canonico(a accion) RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT jsonb_build_array(a.empresa_id, a.secuencia, a.instancia_id, a.paso_id, a.paso_nombre,
    a.actor_tipo, a.usuario_id, a.rol_nombre, a.agente_modelo, a.resultado, a.fundamento, a.norma,
    a.datos, to_char(a.creado_en AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))::text
$$;

-- Antes de insertar, la base asigna la secuencia, la huella previa, la hora y la huella. Lo que
-- mande el cliente en esos campos se ignora. El candado consultivo por empresa serializa las
-- inserciones de una misma empresa hasta el fin de la transacción: sin él, dos inserciones
-- paralelas leerían la misma última fila y bifurcarían la cadena. Exige READ COMMITTED (la
-- consulta de la última fila debe ver lo que confirmó quien tenía el candado antes).
CREATE FUNCTION accion_encadenar() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_secuencia bigint;
  v_huella text;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'La bitácora exige READ COMMITTED';
  END IF;
  PERFORM pg_advisory_xact_lock(7305, hashtext(NEW.empresa_id::text));
  SELECT a.secuencia, a.huella INTO v_secuencia, v_huella
    FROM accion a WHERE a.empresa_id = NEW.empresa_id
   ORDER BY a.secuencia DESC LIMIT 1;
  NEW.secuencia := coalesce(v_secuencia, 0) + 1;
  NEW.huella_previa := coalesce(v_huella, repeat('0', 64));
  NEW.creado_en := clock_timestamp();
  NEW.huella := encode(sha256(convert_to(NEW.huella_previa || accion_contenido_canonico(NEW), 'UTF8')), 'hex');
  RETURN NEW;
END;
$$;
CREATE TRIGGER accion_encadenar BEFORE INSERT ON accion
  FOR EACH ROW EXECUTE FUNCTION accion_encadenar();

-- ---------- 4. Verificación de la cadena ----------
-- Recorre la cadena de la empresa activa y devuelve si es íntegra, cuántas acciones tiene y la
-- primera secuencia alterada (salto de secuencia, huella previa que no enlaza, o huella distinta de
-- la recalculada).
CREATE FUNCTION verificar_cadena() RETURNS TABLE(integra boolean, acciones bigint, primera_alterada bigint)
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_empresa uuid := empresa_actual();
  r accion;
  v_esperada bigint := 1;
  v_previa text := repeat('0', 64);
  v_total bigint := 0;
  v_mala bigint;
BEGIN
  IF v_empresa IS NULL THEN
    RAISE EXCEPTION 'Sin empresa activa';
  END IF;
  FOR r IN SELECT * FROM accion a WHERE a.empresa_id = v_empresa ORDER BY a.secuencia LOOP
    v_total := v_total + 1;
    IF v_mala IS NULL AND (
         r.secuencia <> v_esperada
         OR r.huella_previa <> v_previa
         OR r.huella <> encode(sha256(convert_to(r.huella_previa || accion_contenido_canonico(r), 'UTF8')), 'hex')
       ) THEN
      v_mala := r.secuencia;
    END IF;
    v_esperada := r.secuencia + 1;
    v_previa := r.huella;
  END LOOP;
  RETURN QUERY SELECT v_mala IS NULL, v_total, v_mala;
END;
$$;

-- ---------- 5. Correlativos por empresa ----------
-- El formato visible (I-0001, R-0001) lo arma la aplicación con padStart.
CREATE TABLE correlativo (
  empresa_id uuid NOT NULL REFERENCES empresa(id),
  tipo       text NOT NULL CHECK (tipo IN ('instancia', 'registro')),
  ultimo     integer NOT NULL DEFAULT 0,
  PRIMARY KEY (empresa_id, tipo)
);
ALTER TABLE correlativo ENABLE ROW LEVEL SECURITY;
ALTER TABLE correlativo FORCE ROW LEVEL SECURITY;
CREATE POLICY aislamiento ON correlativo USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());

CREATE FUNCTION siguiente_correlativo(p_tipo text) RETURNS integer LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_empresa uuid := empresa_actual();
  v_n integer;
BEGIN
  IF v_empresa IS NULL THEN
    RAISE EXCEPTION 'Sin empresa activa';
  END IF;
  INSERT INTO correlativo (empresa_id, tipo, ultimo) VALUES (v_empresa, p_tipo, 1)
  ON CONFLICT (empresa_id, tipo) DO UPDATE SET ultimo = correlativo.ultimo + 1
  RETURNING ultimo INTO v_n;
  RETURN v_n;
END;
$$;

-- ---------- 6. Claves de idempotencia ----------
-- Guarda solo la referencia al recurso creado, no copias de datos de control. Cada persona ve
-- únicamente sus propias claves dentro de la empresa activa.
CREATE TABLE clave_idempotencia (
  empresa_id       uuid NOT NULL REFERENCES empresa(id),
  usuario_id       uuid NOT NULL REFERENCES usuario(id),
  clave            text NOT NULL CHECK (clave ~ '^[A-Za-z0-9_-]{16,128}$'),
  operacion        text NOT NULL,
  huella_solicitud char(64) NOT NULL,
  estado_http      smallint NOT NULL,
  recurso_tipo     text,
  recurso_id       text,
  creado_en        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (empresa_id, usuario_id, clave)
);
ALTER TABLE clave_idempotencia ENABLE ROW LEVEL SECURITY;
ALTER TABLE clave_idempotencia FORCE ROW LEVEL SECURITY;
CREATE POLICY aislamiento ON clave_idempotencia
  USING (empresa_id = empresa_actual() AND usuario_id = usuario_actual())
  WITH CHECK (empresa_id = empresa_actual() AND usuario_id = usuario_actual());

-- ---------- 7. Parámetros ----------
-- Detalle del valor vigente: el más estricto entre el propio y el global según el sentido del
-- parámetro. Si hay empate gana el global (conserva su origen y su estado de verificación). Sin
-- global, el propio; sin propio, el global; sin ninguno, ninguna fila.
CREATE FUNCTION parametro_vigente_detalle(p_clave text, p_fecha date DEFAULT current_date)
RETURNS TABLE(valor jsonb, origen text, verificado boolean, base_normativa text)
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_sentido text;
  v_propio jsonb;
  v_hay_propio boolean;
  v_global jsonb;
  v_verificado boolean;
  v_base text;
  v_hay_global boolean;
  v_propio_gana boolean;
BEGIN
  SELECT d.sentido INTO v_sentido FROM parametro_def d WHERE d.clave = p_clave;
  SELECT pe.valor INTO v_propio FROM parametro_empresa pe
   WHERE pe.empresa_id = empresa_actual() AND pe.clave = p_clave
     AND jsonb_typeof(pe.valor -> 'v') = 'number'
     AND pe.vigente_desde <= p_fecha AND (pe.vigente_hasta IS NULL OR pe.vigente_hasta > p_fecha)
   ORDER BY pe.vigente_desde DESC LIMIT 1;
  v_hay_propio := FOUND;
  SELECT pp.valor, pp.verificado, pp.base_normativa INTO v_global, v_verificado, v_base
    FROM parametro_pais pp JOIN empresa e ON e.pais = pp.pais
   WHERE e.id = empresa_actual() AND pp.clave = p_clave
     AND pp.vigente_desde <= p_fecha AND (pp.vigente_hasta IS NULL OR pp.vigente_hasta > p_fecha)
   ORDER BY pp.vigente_desde DESC LIMIT 1;
  v_hay_global := FOUND;

  IF NOT v_hay_propio AND NOT v_hay_global THEN
    RETURN;
  END IF;
  IF v_hay_propio AND v_hay_global THEN
    v_propio_gana := CASE v_sentido
      WHEN 'menor_o_igual' THEN (v_propio ->> 'v')::numeric < (v_global ->> 'v')::numeric
      WHEN 'mayor_o_igual' THEN (v_propio ->> 'v')::numeric > (v_global ->> 'v')::numeric
      ELSE false END;
  ELSE
    v_propio_gana := v_hay_propio;
  END IF;

  IF v_propio_gana THEN
    -- «verificado» es la validación profesional de un valor normativo global: no aplica a un valor
    -- propio de la empresa, y por eso va NULL.
    RETURN QUERY SELECT v_propio, 'empresa'::text, NULL::boolean, NULL::text;
  ELSE
    RETURN QUERY SELECT v_global, 'global'::text, v_verificado, v_base;
  END IF;
END;
$$;

-- Mismo nombre y firma que en la 0001; ahora devuelve el más estricto en vez del propio sin más.
CREATE OR REPLACE FUNCTION parametro_vigente(p_clave text, p_fecha date DEFAULT current_date) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT d.valor FROM parametro_vigente_detalle(p_clave, p_fecha) d
$$;

-- Corrección: «personalizable» se comprueba antes de convertir el valor a numérico (un valor de
-- texto en un parámetro global, p. ej. regimen_iva, fallaba con un error de conversión en vez de
-- explicar que el parámetro es global).
CREATE OR REPLACE FUNCTION parametro_empresa_valido() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  d parametro_def%ROWTYPE;
  g numeric;
  v numeric;
BEGIN
  SELECT * INTO d FROM parametro_def WHERE clave = NEW.clave;
  IF d.personalizable IS NOT TRUE THEN
    RAISE EXCEPTION 'El parámetro % es global y no admite valor por empresa', NEW.clave;
  END IF;
  -- Solo un número JSON: el texto «NaN» o «Infinity» se convertiría a numeric y eludiría la comparación.
  IF jsonb_typeof(NEW.valor -> 'v') IS DISTINCT FROM 'number' THEN
    RAISE EXCEPTION 'El valor de % debe ser un número', NEW.clave;
  END IF;
  v := (NEW.valor ->> 'v')::numeric;
  SELECT (p.valor ->> 'v')::numeric INTO g
    FROM parametro_pais p JOIN empresa e ON e.pais = p.pais
   WHERE e.id = NEW.empresa_id AND p.clave = NEW.clave
     AND p.vigente_desde <= NEW.vigente_desde
     AND (p.vigente_hasta IS NULL OR p.vigente_hasta > NEW.vigente_desde)
   ORDER BY p.vigente_desde DESC LIMIT 1;
  IF g IS NOT NULL AND ((d.sentido = 'menor_o_igual' AND v > g) OR (d.sentido = 'mayor_o_igual' AND v < g)) THEN
    RAISE EXCEPTION 'El valor % de % es menos estricto que el global %', v, NEW.clave, g;
  END IF;
  RETURN NEW;
END;
$$;

-- ---------- 8. Copia de plantillas a una empresa ----------
-- Para cada plantilla (última versión) del país de la empresa: crea los roles que falten, el flujo,
-- su versión 1 y sus pasos, y la publica. Salta los flujos cuyo nombre ya existe, así que repetirla
-- devuelve 0. Devuelve cuántos flujos creó. La definición de la plantilla es un arreglo de pasos con
-- la forma «Paso» del contrato (nombre, tipo, rol, norma, evidenciaExigida, regla, modo,
-- autonomiaLimite, criterios, configuracion); «autonomia» y «pago» van en configuracion (si vinieran
-- al nivel del paso, se pasan a configuracion). Es una operación de alta: la corre el administrador
-- de la plataforma por guion (no se concede a PUBLIC).
CREATE FUNCTION empresa_copiar_plantillas(p_empresa uuid) RETURNS integer LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_pais char(2);
  pl plantilla_flujo%ROWTYPE;
  v_flujo uuid;
  v_version uuid;
  v_creados integer := 0;
BEGIN
  SELECT e.pais INTO v_pais FROM empresa e WHERE e.id = p_empresa;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'La empresa % no existe o no es visible', p_empresa;
  END IF;
  FOR pl IN
    SELECT DISTINCT ON (t.nombre) t.* FROM plantilla_flujo t
     WHERE t.pais = v_pais ORDER BY t.nombre, t.version DESC
  LOOP
    IF EXISTS (SELECT 1 FROM flujo f WHERE f.empresa_id = p_empresa AND f.nombre = pl.nombre) THEN
      CONTINUE;
    END IF;
    INSERT INTO rol (empresa_id, nombre)
      SELECT DISTINCT p_empresa, e.p ->> 'rol' FROM jsonb_array_elements(pl.definicion) AS e(p)
       WHERE nullif(e.p ->> 'rol', '') IS NOT NULL
    ON CONFLICT (empresa_id, nombre) DO NOTHING;

    INSERT INTO flujo (empresa_id, plantilla_id, nombre, familia, tratamiento_fiscal, codigo_apqc)
      VALUES (p_empresa, pl.id, pl.nombre, pl.familia, pl.tratamiento_fiscal, pl.codigo_apqc)
      RETURNING id INTO v_flujo;
    INSERT INTO flujo_version (empresa_id, flujo_id, version) VALUES (p_empresa, v_flujo, 1)
      RETURNING id INTO v_version;
    INSERT INTO paso (empresa_id, flujo_version_id, orden, nombre, tipo, rol_id, norma,
                      evidencia_exigida, regla, modo, autonomia_limite, criterios, configuracion)
      SELECT p_empresa, v_version, e.n::integer, e.p ->> 'nombre', (e.p ->> 'tipo')::tipo_paso,
             (SELECT r.id FROM rol r WHERE r.empresa_id = p_empresa AND r.nombre = e.p ->> 'rol'),
             e.p ->> 'norma', e.p ->> 'evidenciaExigida', e.p ->> 'regla',
             (e.p ->> 'modo')::modo_decision, (e.p ->> 'autonomiaLimite')::numeric, e.p ->> 'criterios',
             coalesce(e.p -> 'configuracion', '{}'::jsonb)
               || jsonb_strip_nulls(jsonb_build_object('autonomia', e.p -> 'autonomia', 'pago', e.p -> 'pago'))
        FROM jsonb_array_elements(pl.definicion) WITH ORDINALITY AS e(p, n);
    UPDATE flujo_version SET publicada_en = now() WHERE id = v_version;
    v_creados := v_creados + 1;
  END LOOP;
  RETURN v_creados;
END;
$$;
REVOKE ALL ON FUNCTION empresa_copiar_plantillas(uuid) FROM PUBLIC;
-- Migración 0005 · Gobernanza y borde de la API (fase 3, bloque 17).
--
-- 1. Matriz de autoridad sin superposición de tramos (por empresa, familia y vigencia).
-- 2. Cambios de gobernanza en la cadena de la bitácora (acciones sin instancia).
-- 3. Índice de la bandeja de instancias.
-- 4. Cupos de tasa por persona, empresa y decisiones, en la base.
--
-- Solo hacia adelante. Antes de aplicarla en una base con datos se comprueba que no haya tramos
-- superpuestos vigentes en «regla_autoridad» y que ninguna regla tenga vigente_hasta < vigente_desde.

-- ---------- 1. Matriz sin superposición ----------
ALTER TABLE regla_autoridad ADD CONSTRAINT regla_autoridad_vigencia_ck
  CHECK (vigente_hasta IS NULL OR vigente_hasta >= vigente_desde);

-- Sin «btree_gist» ni EXCLUDE: la exclusión sobre un enum exige expresiones inmutables que no se
-- pueden garantizar. El candado consultivo por empresa y familia, con READ COMMITTED, serializa las
-- altas concurrentes del mismo grupo (como el candado de la bitácora en 0004).
CREATE FUNCTION regla_autoridad_sin_superposicion() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  r regla_autoridad%ROWTYPE;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'La matriz de autoridad exige READ COMMITTED';
  END IF;
  -- Con límites invertidos, numrange y daterange fallan (22000) antes de que actúen los CHECK de la
  -- tabla; se deja pasar la fila para que el CHECK correspondiente dé su error de siempre.
  IF (NEW.hasta IS NOT NULL AND NEW.hasta < NEW.desde)
     OR (NEW.vigente_hasta IS NOT NULL AND NEW.vigente_hasta < NEW.vigente_desde) THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(7306,hashtext(NEW.empresa_id::text || ':' || NEW.familia::text));
  SELECT * INTO r FROM regla_autoridad o
   WHERE o.empresa_id = NEW.empresa_id AND o.familia = NEW.familia AND o.id <> NEW.id
     AND numrange(o.desde, o.hasta, '[)') && numrange(NEW.desde, NEW.hasta, '[)')
     AND daterange(o.vigente_desde, o.vigente_hasta, '[)') && daterange(NEW.vigente_desde, NEW.vigente_hasta, '[)')
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'El tramo de Bs % a % se superpone con el tramo de Bs % a % de la misma familia',
      NEW.desde, coalesce(NEW.hasta::text, 'sin límite'), r.desde, coalesce(r.hasta::text, 'sin límite');
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER regla_autoridad_superposicion BEFORE INSERT OR UPDATE ON regla_autoridad
  FOR EACH ROW EXECUTE FUNCTION regla_autoridad_sin_superposicion();

-- ---------- 2. Cambios de gobernanza en la cadena ----------
-- Una acción sin instancia registra un cambio de gobernanza (matriz, roles, parámetros) hecho por
-- una persona o el sistema, y nombra el objeto en datos.objeto. No se toca accion_contenido_canonico:
-- un instancia_id nulo entra como null en el arreglo y las huellas existentes no cambian.
ALTER TABLE accion ALTER COLUMN instancia_id DROP NOT NULL;
ALTER TABLE accion ADD CONSTRAINT accion_instancia_o_cambio_ck
  CHECK (instancia_id IS NOT NULL OR (actor_tipo IN ('persona', 'sistema') AND paso_id IS NULL AND datos ? 'objeto'));
CREATE INDEX accion_cambios_idx ON accion (empresa_id, secuencia) WHERE instancia_id IS NULL;

-- ---------- 3. Bandeja ----------
CREATE INDEX instancia_bandeja_idx ON instancia (empresa_id, creado_en, id);

-- ---------- 4. Cupos de tasa ----------
-- «cupo_tasa» es un contador técnico, sin datos de negocio de la empresa; la clave es el
-- identificador de la persona, de la empresa o (para decisiones) de la persona. No llega ninguna ruta
-- a la tabla salvo por consumir_cupos(): solo gc_definidor tiene política.
CREATE TABLE cupo_tasa (
  ambito         text NOT NULL CHECK (ambito IN ('usuario', 'empresa', 'decision')),
  clave          uuid NOT NULL,
  ventana_inicio timestamptz NOT NULL,
  cuenta         integer NOT NULL,
  PRIMARY KEY (ambito, clave)
);
ALTER TABLE cupo_tasa ENABLE ROW LEVEL SECURITY;
ALTER TABLE cupo_tasa FORCE ROW LEVEL SECURITY;
CREATE POLICY definidor ON cupo_tasa TO gc_definidor USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE ON cupo_tasa TO gc_definidor;

-- Para saber si la persona pertenece a la empresa de la cabecera, solo las tres columnas necesarias
-- (no «desde»). La política debe seguir siendo USING (true), como resolucion_sub en 0003.
GRANT SELECT (empresa_id, usuario_id, activa) ON membresia TO gc_definidor;
CREATE POLICY consulta_cupo ON membresia FOR SELECT TO gc_definidor USING (true);

-- Ventana fija de 60 s por ámbito. Devuelve 0 si se admite, o los segundos (1 a 60) que faltan para
-- cerrar la ventana excedida más larga. El ámbito «empresa» solo se cuenta con una membresía activa:
-- nadie agota la cuota de una empresa ajena enviando su X-Empresa-Id. El ámbito «decision» solo se
-- cuenta si p_decision.
CREATE FUNCTION consumir_cupos(p_usuario uuid, p_empresa uuid, p_decision boolean,
                               p_lim_usuario integer, p_lim_empresa integer, p_lim_decision integer)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_espera integer := 0;
  v_ambito text;
  v_clave uuid;
  v_limite integer;
  v_cuenta integer;
  v_inicio timestamptz;
  v_faltan integer;
BEGIN
  FOR v_ambito, v_clave, v_limite IN
    SELECT x.ambito, x.clave, x.limite FROM (VALUES
      ('usuario',  p_usuario, p_lim_usuario, true),
      ('empresa',  p_empresa, p_lim_empresa,
         EXISTS (SELECT 1 FROM public.membresia m
                  WHERE m.empresa_id = p_empresa AND m.usuario_id = p_usuario AND m.activa)),
      ('decision', p_usuario, p_lim_decision, coalesce(p_decision, false))
    ) AS x(ambito, clave, limite, contar)
    WHERE x.contar AND x.clave IS NOT NULL AND x.limite IS NOT NULL
  LOOP
    INSERT INTO public.cupo_tasa AS c (ambito, clave, ventana_inicio, cuenta)
      VALUES (v_ambito, v_clave, clock_timestamp(), 1)
    ON CONFLICT (ambito, clave) DO UPDATE SET
      ventana_inicio = CASE WHEN c.ventana_inicio <= clock_timestamp() - interval '60 seconds'
                            THEN clock_timestamp() ELSE c.ventana_inicio END,
      cuenta = CASE WHEN c.ventana_inicio <= clock_timestamp() - interval '60 seconds'
                    THEN 1 ELSE c.cuenta + 1 END
    RETURNING c.cuenta, c.ventana_inicio INTO v_cuenta, v_inicio;
    IF v_cuenta > v_limite THEN
      v_faltan := least(60, greatest(1, ceil(extract(epoch FROM (v_inicio + interval '60 seconds' - clock_timestamp())))::integer));
      v_espera := greatest(v_espera, v_faltan);
    END IF;
  END LOOP;
  RETURN v_espera;
END;
$$;
ALTER FUNCTION consumir_cupos(uuid, uuid, boolean, integer, integer, integer) OWNER TO gc_definidor;
REVOKE ALL ON FUNCTION consumir_cupos(uuid, uuid, boolean, integer, integer, integer) FROM PUBLIC;

-- Solo el rol «app» (el de la API) la ejecuta, como usuario_por_sub en 0002.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app') THEN
    GRANT EXECUTE ON FUNCTION consumir_cupos(uuid, uuid, boolean, integer, integer, integer) TO app;
  END IF;
END
$$;
-- Migración 0006 · Tabla unificada: asiento propuesto y lotes de exportación (fase 4, bloque 27).
--
-- 0. Guarda.
-- 1. Correlativo de lotes.
-- 2. Registro unificado inmutable, salvo las transiciones de estado.
-- 3. Asiento propuesto de solo inserción y cuadrado.
-- 4. Lotes de exportación.
-- 5. Composición de cada lote.
-- 6. Correspondencia de cuentas por empresa.
-- 7. Seguridad a nivel de fila de las tablas nuevas.
--
-- Solo hacia adelante. El control real son los disparadores: el rol de la API conserva los
-- privilegios por defecto sobre las tablas (infra/vm/arranque.sh).

-- ---------- 0. Guarda ----------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.registro_linea) THEN
    RAISE EXCEPTION 'registro_linea ya tiene filas: la migración 0006 no admite asientos anteriores';
  END IF;
END
$$;

-- ---------- 1. Correlativo ----------
ALTER TABLE correlativo DROP CONSTRAINT correlativo_tipo_check;
ALTER TABLE correlativo ADD CONSTRAINT correlativo_tipo_check CHECK (tipo IN ('instancia', 'registro', 'lote'));

-- ---------- 2. Registro unificado ----------
-- Sin valor por defecto: los registros anteriores a esta migración quedan nulos.
ALTER TABLE registro_unificado ADD COLUMN creado_en timestamptz;
CREATE INDEX registro_tabla_idx ON registro_unificado (empresa_id, fecha, codigo);
CREATE INDEX registro_listo_idx ON registro_unificado (empresa_id, fecha) WHERE estado = 'listo';

CREATE FUNCTION registro_unificado_control() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.creado_en := now();
    NEW.estado := 'listo';
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Los registros de la tabla unificada no se borran';
  END IF;
  -- Se compara la fila entera salvo «estado», así que una columna futura también queda protegida.
  IF (to_jsonb(NEW) - 'estado') IS DISTINCT FROM (to_jsonb(OLD) - 'estado') THEN
    RAISE EXCEPTION 'El registro % solo admite cambiar su estado', OLD.codigo;
  END IF;
  IF NEW.estado IS NOT DISTINCT FROM OLD.estado THEN
    RETURN NEW;
  END IF;
  IF OLD.estado = 'listo' AND NEW.estado = 'exportado' THEN
    IF NOT EXISTS (SELECT 1 FROM lote_registro lr JOIN lote_exportacion l ON l.id = lr.lote_id
                    WHERE lr.registro_id = OLD.id AND l.estado = 'generado') THEN
      RAISE EXCEPTION 'El registro % pasa a exportado solo dentro de un lote generado', OLD.codigo;
    END IF;
  ELSIF OLD.estado = 'exportado' AND NEW.estado = 'contabilizado' THEN
    IF NOT EXISTS (SELECT 1 FROM lote_registro lr JOIN lote_exportacion l ON l.id = lr.lote_id
                    WHERE lr.registro_id = OLD.id AND l.estado = 'importado') THEN
      RAISE EXCEPTION 'El registro % pasa a contabilizado solo cuando su lote está importado', OLD.codigo;
    END IF;
  ELSIF OLD.estado = 'exportado' AND NEW.estado = 'listo' THEN
    IF EXISTS (SELECT 1 FROM lote_registro lr JOIN lote_exportacion l ON l.id = lr.lote_id
                WHERE lr.registro_id = OLD.id AND l.estado IN ('generado', 'importado')) THEN
      RAISE EXCEPTION 'El registro % vuelve a listo solo si su lote fue anulado', OLD.codigo;
    END IF;
  ELSE
    RAISE EXCEPTION 'El registro % no puede pasar de % a %', OLD.codigo, OLD.estado, NEW.estado;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER registro_unificado_nace BEFORE INSERT ON registro_unificado
  FOR EACH ROW EXECUTE FUNCTION registro_unificado_control();
CREATE TRIGGER registro_unificado_inmutable BEFORE UPDATE OR DELETE ON registro_unificado
  FOR EACH ROW EXECUTE FUNCTION registro_unificado_control();

-- ---------- 3. Asiento propuesto ----------
ALTER TABLE registro_linea ADD CONSTRAINT registro_linea_importes_ck CHECK (debe >= 0 AND haber >= 0);
ALTER TABLE registro_linea ADD CONSTRAINT registro_linea_numero_ck CHECK (linea >= 1);

CREATE FUNCTION registro_linea_control() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_codigo text;
  v_creado timestamptz;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'El asiento propuesto es de solo inserción';
  END IF;
  -- Las líneas solo se agregan en la transacción que crea el registro.
  SELECT r.codigo, r.creado_en INTO v_codigo, v_creado FROM registro_unificado r
   WHERE r.id = NEW.registro_id AND r.empresa_id = NEW.empresa_id;
  -- Un registro inexistente para esa empresa lo rechaza la clave foránea compuesta.
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;
  IF v_creado IS DISTINCT FROM now() THEN
    RAISE EXCEPTION 'Las líneas del asiento del registro % solo se agregan al crearlo',
      v_codigo;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER registro_linea_nace BEFORE INSERT ON registro_linea
  FOR EACH ROW EXECUTE FUNCTION registro_linea_control();
CREATE TRIGGER registro_linea_inmutable BEFORE UPDATE OR DELETE ON registro_linea
  FOR EACH ROW EXECUTE FUNCTION registro_linea_control();

CREATE FUNCTION registro_linea_cuadrada() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_codigo text;
  v_debe numeric;
  v_haber numeric;
BEGIN
  SELECT sum(l.debe), sum(l.haber) INTO v_debe, v_haber FROM registro_linea l WHERE l.registro_id = NEW.registro_id;
  IF v_debe IS DISTINCT FROM v_haber THEN
    SELECT r.codigo INTO v_codigo FROM registro_unificado r WHERE r.id = NEW.registro_id;
    RAISE EXCEPTION 'El asiento del registro % no cuadra: debe %, haber %',
      coalesce(v_codigo, NEW.registro_id::text),
      to_char(v_debe, 'FM999999999999990.00'), to_char(v_haber, 'FM999999999999990.00');
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER registro_linea_cuadrada AFTER INSERT ON registro_linea
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION registro_linea_cuadrada();

-- ---------- 4. Lotes de exportación ----------
CREATE TABLE lote_exportacion (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id         uuid NOT NULL REFERENCES empresa(id),
  codigo             text NOT NULL,
  formato            text NOT NULL CONSTRAINT lote_exportacion_formato_ck CHECK (formato ~ '^[a-z0-9_]{1,40}$'),
  opciones           jsonb NOT NULL DEFAULT '{}',
  desde              date NOT NULL,
  hasta              date NOT NULL,
  registros          integer NOT NULL CHECK (registros > 0),
  lineas             integer NOT NULL CHECK (lineas >= 2),
  total_debe         numeric(18,2) NOT NULL,
  total_haber        numeric(18,2) NOT NULL,
  contenido          bytea NOT NULL,
  sha256             char(64) NOT NULL,
  nombre_archivo     text NOT NULL CONSTRAINT lote_exportacion_nombre_ck CHECK (nombre_archivo ~ '^[A-Za-z0-9._-]{1,120}$'),
  estado             text NOT NULL DEFAULT 'generado'
                     CONSTRAINT lote_exportacion_estado_ck CHECK (estado IN ('generado', 'importado', 'anulado')),
  creado_por         uuid NOT NULL,
  creado_en          timestamptz NOT NULL DEFAULT now(),
  cerrado_por        uuid,
  cerrado_en         timestamptz,
  referencia_destino text,
  fundamento_cierre  text,
  UNIQUE (empresa_id, codigo),
  UNIQUE (id, empresa_id),
  CONSTRAINT lote_exportacion_rango_ck CHECK (hasta >= desde),
  CONSTRAINT lote_exportacion_totales_ck CHECK (total_debe = total_haber AND total_debe > 0),
  CONSTRAINT lote_exportacion_sha256_ck CHECK (sha256 = encode(sha256(contenido), 'hex')),
  CONSTRAINT lote_exportacion_cierre_ck
    CHECK ((estado = 'generado') = (cerrado_en IS NULL) AND (cerrado_en IS NULL) = (cerrado_por IS NULL)),
  -- «IS NOT NULL» explícito: un CHECK que evalúa a nulo se da por cumplido.
  CONSTRAINT lote_exportacion_importado_ck
    CHECK (estado <> 'importado' OR (referencia_destino IS NOT NULL AND referencia_destino ~ '^\S.{0,199}$')),
  CONSTRAINT lote_exportacion_fundamento_ck
    CHECK (estado = 'generado' OR (fundamento_cierre IS NOT NULL AND char_length(fundamento_cierre) BETWEEN 10 AND 4000)),
  CONSTRAINT lote_exportacion_creado_por_fk
    FOREIGN KEY (empresa_id, creado_por) REFERENCES membresia (empresa_id, usuario_id),
  CONSTRAINT lote_exportacion_cerrado_por_fk
    FOREIGN KEY (empresa_id, cerrado_por) REFERENCES membresia (empresa_id, usuario_id)
);
CREATE INDEX lote_exportacion_hora_idx ON lote_exportacion (empresa_id, creado_en);

CREATE FUNCTION lote_exportacion_control() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_cierre CONSTANT text[] := ARRAY['estado', 'cerrado_por', 'cerrado_en', 'referencia_destino', 'fundamento_cierre'];
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.creado_en := now();
    NEW.estado := 'generado';
    NEW.cerrado_por := NULL;
    NEW.cerrado_en := NULL;
    NEW.referencia_destino := NULL;
    NEW.fundamento_cierre := NULL;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Los lotes de exportación no se borran';
  END IF;
  IF (to_jsonb(NEW) - v_cierre) IS DISTINCT FROM (to_jsonb(OLD) - v_cierre) THEN
    RAISE EXCEPTION 'El lote % solo admite cerrar su estado', OLD.codigo;
  END IF;
  IF NOT (OLD.estado = 'generado' AND NEW.estado IN ('importado', 'anulado')) THEN
    RAISE EXCEPTION 'El lote % no puede pasar de % a %', OLD.codigo, OLD.estado, NEW.estado;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER lote_exportacion_control BEFORE INSERT OR UPDATE OR DELETE ON lote_exportacion
  FOR EACH ROW EXECUTE FUNCTION lote_exportacion_control();

-- Al confirmar, lo que declara el lote coincide con los registros y las líneas que contiene.
CREATE FUNCTION lote_consistente() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_registros bigint;
  v_exportados bigint;
  v_lineas bigint;
  v_debe numeric;
BEGIN
  SELECT count(*), count(*) FILTER (WHERE r.estado = 'exportado') INTO v_registros, v_exportados
    FROM lote_registro lr JOIN registro_unificado r ON r.id = lr.registro_id
   WHERE lr.lote_id = NEW.id;
  SELECT count(*), sum(l.debe) INTO v_lineas, v_debe
    FROM lote_registro lr JOIN registro_linea l ON l.registro_id = lr.registro_id
   WHERE lr.lote_id = NEW.id;
  IF v_registros <> NEW.registros OR v_exportados <> v_registros
     OR v_debe IS DISTINCT FROM NEW.total_debe OR v_lineas <> NEW.lineas THEN
    RAISE EXCEPTION 'El lote % no coincide con sus registros', NEW.codigo;
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER lote_consistente AFTER INSERT ON lote_exportacion
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION lote_consistente();

-- ---------- 5. Composición de cada lote ----------
CREATE TABLE lote_registro (
  lote_id     uuid NOT NULL,
  registro_id uuid NOT NULL,
  empresa_id  uuid NOT NULL REFERENCES empresa(id),
  PRIMARY KEY (lote_id, registro_id),
  CONSTRAINT lote_registro_lote_fk FOREIGN KEY (lote_id, empresa_id) REFERENCES lote_exportacion (id, empresa_id),
  CONSTRAINT lote_registro_registro_fk
    FOREIGN KEY (registro_id, empresa_id) REFERENCES registro_unificado (id, empresa_id)
);
CREATE INDEX lote_registro_registro_idx ON lote_registro (registro_id);

CREATE FUNCTION lote_registro_control() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_estado_lote text;
  v_creado_lote timestamptz;
  v_codigo text;
  v_estado text;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'La composición de un lote no cambia';
  END IF;
  SELECT l.estado, l.creado_en INTO v_estado_lote, v_creado_lote FROM lote_exportacion l WHERE l.id = NEW.lote_id;
  IF v_estado_lote IS DISTINCT FROM 'generado' OR v_creado_lote IS DISTINCT FROM now() THEN
    RAISE EXCEPTION 'Solo se agregan registros a un lote al crearlo';
  END IF;
  -- FOR UPDATE: dos lotes simultáneos no pueden tomar el mismo registro; el segundo espera y lo ve
  -- ya exportado.
  SELECT r.codigo, r.estado INTO v_codigo, v_estado FROM registro_unificado r WHERE r.id = NEW.registro_id FOR UPDATE;
  IF v_estado IS DISTINCT FROM 'listo' THEN
    RAISE EXCEPTION 'El registro % no está listo para exportar', coalesce(v_codigo, NEW.registro_id::text);
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER lote_registro_nace BEFORE INSERT ON lote_registro
  FOR EACH ROW EXECUTE FUNCTION lote_registro_control();
CREATE TRIGGER lote_registro_inmutable BEFORE UPDATE OR DELETE ON lote_registro
  FOR EACH ROW EXECUTE FUNCTION lote_registro_control();

-- ---------- 6. Correspondencia de cuentas ----------
-- Mutable: es configuración y su historia va a la cadena desde la API.
CREATE TABLE cuenta_correspondencia (
  empresa_id      uuid NOT NULL REFERENCES empresa(id),
  cuenta_sugerida text NOT NULL
                  CONSTRAINT cuenta_correspondencia_sugerida_ck CHECK (char_length(cuenta_sugerida) BETWEEN 1 AND 120),
  cuenta_destino  text NOT NULL
                  CONSTRAINT cuenta_correspondencia_destino_ck CHECK (cuenta_destino ~ '^[A-Za-z0-9][A-Za-z0-9.-]{0,39}$'),
  nombre_destino  text CONSTRAINT cuenta_correspondencia_nombre_ck
                  CHECK (nombre_destino IS NULL OR char_length(nombre_destino) BETWEEN 1 AND 200),
  actualizado_por uuid NOT NULL,
  actualizado_en  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (empresa_id, cuenta_sugerida),
  CONSTRAINT cuenta_correspondencia_por_fk
    FOREIGN KEY (empresa_id, actualizado_por) REFERENCES membresia (empresa_id, usuario_id)
);

-- ---------- 7. Seguridad a nivel de fila ----------
ALTER TABLE lote_exportacion       ENABLE ROW LEVEL SECURITY;
ALTER TABLE lote_registro          ENABLE ROW LEVEL SECURITY;
ALTER TABLE cuenta_correspondencia ENABLE ROW LEVEL SECURITY;
ALTER TABLE lote_exportacion       FORCE ROW LEVEL SECURITY;
ALTER TABLE lote_registro          FORCE ROW LEVEL SECURITY;
ALTER TABLE cuenta_correspondencia FORCE ROW LEVEL SECURITY;
CREATE POLICY aislamiento ON lote_exportacion       USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
CREATE POLICY aislamiento ON lote_registro          USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
CREATE POLICY aislamiento ON cuenta_correspondencia USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
