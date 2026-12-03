-- Gobernanza Contable — alta de una empresa por guion (bloque 14). Lo corre el administrador de la
-- plataforma como `postgres` (los guiones de infra/gcp/ lo envían por IAP); nunca la API.
--
-- Variables de psql (todas obligatorias):
--   razon_b64   razón social en UTF-8, codificada en base64 (evita comillas y espacios en la línea
--               de comandos remota);
--   nit         NIT de la empresa;
--   matriz_b64  la matriz de autoridad (arreglo JSON de {familia, desde, hasta, rol}, ya validada
--               con jq por alta-empresa.sh), en base64.
--
-- Uso:  psql -X -q -v ON_ERROR_STOP=1 -d gobernanza -v razon_b64=… -v nit=… -v matriz_b64=… -f db/admin/alta_empresa.sql
--
-- Idempotente: repetirlo no duplica la empresa, los flujos, los roles ni las reglas. No retira
-- reglas de la matriz que ya existan y no estén en el JSON; si la matriz resultante tuviera tramos
-- superpuestos, se detiene y no cambia nada. Corre con superusuario: la seguridad a nivel de fila
-- no la limita, y por eso no pasa por la API.
BEGIN;

SELECT set_config('gc.nit', :'nit', true),
       set_config('gc.razon', convert_from(decode(:'razon_b64', 'base64'), 'UTF8'), true) \gset

-- Un NIT que ya existe con otra razón social es casi seguro un error de tipeo: no se continúa.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM empresa WHERE nit = current_setting('gc.nit')
                AND razon_social <> current_setting('gc.razon')) THEN
    RAISE EXCEPTION 'El NIT % ya existe con otra razón social; no se cambia ni se continúa', current_setting('gc.nit');
  END IF;
END $$;

INSERT INTO empresa (razon_social, nit)
VALUES (convert_from(decode(:'razon_b64', 'base64'), 'UTF8'), :'nit')
ON CONFLICT (nit) DO NOTHING;

-- Copia las plantillas del país y publica la versión 1 de cada flujo (omite los que ya existen).
SELECT empresa_copiar_plantillas(e.id) AS flujos_creados FROM empresa e WHERE e.nit = :'nit';

CREATE TEMP TABLE _matriz ON COMMIT DROP AS
SELECT (m ->> 'familia')::familia_flujo AS familia,
       (m ->> 'desde')::numeric(18,2)   AS desde,
       (m ->> 'hasta')::numeric(18,2)   AS hasta,
       m ->> 'rol'                      AS rol
  FROM jsonb_array_elements(convert_from(decode(:'matriz_b64', 'base64'), 'UTF8')::jsonb) AS m;

INSERT INTO rol (empresa_id, nombre)
SELECT DISTINCT e.id, t.rol
  FROM _matriz t, empresa e
 WHERE e.nit = :'nit'
ON CONFLICT (empresa_id, nombre) DO NOTHING;

-- La vigencia empieza hoy en La Paz (la API compara con esa fecha; `current_date` de la base es UTC).
INSERT INTO regla_autoridad (empresa_id, familia, desde, hasta, rol_id, vigente_desde)
SELECT e.id, t.familia, t.desde, t.hasta, r.id, (now() AT TIME ZONE 'America/La_Paz')::date
  FROM _matriz t
  JOIN empresa e ON e.nit = :'nit'
  JOIN rol r ON r.empresa_id = e.id AND r.nombre = t.rol
 WHERE NOT EXISTS (
   SELECT 1 FROM regla_autoridad x
    WHERE x.empresa_id = e.id AND x.familia = t.familia AND x.desde = t.desde
      AND x.hasta IS NOT DISTINCT FROM t.hasta AND x.rol_id = r.id AND x.vigente_hasta IS NULL);

-- La matriz vigente no debe tener tramos superpuestos en una misma familia.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM regla_autoridad a
      JOIN regla_autoridad b ON a.empresa_id = b.empresa_id AND a.familia = b.familia AND a.id < b.id
      JOIN empresa e ON e.id = a.empresa_id AND e.nit = current_setting('gc.nit')
     WHERE a.vigente_hasta IS NULL AND b.vigente_hasta IS NULL
       AND a.desde < coalesce(b.hasta, 'infinity'::numeric) AND b.desde < coalesce(a.hasta, 'infinity'::numeric)
  ) THEN
    RAISE EXCEPTION 'La matriz de autoridad de la empresa % tendría tramos superpuestos', current_setting('gc.nit');
  END IF;
END $$;
COMMIT;

-- Resumen de lo que quedó (para el operador).
SELECT e.nit,
       (SELECT count(*) FROM flujo f WHERE f.empresa_id = e.id) AS flujos,
       (SELECT count(*) FROM flujo_version v WHERE v.empresa_id = e.id AND v.publicada_en IS NOT NULL) AS versiones_publicadas,
       (SELECT count(*) FROM regla_autoridad ra WHERE ra.empresa_id = e.id AND ra.vigente_hasta IS NULL) AS reglas_vigentes,
       (SELECT count(*) FROM rol r WHERE r.empresa_id = e.id) AS roles
  FROM empresa e WHERE e.nit = :'nit';
