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
