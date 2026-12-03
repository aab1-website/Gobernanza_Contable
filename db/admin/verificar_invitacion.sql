-- Gobernanza Contable — comprobación previa y SOLO DE LECTURA de una invitación (bloque 14).
-- invitar-persona.sh la corre por IAP antes de crear la cuenta y enviar el correo: si falla, no se
-- creó nada. Hace las mismas comprobaciones que db/admin/invitar_persona.sql, sin escribir.
--
-- Variables de psql:
--   nit         (obligatoria) NIT de la empresa;
--   roles_b64   (obligatoria) arreglo JSON de nombres de rol, en base64;
--   sub         (opcional; puede ser vacía) localId de la cuenta si ya existe en Identity Platform;
--   reactivar   (opcional) `si` si se pasó --reactivar.
\if :{?reactivar}
\else
\set reactivar no
\endif
\if :{?sub}
\else
\set sub ''
\endif
BEGIN READ ONLY;

SELECT set_config('gc.nit', :'nit', true),
       set_config('gc.sub', :'sub', true),
       set_config('gc.reactivar', :'reactivar', true),
       set_config('gc.roles', convert_from(decode(:'roles_b64', 'base64'), 'UTF8'), true) \gset

DO $$
DECLARE faltan text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM empresa WHERE nit = current_setting('gc.nit')) THEN
    RAISE EXCEPTION 'La empresa con NIT % no existe: corra primero el alta de la empresa', current_setting('gc.nit');
  END IF;
  IF current_setting('gc.reactivar') <> 'si' AND current_setting('gc.sub') <> '' THEN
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
  SELECT string_agg(p, ', ') INTO faltan
    FROM (SELECT DISTINCT r AS p FROM jsonb_array_elements_text(current_setting('gc.roles')::jsonb) AS r) q
   WHERE p <> 'Administrador de la empresa'
     AND NOT EXISTS (SELECT 1 FROM rol r JOIN empresa e ON e.id = r.empresa_id
                      WHERE e.nit = current_setting('gc.nit') AND r.nombre = q.p);
  IF faltan IS NOT NULL THEN
    RAISE EXCEPTION 'Roles inexistentes en la empresa %: %', current_setting('gc.nit'), faltan;
  END IF;
END $$;

ROLLBACK;
