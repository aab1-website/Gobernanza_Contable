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
