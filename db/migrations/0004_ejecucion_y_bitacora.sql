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
