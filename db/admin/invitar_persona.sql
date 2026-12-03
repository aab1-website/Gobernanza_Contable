-- Gobernanza Contable — alta de una persona en una empresa, por guion (bloque 14). Lo corre el
-- administrador de la plataforma como `postgres` (invitar-persona.sh lo envía por IAP).
--
-- Variables de psql:
--   sub         (obligatoria) identificador de la persona en Identity Platform (localId);
--   nombre_b64  (obligatoria) nombre en UTF-8, en base64;
--   nit         (obligatoria) NIT de la empresa, que ya debe existir (alta_empresa.sql);
--   roles_b64   (obligatoria) arreglo JSON de nombres de rol, en base64 (puede ser []);
--   reactivar   (opcional) `si` para volver a activar a una persona o una membresía dadas de baja.
--
-- Uso:  psql -X -q -v ON_ERROR_STOP=1 -d gobernanza -v sub=… -v nombre_b64=… -v nit=… -v roles_b64=… [-v reactivar=si] -f db/admin/invitar_persona.sql
--
-- Idempotente: repetirlo no duplica la persona, la membresía ni los roles. Es aditivo: no retira
-- roles que la persona ya tenga. Cada rol debe existir en la empresa (lo crean las plantillas y la
-- matriz), salvo el rol reservado «Administrador de la empresa», que se crea si falta. Un rol
-- inexistente detiene todo sin cambiar nada (así un error de tipeo no crea un rol nuevo).
-- Una persona dada de baja (usuario.activo = false) o con la membresía de esa empresa dada de baja
-- NO se reactiva en silencio: el guion se detiene, salvo con reactivar=si.
\if :{?reactivar}
\else
\set reactivar no
\endif
BEGIN;

SELECT set_config('gc.nit', :'nit', true),
       set_config('gc.sub', :'sub', true),
       set_config('gc.reactivar', :'reactivar', true) \gset

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM empresa WHERE nit = current_setting('gc.nit')) THEN
    RAISE EXCEPTION 'La empresa con NIT % no existe: corra primero el alta de la empresa', current_setting('gc.nit');
  END IF;
  IF current_setting('gc.reactivar') <> 'si' THEN
    IF EXISTS (SELECT 1 FROM usuario WHERE sub_idp = current_setting('gc.sub') AND NOT activo) THEN
      RAISE EXCEPTION 'La persona está dada de baja; para reactivarla use --reactivar';
    END IF;
    IF EXISTS (SELECT 1 FROM membresia m
                 JOIN usuario u ON u.id = m.usuario_id AND u.sub_idp = current_setting('gc.sub')
                 JOIN empresa e ON e.id = m.empresa_id AND e.nit = current_setting('gc.nit')
                WHERE NOT m.activa) THEN
      RAISE EXCEPTION 'La membresía de la persona en la empresa % está dada de baja; para reactivarla use --reactivar', current_setting('gc.nit');
    END IF;
  END IF;
END $$;

CREATE TEMP TABLE _roles ON COMMIT DROP AS
SELECT DISTINCT r AS nombre
  FROM jsonb_array_elements_text(convert_from(decode(:'roles_b64', 'base64'), 'UTF8')::jsonb) AS r;

INSERT INTO rol (empresa_id, nombre)
SELECT e.id, t.nombre FROM _roles t, empresa e
 WHERE e.nit = :'nit' AND t.nombre = 'Administrador de la empresa'
ON CONFLICT (empresa_id, nombre) DO NOTHING;

DO $$
DECLARE faltan text;
BEGIN
  SELECT string_agg(t.nombre, ', ') INTO faltan
    FROM _roles t
   WHERE NOT EXISTS (SELECT 1 FROM rol r JOIN empresa e ON e.id = r.empresa_id
                      WHERE e.nit = current_setting('gc.nit') AND r.nombre = t.nombre);
  IF faltan IS NOT NULL THEN
    RAISE EXCEPTION 'Roles inexistentes en la empresa %: %', current_setting('gc.nit'), faltan;
  END IF;
END $$;

-- `activo` solo cambia con reactivar=si; una persona nueva nace activa.
INSERT INTO usuario (sub_idp, nombre, activo)
VALUES (:'sub', convert_from(decode(:'nombre_b64', 'base64'), 'UTF8'), true)
ON CONFLICT (sub_idp) DO UPDATE
  SET nombre = EXCLUDED.nombre,
      activo = usuario.activo OR current_setting('gc.reactivar') = 'si';

INSERT INTO membresia (empresa_id, usuario_id, activa)
SELECT e.id, u.id, true FROM empresa e, usuario u
 WHERE e.nit = :'nit' AND u.sub_idp = :'sub'
ON CONFLICT (empresa_id, usuario_id) DO UPDATE
  SET activa = membresia.activa OR current_setting('gc.reactivar') = 'si';

-- Un rol vigente es el que no tiene `hasta` o lo tiene en el futuro. Si ese mismo día se revocó y
-- se vuelve a dar, se reabre la fila (la clave primaria incluye `desde`).
-- Las fechas son las de La Paz, no `current_date` de la base (UTC).
INSERT INTO usuario_rol (empresa_id, usuario_id, rol_id, desde)
SELECT e.id, u.id, r.id, (now() AT TIME ZONE 'America/La_Paz')::date
  FROM _roles t
  JOIN empresa e ON e.nit = :'nit'
  JOIN usuario u ON u.sub_idp = :'sub'
  JOIN rol r ON r.empresa_id = e.id AND r.nombre = t.nombre
 WHERE NOT EXISTS (SELECT 1 FROM usuario_rol x
                    WHERE x.usuario_id = u.id AND x.rol_id = r.id
                      AND (x.hasta IS NULL OR x.hasta > (now() AT TIME ZONE 'America/La_Paz')::date))
ON CONFLICT (usuario_id, rol_id, desde) DO UPDATE SET hasta = NULL;
COMMIT;

SELECT m.activa AS membresia_activa,
       (SELECT count(*) FROM usuario_rol x
         WHERE x.usuario_id = u.id AND x.empresa_id = e.id
           AND (x.hasta IS NULL OR x.hasta > (now() AT TIME ZONE 'America/La_Paz')::date)) AS roles_vigentes
  FROM empresa e
  JOIN usuario u ON u.sub_idp = :'sub'
  JOIN membresia m ON m.empresa_id = e.id AND m.usuario_id = u.id
 WHERE e.nit = :'nit';
