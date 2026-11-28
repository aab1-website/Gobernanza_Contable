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
