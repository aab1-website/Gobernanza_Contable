-- Gobernanza Contable — alta de una persona en una empresa, por guion (bloque 14). Lo corre el
-- administrador de la plataforma como `postgres` (invitar-persona.sh lo envía por IAP).
--
-- Variables de psql (todas obligatorias):
--   sub         identificador de la persona en Identity Platform (localId);
--   nombre_b64  nombre en UTF-8, en base64;
--   nit         NIT de la empresa, que ya debe existir (alta_empresa.sql);
--   roles_b64   arreglo JSON de nombres de rol, en base64 (puede ser []).
--
-- Uso:  psql -X -q -v ON_ERROR_STOP=1 -d gobernanza -v sub=… -v nombre_b64=… -v nit=… -v roles_b64=… -f db/admin/invitar_persona.sql
--
-- Idempotente: repetirlo no duplica la persona, la membresía ni los roles. Es aditivo: no retira
-- roles que la persona ya tenga. Cada rol debe existir en la empresa (lo crean las plantillas y la
-- matriz), salvo el rol reservado «Administrador de la empresa», que se crea si falta. Un rol
-- inexistente detiene todo sin cambiar nada (así un error de tipeo no crea un rol nuevo).
BEGIN;

SELECT set_config('gc.nit', :'nit', true) \gset

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM empresa WHERE nit = current_setting('gc.nit')) THEN
    RAISE EXCEPTION 'La empresa con NIT % no existe: corra primero el alta de la empresa', current_setting('gc.nit');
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

INSERT INTO usuario (sub_idp, nombre, activo)
VALUES (:'sub', convert_from(decode(:'nombre_b64', 'base64'), 'UTF8'), true)
ON CONFLICT (sub_idp) DO UPDATE SET nombre = EXCLUDED.nombre, activo = true;

INSERT INTO membresia (empresa_id, usuario_id, activa)
SELECT e.id, u.id, true FROM empresa e, usuario u
 WHERE e.nit = :'nit' AND u.sub_idp = :'sub'
ON CONFLICT (empresa_id, usuario_id) DO UPDATE SET activa = true;

INSERT INTO usuario_rol (empresa_id, usuario_id, rol_id)
SELECT e.id, u.id, r.id
  FROM _roles t
  JOIN empresa e ON e.nit = :'nit'
  JOIN usuario u ON u.sub_idp = :'sub'
  JOIN rol r ON r.empresa_id = e.id AND r.nombre = t.nombre
 WHERE NOT EXISTS (SELECT 1 FROM usuario_rol x
                    WHERE x.usuario_id = u.id AND x.rol_id = r.id AND x.hasta IS NULL);
COMMIT;

SELECT m.activa AS membresia_activa,
       (SELECT count(*) FROM usuario_rol x
         WHERE x.usuario_id = u.id AND x.empresa_id = e.id AND x.hasta IS NULL) AS roles_vigentes
  FROM empresa e
  JOIN usuario u ON u.sub_idp = :'sub'
  JOIN membresia m ON m.empresa_id = e.id AND m.usuario_id = u.id
 WHERE e.nit = :'nit';
