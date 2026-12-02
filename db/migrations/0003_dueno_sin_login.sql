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
