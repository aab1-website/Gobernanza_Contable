-- Prueba de aislamiento entre empresas y de la jerarquía de parámetros.
-- Se ejecuta como superusuario sobre una base con las migraciones aplicadas (el rol app ya existe).
-- Cada línea Tn indica el resultado esperado; los errores marcados como esperados son el control funcionando.
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
ALTER ROLE app LOGIN NOSUPERUSER NOBYPASSRLS; -- el rol lo crea verificar_aislamiento.sh antes de migrar
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO app;
INSERT INTO empresa(id,razon_social,nit) VALUES ('11111111-1111-1111-1111-111111111111','Empresa Uno','1'),('22222222-2222-2222-2222-222222222222','Empresa Dos','2');
INSERT INTO usuario(id,sub_idp,nombre) VALUES ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','sub-a','Ana'),('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','sub-b','Beto');
INSERT INTO membresia(empresa_id,usuario_id) VALUES ('11111111-1111-1111-1111-111111111111','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),('22222222-2222-2222-2222-222222222222','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'),('22222222-2222-2222-2222-222222222222','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
INSERT INTO parametro_def VALUES ('iva_alicuota','IVA','numero',false,NULL),('umbral_bancarizacion','Umbral','numero',true,'menor_o_igual'),('conservacion_anios','Conservación','numero',true,'mayor_o_igual');
INSERT INTO parametro_pais(pais,clave,valor,base_normativa,vigente_desde) VALUES ('BO','iva_alicuota','{"v":13}','Ley 843','2000-01-01'),('BO','umbral_bancarizacion','{"v":50000}','DS 27874','2000-01-01'),('BO','conservacion_anios','{"v":8}','Ley 2492','2000-01-01');
INSERT INTO flujo(empresa_id,nombre,familia,tratamiento_fiscal) VALUES ('22222222-2222-2222-2222-222222222222','Compras E2','costo','iva');
SET ROLE app;
SELECT 'T1 sin empresa fijada, flujos visibles (esperado 0): '||count(*) FROM flujo;
SET app.empresa_id='11111111-1111-1111-1111-111111111111'; SET app.usuario_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
INSERT INTO flujo(empresa_id,nombre,familia,tratamiento_fiscal) VALUES ('11111111-1111-1111-1111-111111111111','Compras E1','costo','iva');
SELECT 'T2 empresa 1 ve flujos (esperado 1, Compras E1): '||count(*)||' '||string_agg(nombre,',') FROM flujo;
\echo T3 insertar flujo para empresa 2 desde empresa 1 (esperado: error RLS)
INSERT INTO flujo(empresa_id,nombre,familia,tratamiento_fiscal) VALUES ('22222222-2222-2222-2222-222222222222','Intruso','costo','iva');
\echo T4 actualizar flujo de empresa 2 (esperado: UPDATE 0)
\pset tuples_only off
UPDATE flujo SET nombre='hack' WHERE nombre='Compras E2';
\pset tuples_only on
SELECT 'T5 empresas visibles para Ana (esperado 2): '||count(*) FROM empresa;
SELECT 'T6 usuarios visibles en empresa 1 (esperado 1: Ana): '||string_agg(nombre,',') FROM usuario;
INSERT INTO parametro_empresa(empresa_id,clave,valor,definido_por) VALUES ('11111111-1111-1111-1111-111111111111','umbral_bancarizacion','{"v":20000}','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
SELECT 'T7 umbral vigente empresa 1 (esperado 20000): '||(parametro_vigente('umbral_bancarizacion')->>'v');
\echo T8 umbral mas laxo que el global (esperado: error)
INSERT INTO parametro_empresa(empresa_id,clave,valor,definido_por,vigente_desde) VALUES ('11111111-1111-1111-1111-111111111111','umbral_bancarizacion','{"v":80000}','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','2030-01-01');
\echo T9 conservacion menor al global (esperado: error)
INSERT INTO parametro_empresa(empresa_id,clave,valor,definido_por) VALUES ('11111111-1111-1111-1111-111111111111','conservacion_anios','{"v":4}','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
\echo T10 parametro global no personalizable (esperado: error)
INSERT INTO parametro_empresa(empresa_id,clave,valor,definido_por) VALUES ('11111111-1111-1111-1111-111111111111','iva_alicuota','{"v":10}','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
SELECT 'T11 lectura de globales (esperado 3): '||count(*) FROM parametro_pais;
\echo T12 escribir global sin ser administrador (esperado: error RLS)
INSERT INTO parametro_pais(pais,clave,valor,base_normativa,vigente_desde) VALUES ('BO','iva_alicuota','{"v":1}','x','2031-01-01');
SET app.empresa_id='22222222-2222-2222-2222-222222222222';
SELECT 'T13 umbral vigente empresa 2 (esperado 50000, global): '||(parametro_vigente('umbral_bancarizacion')->>'v');
SELECT 'T14 empresa 2 ve flujos (esperado 1, Compras E2): '||count(*)||' '||string_agg(nombre,',') FROM flujo;
SELECT 'T15 empresa 2 ve parametros propios de empresa 1 (esperado 0): '||count(*) FROM parametro_empresa;
-- bitácora inmutable
INSERT INTO flujo_version(id,empresa_id,flujo_id,version) SELECT '33333333-3333-3333-3333-333333333333',empresa_id,id,1 FROM flujo;
INSERT INTO instancia(id,empresa_id,codigo,flujo_version_id,solicitante_id,datos) VALUES ('44444444-4444-4444-4444-444444444444','22222222-2222-2222-2222-222222222222','I-1','33333333-3333-3333-3333-333333333333','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','{}');
INSERT INTO accion(empresa_id,secuencia,instancia_id,paso_nombre,actor_tipo,resultado,huella_previa,huella) VALUES ('22222222-2222-2222-2222-222222222222',1,'44444444-4444-4444-4444-444444444444','Inicio','sistema','ok',repeat('0',64),repeat('a',64));
\echo T16 modificar la bitacora (esperado: error solo insercion)
UPDATE accion SET resultado='alterado';
\echo T17 borrar de la bitacora (esperado: error solo insercion)
DELETE FROM accion;
SELECT 'T18 acciones intactas (esperado 1, ok): '||count(*)||' '||min(resultado) FROM accion;
-- usuario_por_sub (migración 0002)
RESET ROLE;
INSERT INTO usuario(id,sub_idp,nombre,activo) VALUES ('cccccccc-cccc-cccc-cccc-cccccccccccc','sub-inactivo','Carla',false);
SET ROLE app;
SET app.usuario_id=''; SET app.empresa_id='';
SELECT 'T19 app resuelve un sub activo sin contexto (esperado aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa): '||coalesce(usuario_por_sub('sub-a')::text,'NULL');
SELECT 'T20 un sub inactivo no se resuelve (esperado NULL): '||coalesce(usuario_por_sub('sub-inactivo')::text,'NULL');
SELECT 'T21 un sub inexistente no se resuelve (esperado NULL): '||coalesce(usuario_por_sub('sub-nadie')::text,'NULL');
SELECT 'T22 sin contexto app no ve ninguna fila de usuario (esperado 0): '||count(*) FROM usuario;
RESET ROLE;
CREATE ROLE sin_permiso NOLOGIN;
SELECT 'T23 PUBLIC puede ejecutar usuario_por_sub (esperado false): '||has_function_privilege('public','usuario_por_sub(text)','EXECUTE');
SET ROLE sin_permiso;
\echo T24 un rol sin permiso ejecuta usuario_por_sub (esperado: error de permiso)
SELECT usuario_por_sub('sub-a');
RESET ROLE;
DROP ROLE sin_permiso;
-- membresia: la escritura exige la empresa activa (migración 0002)
SET ROLE app;
SET app.usuario_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'; SET app.empresa_id='';
SELECT 'T25 sin empresa activa app ve solo sus membresias (esperado 2): '||count(*) FROM membresia;
\echo T26 sin empresa activa borrar la propia membresia (esperado: DELETE 0)
\pset tuples_only off
DELETE FROM membresia WHERE usuario_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
\echo T27 sin empresa activa actualizar la propia membresia (esperado: UPDATE 0)
UPDATE membresia SET activa=false WHERE usuario_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
\pset tuples_only on
\echo T28 sin empresa activa insertar una membresia (esperado: error RLS)
INSERT INTO membresia(empresa_id,usuario_id) VALUES ('11111111-1111-1111-1111-111111111111','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
SELECT 'T29 las membresias propias siguen intactas (esperado 2): '||count(*) FROM membresia;
SET app.empresa_id='22222222-2222-2222-2222-222222222222';
SELECT 'T30 con la empresa 2 activa se ven sus membresias y las propias (esperado 3): '||count(*) FROM membresia;
\echo T31 con la empresa 2 activa actualizar una membresia de la empresa 2 (esperado: UPDATE 1)
\pset tuples_only off
UPDATE membresia SET activa=activa WHERE usuario_id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
\pset tuples_only on
\echo T32 con la empresa 2 activa insertar una membresia de la empresa 1 (esperado: error RLS)
INSERT INTO membresia(empresa_id,usuario_id) VALUES ('11111111-1111-1111-1111-111111111111','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
RESET ROLE;
-- dueño sin login de usuario_por_sub (migración 0003)
SELECT 'T33 el dueño de usuario_por_sub es gc_definidor (esperado gc_definidor): '||pg_get_userbyid(proowner) FROM pg_proc WHERE oid='usuario_por_sub(text)'::regprocedure;
SELECT 'T34 gc_definidor no puede iniciar sesion, no es superusuario ni omite RLS (esperado false false false): '||rolcanlogin||' '||rolsuper||' '||rolbypassrls FROM pg_roles WHERE rolname='gc_definidor';
SELECT 'T35 app no es miembro de gc_definidor (esperado false): '||pg_has_role('app','gc_definidor','MEMBER');
-- SET SESSION AUTHORIZATION y no SET ROLE: con SET ROLE, el permiso se comprobaría contra el superusuario de la sesión y la prueba nunca fallaría.
SET SESSION AUTHORIZATION app;
\echo T36 app cambia a gc_definidor con SET ROLE (esperado: error de permiso)
SET ROLE gc_definidor;
RESET SESSION AUTHORIZATION;
SET ROLE gc_definidor;
\echo T37 gc_definidor lee la columna nombre de usuario (esperado: error de permiso)
SELECT nombre FROM usuario;
RESET ROLE;
