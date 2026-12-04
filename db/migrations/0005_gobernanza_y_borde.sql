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
