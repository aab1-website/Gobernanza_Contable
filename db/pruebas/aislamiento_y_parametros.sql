-- Prueba de aislamiento entre empresas y de la jerarquía de parámetros.
-- Se ejecuta como superusuario sobre una base con las migraciones aplicadas (el rol app ya existe).
-- Cada línea Tn indica el resultado esperado; los errores marcados como esperados son el control funcionando.
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
ALTER ROLE app LOGIN NOSUPERUSER NOBYPASSRLS; -- el rol lo crea verificar_aislamiento.sh antes de migrar
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app; REVOKE ALL ON cupo_tasa FROM app; -- como infra/vm/arranque.sh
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
INSERT INTO flujo_version(id,empresa_id,flujo_id,version) SELECT '33333333-3333-3333-3333-333333333333',empresa_id,id,1 FROM flujo; INSERT INTO paso(empresa_id,flujo_version_id,orden,nombre,tipo) SELECT empresa_id,id,1,'Inicio','manual' FROM flujo_version WHERE id='33333333-3333-3333-3333-333333333333'; UPDATE flujo_version SET publicada_en=now() WHERE id='33333333-3333-3333-3333-333333333333';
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
-- ===== Bloque 10 (migración 0004): ejecución y bitácora =====
-- Bitácora encadenada en la base: empresa 2 (ya tiene la acción de secuencia 1 de T16 a T18). El cliente
-- manda secuencia, huellas y fecha falsas: la base los ignora.
SET ROLE app;
SET app.empresa_id='22222222-2222-2222-2222-222222222222'; SET app.usuario_id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
INSERT INTO accion(empresa_id,secuencia,instancia_id,paso_nombre,actor_tipo,usuario_id,resultado,huella_previa,huella,creado_en) VALUES ('22222222-2222-2222-2222-222222222222',99,'44444444-4444-4444-4444-444444444444','Paso 2','persona','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','Ejecutado',repeat('b',64),repeat('b',64),'2000-01-01');
INSERT INTO accion(empresa_id,secuencia,instancia_id,paso_nombre,actor_tipo,resultado,huella_previa,huella) VALUES ('22222222-2222-2222-2222-222222222222',1,'44444444-4444-4444-4444-444444444444','Paso 3','sistema','Conforme',repeat('c',64),repeat('c',64));
SELECT 'T38 las secuencias las asigna la base, sin huecos (esperado 1,2,3): '||string_agg(secuencia::text,',' ORDER BY secuencia) FROM accion;
SELECT 'T39 cada huella previa es la huella de la acción anterior (esperado true true): '||bool_and(a.huella_previa = (SELECT p.huella FROM accion p WHERE p.secuencia = a.secuencia - 1)) FILTER (WHERE a.secuencia = 2)||' '||bool_and(a.huella_previa = (SELECT p.huella FROM accion p WHERE p.secuencia = a.secuencia - 1)) FILTER (WHERE a.secuencia = 3) FROM accion a;
SELECT 'T40 se ignoran la huella y la fecha del cliente y la primera enlaza con ceros (esperado true true true): '||bool_and(huella !~ '^([bc])\1{63}$')||' '||bool_and(creado_en > '2020-01-01')||' '||bool_and(huella_previa = repeat('0',64)) FILTER (WHERE secuencia = 1) FROM accion;
SELECT 'T41 verificar_cadena de la empresa 2 (esperado true 3 NULL): '||integra||' '||acciones||' '||coalesce(primera_alterada::text,'NULL') FROM verificar_cadena();
-- El superusuario altera la acción 2 (con el disparador de solo inserción desactivado) y lo reactiva.
RESET ROLE;
ALTER TABLE accion DISABLE TRIGGER accion_sin_cambios;
UPDATE accion SET resultado='alterado' WHERE empresa_id='22222222-2222-2222-2222-222222222222' AND secuencia=2;
ALTER TABLE accion ENABLE TRIGGER accion_sin_cambios;
SET ROLE app;
SELECT 'T42 verificar_cadena detecta la alteración de la secuencia 2 (esperado false 3 2): '||integra||' '||acciones||' '||coalesce(primera_alterada::text,'NULL') FROM verificar_cadena();
SET app.empresa_id='11111111-1111-1111-1111-111111111111';
SELECT 'T43 verificar_cadena de una empresa sin acciones (esperado true 0 NULL): '||integra||' '||acciones||' '||coalesce(primera_alterada::text,'NULL') FROM verificar_cadena();
SET app.empresa_id='';
\echo T44 verificar_cadena sin empresa activa (esperado: error Sin empresa activa)
SELECT * FROM verificar_cadena();
\echo T45 siguiente_correlativo sin empresa activa (esperado: error Sin empresa activa)
SELECT siguiente_correlativo('instancia');
RESET ROLE;
-- Una acción de la empresa 1 con una instancia de la empresa 2: la clave foránea compuesta lo rechaza
-- (el superusuario omite la seguridad a nivel de fila, así que solo la clave foránea lo impide).
\echo T46 accion de la empresa 1 sobre una instancia de la empresa 2 (esperado: error de clave foranea)
INSERT INTO accion(empresa_id,secuencia,instancia_id,paso_nombre,actor_tipo,resultado,huella_previa,huella) VALUES ('11111111-1111-1111-1111-111111111111',1,'44444444-4444-4444-4444-444444444444','Cruce','sistema','ok',repeat('0',64),repeat('0',64));
INSERT INTO rol(id,empresa_id,nombre) VALUES ('77777777-7777-7777-7777-777777777771','11111111-1111-1111-1111-111111111111','Rol E1'),('77777777-7777-7777-7777-777777777772','22222222-2222-2222-2222-222222222222','Rol E2');
INSERT INTO usuario_rol(empresa_id,usuario_id,rol_id) VALUES ('11111111-1111-1111-1111-111111111111','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','77777777-7777-7777-7777-777777777771');
SELECT 'T47 usuario_rol de un miembro con un rol de su empresa (esperado 1): '||count(*) FROM usuario_rol;
\echo T48 usuario_rol de alguien que no es miembro de la empresa (esperado: error de clave foranea)
INSERT INTO usuario_rol(empresa_id,usuario_id,rol_id) VALUES ('11111111-1111-1111-1111-111111111111','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','77777777-7777-7777-7777-777777777771');
\echo T49 usuario_rol con un rol de otra empresa (esperado: error de clave foranea)
INSERT INTO usuario_rol(empresa_id,usuario_id,rol_id) VALUES ('11111111-1111-1111-1111-111111111111','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','77777777-7777-7777-7777-777777777772');
\echo T50 paso de una empresa con el rol de otra (esperado: error de clave foranea)
INSERT INTO flujo_version(id,empresa_id,flujo_id,version) SELECT '88888888-8888-8888-8888-888888888881',empresa_id,id,1 FROM flujo WHERE nombre='Compras E1';
INSERT INTO paso(empresa_id,flujo_version_id,orden,nombre,tipo,rol_id) VALUES ('11111111-1111-1111-1111-111111111111','88888888-8888-8888-8888-888888888881',1,'Paso cruzado','manual','77777777-7777-7777-7777-777777777772');
\echo T51 instancia sobre una version sin publicar (esperado: error)
INSERT INTO instancia(empresa_id,codigo,flujo_version_id,solicitante_id,datos) VALUES ('11111111-1111-1111-1111-111111111111','I-X','88888888-8888-8888-8888-888888888881','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','{}');
-- Copia de plantillas (fuera de una transacción de la API: la corre el administrador por guion).
INSERT INTO plantilla_flujo(pais,nombre,familia,tratamiento_fiscal,codigo_apqc,version,definicion) VALUES
  ('BO','Plantilla de prueba','costo','iva','9.6.1',1,'[{"nombre":"Solicitud","tipo":"manual","rol":"Solicitante","norma":"ISO 9001:2026, 8.4","evidenciaExigida":"Orden"},{"nombre":"Pago","tipo":"manual","rol":"Tesorero","configuracion":{"pago":true}},{"nombre":"Decide","tipo":"decision","rol":"Gerente","modo":"agente","autonomiaLimite":2000,"autonomia":"decide"},{"nombre":"Registro","tipo":"registro"}]'),
  ('BO','Plantilla de prueba',  'costo','iva','9.6.1',2,'[{"nombre":"Solicitud v2","tipo":"manual","rol":"Solicitante"},{"nombre":"Pago","tipo":"manual","rol":"Tesorero","configuracion":{"pago":true}},{"nombre":"Decide","tipo":"decision","rol":"Gerente","modo":"agente","autonomiaLimite":2000,"autonomia":"decide"},{"nombre":"Registro","tipo":"registro"}]');
INSERT INTO empresa(id,razon_social,nit) VALUES ('55555555-5555-5555-5555-555555555555','Empresa Tres','3');
SELECT 'T52 copiar plantillas a la empresa 1 (esperado 1): '||empresa_copiar_plantillas('11111111-1111-1111-1111-111111111111');
SELECT 'T53 copiar de nuevo es idempotente (esperado 0): '||empresa_copiar_plantillas('11111111-1111-1111-1111-111111111111');
SELECT 'T54 se copió la última versión, publicada, con 4 pasos y los roles de la plantilla (esperado Plantilla de prueba v1 true 4 Gerente,Rol E1,Solicitante,Tesorero): '||f.nombre||' v'||fv.version||' '||(fv.publicada_en IS NOT NULL)||' '||(SELECT count(*) FROM paso p WHERE p.flujo_version_id = fv.id)||' '||(SELECT string_agg(nombre,',' ORDER BY nombre) FROM rol WHERE empresa_id = f.empresa_id) FROM flujo f JOIN flujo_version fv ON fv.flujo_id = f.id WHERE f.empresa_id='11111111-1111-1111-1111-111111111111' AND f.nombre='Plantilla de prueba';
SELECT 'T55 el rol sale por nombre y autonomia y pago quedan en configuracion (esperado Solicitud v2:Solicitante:{} Pago:Tesorero:{"pago": true} Decide:Gerente:{"autonomia": "decide"} Registro::{}): '||string_agg(p.nombre||':'||coalesce(r.nombre,'')||':'||p.configuracion::text,' ' ORDER BY p.orden) FROM paso p LEFT JOIN rol r ON r.id = p.rol_id WHERE p.empresa_id='11111111-1111-1111-1111-111111111111';
-- Diseño publicado inmutable (con la empresa 1 activa, como la API).
SET ROLE app;
SET app.empresa_id='11111111-1111-1111-1111-111111111111'; SET app.usuario_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
\echo T56 cambiar un paso de una version publicada (esperado: error)
UPDATE paso SET nombre='cambiado' WHERE nombre='Pago';
\echo T57 agregar un paso a una version publicada (esperado: error)
INSERT INTO paso(empresa_id,flujo_version_id,orden,nombre,tipo) SELECT empresa_id,id,9,'Extra','manual' FROM flujo_version WHERE publicada_en IS NOT NULL AND flujo_id IN (SELECT id FROM flujo WHERE nombre='Plantilla de prueba');
\echo T58 borrar un paso de una version publicada (esperado: error)
DELETE FROM paso WHERE nombre='Registro';
\echo T59 cambiar una version publicada (esperado: error)
UPDATE flujo_version SET version=9 WHERE publicada_en IS NOT NULL;
\echo T60 borrar una version publicada (esperado: error)
DELETE FROM flujo_version WHERE publicada_en IS NOT NULL;
INSERT INTO paso(empresa_id,flujo_version_id,orden,nombre,tipo) VALUES ('11111111-1111-1111-1111-111111111111','88888888-8888-8888-8888-888888888881',1,'Paso propio','manual');
UPDATE flujo_version SET publicada_en=now() WHERE id='88888888-8888-8888-8888-888888888881';
SELECT 'T61 una version sin publicar admite pasos y se publica (esperado Paso propio true): '||(SELECT nombre FROM paso WHERE flujo_version_id='88888888-8888-8888-8888-888888888881')||' '||(SELECT publicada_en IS NOT NULL FROM flujo_version WHERE id='88888888-8888-8888-8888-888888888881');
\echo T62 una vez publicada, ya no admite pasos (esperado: error)
INSERT INTO paso(empresa_id,flujo_version_id,orden,nombre,tipo) VALUES ('11111111-1111-1111-1111-111111111111','88888888-8888-8888-8888-888888888881',2,'Tarde','manual');
INSERT INTO instancia(empresa_id,codigo,flujo_version_id,solicitante_id,datos) VALUES ('11111111-1111-1111-1111-111111111111','I-Y','88888888-8888-8888-8888-888888888881','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','{}');
SELECT 'T63 una instancia nace sobre una version publicada (esperado 1): '||count(*) FROM instancia WHERE codigo='I-Y';
-- Correlativos por empresa.
SELECT 'T64 correlativo de instancias de la empresa 1 (esperado 1): '||siguiente_correlativo('instancia');
SELECT 'T65 segundo correlativo de la empresa 1 (esperado 2): '||siguiente_correlativo('instancia');
SELECT 'T66 el correlativo de registros es independiente (esperado 1): '||siguiente_correlativo('registro');
SET app.empresa_id='22222222-2222-2222-2222-222222222222';
SELECT 'T67 la empresa 2 empieza en 1 (esperado 1): '||siguiente_correlativo('instancia');
SELECT 'T68 la empresa 2 solo ve sus correlativos (esperado 1): '||count(*) FROM correlativo;
\echo T69 correlativo de un tipo desconocido (esperado: error)
SELECT siguiente_correlativo('otro');
-- Idempotencia: por empresa y por persona.
SET app.empresa_id='11111111-1111-1111-1111-111111111111'; SET app.usuario_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
INSERT INTO clave_idempotencia(empresa_id,usuario_id,clave,operacion,huella_solicitud,estado_http,recurso_tipo,recurso_id) VALUES ('11111111-1111-1111-1111-111111111111','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','clave-de-prueba-0001','POST /v1/flujos',repeat('a',64),201,'flujo','x');
SELECT 'T70 la persona ve su clave (esperado 1): '||count(*) FROM clave_idempotencia;
SET app.usuario_id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
SELECT 'T71 otra persona de la misma empresa no la ve (esperado 0): '||count(*) FROM clave_idempotencia;
SET app.usuario_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'; SET app.empresa_id='22222222-2222-2222-2222-222222222222';
SELECT 'T72 la misma persona en otra empresa no la ve (esperado 0): '||count(*) FROM clave_idempotencia;
\echo T73 guardar una clave a nombre de otra persona (esperado: error RLS)
INSERT INTO clave_idempotencia(empresa_id,usuario_id,clave,operacion,huella_solicitud,estado_http) VALUES ('22222222-2222-2222-2222-222222222222','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','clave-de-prueba-0002','POST /v1/flujos',repeat('a',64),201);
\echo T74 clave con formato invalido (esperado: error)
INSERT INTO clave_idempotencia(empresa_id,usuario_id,clave,operacion,huella_solicitud,estado_http) VALUES ('22222222-2222-2222-2222-222222222222','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','corta','POST /v1/flujos',repeat('a',64),201);
-- Parámetro vigente: el más estricto.
SET app.empresa_id='11111111-1111-1111-1111-111111111111';
RESET ROLE;
INSERT INTO parametro_pais(pais,clave,valor,base_normativa,vigente_desde) VALUES ('BO','umbral_bancarizacion','{"v":10000}','x','2030-01-01');
SET ROLE app;
SELECT 'T75 un global que baja despues a 10000 rige sobre el propio de 20000 (esperado 10000): '||(parametro_vigente('umbral_bancarizacion','2031-01-01')->>'v');
SELECT 'T76 antes de esa fecha rige el propio (esperado 20000): '||(parametro_vigente('umbral_bancarizacion')->>'v');
SELECT 'T77 detalle con el global mas estricto (esperado 10000 global false x): '||(valor->>'v')||' '||origen||' '||verificado||' '||base_normativa FROM parametro_vigente_detalle('umbral_bancarizacion','2031-01-01');
SELECT 'T78 detalle con el propio mas estricto (esperado 20000 empresa NULL NULL): '||(valor->>'v')||' '||origen||' '||coalesce(verificado::text,'NULL')||' '||coalesce(base_normativa,'NULL') FROM parametro_vigente_detalle('umbral_bancarizacion');
RESET ROLE;
INSERT INTO parametro_empresa(empresa_id,clave,valor,definido_por) VALUES ('11111111-1111-1111-1111-111111111111','conservacion_anios','{"v":10}','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
SET ROLE app;
SELECT 'T79 con sentido mayor_o_igual rige el mayor (esperado 10 empresa): '||(valor->>'v')||' '||origen FROM parametro_vigente_detalle('conservacion_anios');
SELECT 'T80 un parametro sin valor no devuelve nada (esperado NULL): '||coalesce(parametro_vigente('no_existe')::text,'NULL');
RESET ROLE;
INSERT INTO parametro_def VALUES ('regimen_iva','Régimen del IVA','texto',false,NULL);
INSERT INTO parametro_pais(pais,clave,valor,base_normativa,vigente_desde,verificado) VALUES ('BO','regimen_iva','{"v":"incluido"}','Ley 843','2000-01-01',true);
SET ROLE app;
SELECT 'T81 detalle de un global de texto (esperado incluido global true Ley 843): '||(valor->>'v')||' '||origen||' '||verificado||' '||base_normativa FROM parametro_vigente_detalle('regimen_iva');
\echo T82 regimen_iva como valor propio (esperado: error, es global)
INSERT INTO parametro_empresa(empresa_id,clave,valor,definido_por) VALUES ('11111111-1111-1111-1111-111111111111','regimen_iva','{"v":"separado"}','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
RESET ROLE;
-- Empresa 3: copia de plantillas, una cadena de tres acciones y un salto de secuencia.
SELECT 'T83 copiar plantillas a la empresa 3 (esperado 1): '||empresa_copiar_plantillas('55555555-5555-5555-5555-555555555555');
INSERT INTO instancia(id,empresa_id,codigo,flujo_version_id,solicitante_id,datos) SELECT '99999999-9999-9999-9999-999999999999',empresa_id,'I-1',id,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','{}' FROM flujo_version WHERE empresa_id='55555555-5555-5555-5555-555555555555';
INSERT INTO accion(empresa_id,secuencia,instancia_id,paso_nombre,actor_tipo,resultado,huella_previa,huella) SELECT '55555555-5555-5555-5555-555555555555',0,'99999999-9999-9999-9999-999999999999','Acción '||g,'sistema','ok','','' FROM generate_series(1,3) g;
SET ROLE app;
SET app.empresa_id='55555555-5555-5555-5555-555555555555';
SELECT 'T84 la cadena de la empresa 3 es integra (esperado true 3 NULL): '||integra||' '||acciones||' '||coalesce(primera_alterada::text,'NULL') FROM verificar_cadena();
RESET ROLE;
ALTER TABLE accion DISABLE TRIGGER accion_sin_cambios;
DELETE FROM accion WHERE empresa_id='55555555-5555-5555-5555-555555555555' AND secuencia=2;
ALTER TABLE accion ENABLE TRIGGER accion_sin_cambios;
SET ROLE app;
SELECT 'T85 un salto de secuencia se detecta en la secuencia siguiente (esperado false 2 3): '||integra||' '||acciones||' '||coalesce(primera_alterada::text,'NULL') FROM verificar_cadena();
RESET ROLE;
-- Una instancia conserva su versión, su empresa y su solicitante; su estado sí avanza.
\echo T86 cambiar la version de una instancia (esperado: error)
UPDATE instancia SET flujo_version_id='88888888-8888-8888-8888-888888888881' WHERE id='44444444-4444-4444-4444-444444444444';
\echo T87 cambiar la empresa de una instancia (esperado: error)
UPDATE instancia SET empresa_id='11111111-1111-1111-1111-111111111111' WHERE id='44444444-4444-4444-4444-444444444444';
\echo T88 cambiar el solicitante de una instancia (esperado: error)
UPDATE instancia SET solicitante_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' WHERE id='44444444-4444-4444-4444-444444444444';
UPDATE instancia SET estado='bloqueada', paso_actual=2 WHERE id='44444444-4444-4444-4444-444444444444';
SELECT 'T89 el estado y el paso de una instancia si cambian (esperado bloqueada 2): '||estado||' '||paso_actual FROM instancia WHERE id='44444444-4444-4444-4444-444444444444';
-- ===== Endurecimiento de la 0004 =====
-- Tablas temporales: PUBLIC ya no puede crearlas, y aunque se le concedan de nuevo, la bitácora
-- encadena sobre public.accion y no sobre una temporal homónima.
SET ROLE app;
\echo T90 app crea una tabla temporal (esperado: error de permiso)
CREATE TEMP TABLE accion(empresa_id uuid, secuencia bigint, huella text);
RESET ROLE;
DO $$ BEGIN EXECUTE format('GRANT TEMPORARY ON DATABASE %I TO PUBLIC', current_database()); END $$;
SET ROLE app;
SET app.empresa_id='22222222-2222-2222-2222-222222222222'; SET app.usuario_id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
CREATE TEMP TABLE accion(empresa_id uuid, secuencia bigint, huella text);
INSERT INTO pg_temp.accion VALUES ('22222222-2222-2222-2222-222222222222',500,repeat('z',64));
INSERT INTO public.accion(empresa_id,secuencia,instancia_id,paso_nombre,actor_tipo,resultado,huella_previa,huella) VALUES ('22222222-2222-2222-2222-222222222222',0,'44444444-4444-4444-4444-444444444444','Con temporal homonima','sistema','ok','','');
SELECT 'T91 con una temporal homonima la secuencia sigue siendo n+1 (esperado 4): '||max(secuencia) FROM public.accion WHERE empresa_id='22222222-2222-2222-2222-222222222222';
DROP TABLE pg_temp.accion;
RESET ROLE;
DO $$ BEGIN EXECUTE format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC', current_database()); END $$;
-- Valores numéricos: «NaN» e «Infinity» como texto no pasan por numeric.
\echo T92 conservacion_anios con "NaN" como texto (esperado: error)
INSERT INTO parametro_empresa(empresa_id,clave,valor,definido_por,vigente_desde) VALUES ('11111111-1111-1111-1111-111111111111','conservacion_anios','{"v":"NaN"}','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','2040-01-01');
\echo T93 umbral_bancarizacion con "Infinity" como texto (esperado: error)
INSERT INTO parametro_empresa(empresa_id,clave,valor,definido_por,vigente_desde) VALUES ('11111111-1111-1111-1111-111111111111','umbral_bancarizacion','{"v":"Infinity"}','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','2040-01-01');
-- La bitácora exige READ COMMITTED.
\echo T94 insertar una accion en REPEATABLE READ (esperado: error)
BEGIN ISOLATION LEVEL REPEATABLE READ;
INSERT INTO accion(empresa_id,secuencia,instancia_id,paso_nombre,actor_tipo,resultado,huella_previa,huella) VALUES ('22222222-2222-2222-2222-222222222222',0,'44444444-4444-4444-4444-444444444444','Aislamiento','sistema','ok','','');
ROLLBACK;
-- Publicar exige pasos.
\echo T95 insertar una version ya publicada (esperado: error)
INSERT INTO flujo_version(empresa_id,flujo_id,version,publicada_en) SELECT empresa_id,id,7,now() FROM flujo WHERE nombre='Compras E1';
INSERT INTO flujo_version(id,empresa_id,flujo_id,version) SELECT '88888888-8888-8888-8888-888888888882',empresa_id,id,2 FROM flujo WHERE nombre='Compras E1';
\echo T96 publicar una version sin pasos (esperado: error)
UPDATE flujo_version SET publicada_en=now() WHERE id='88888888-8888-8888-8888-888888888882';
INSERT INTO paso(empresa_id,flujo_version_id,orden,nombre,tipo) VALUES ('11111111-1111-1111-1111-111111111111','88888888-8888-8888-8888-888888888882',1,'Unico','manual');
UPDATE flujo_version SET publicada_en=now() WHERE id='88888888-8888-8888-8888-888888888882';
SELECT 'T97 con un paso la version se publica (esperado true): '||(publicada_en IS NOT NULL) FROM flujo_version WHERE id='88888888-8888-8888-8888-888888888882';
-- Claves foráneas compuestas: una referencia a otra empresa por cada una (como superusuario, que
-- omite la seguridad a nivel de fila: solo la clave foránea lo impide).
\echo T98 flujo_version de la empresa 1 sobre un flujo de la empresa 2 (esperado: error de clave foranea)
INSERT INTO flujo_version(empresa_id,flujo_id,version) SELECT '11111111-1111-1111-1111-111111111111',id,5 FROM flujo WHERE nombre='Compras E2';
\echo T99 instancia de la empresa 1 sobre una version de la empresa 2 (esperado: error de clave foranea)
INSERT INTO instancia(empresa_id,codigo,flujo_version_id,solicitante_id,datos) VALUES ('11111111-1111-1111-1111-111111111111','I-Z','33333333-3333-3333-3333-333333333333','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','{}');
\echo T100 accion de la empresa 2 con un paso de la empresa 1 (esperado: error de clave foranea)
INSERT INTO accion(empresa_id,secuencia,instancia_id,paso_id,paso_nombre,actor_tipo,resultado,huella_previa,huella) VALUES ('22222222-2222-2222-2222-222222222222',0,'44444444-4444-4444-4444-444444444444',(SELECT id FROM paso WHERE empresa_id='11111111-1111-1111-1111-111111111111' LIMIT 1),'Cruce','sistema','ok','','');
\echo T101 evidencia de la empresa 1 sobre una accion de la empresa 2 (esperado: error de clave foranea)
INSERT INTO evidencia(empresa_id,accion_id,tipo,nombre,sha256,ubicacion,conservar_hasta) VALUES ('11111111-1111-1111-1111-111111111111',(SELECT id FROM accion WHERE empresa_id='22222222-2222-2222-2222-222222222222' AND secuencia=1),'factura','f.pdf',repeat('a',64),'x','2040-01-01');
\echo T102 registro de la empresa 3 sobre una instancia de la empresa 2 (esperado: error de clave foranea)
INSERT INTO registro_unificado(empresa_id,codigo,fecha,familia,instancia_id,flujo_version_id,concepto,contraparte,documento_tipo,moneda,importe_neto,importe_total,importe_liquido,accion_cierre_id,huella_cierre) VALUES ('55555555-5555-5555-5555-555555555555','R-1',current_date,'costo','44444444-4444-4444-4444-444444444444',(SELECT id FROM flujo_version WHERE empresa_id='55555555-5555-5555-5555-555555555555'),'c','c','Factura','BOB',1,1,1,(SELECT id FROM accion WHERE empresa_id='55555555-5555-5555-5555-555555555555' ORDER BY secuencia LIMIT 1),repeat('0',64));
\echo T103 registro de la empresa 3 sobre una version de la empresa 2 (esperado: error de clave foranea)
INSERT INTO registro_unificado(empresa_id,codigo,fecha,familia,instancia_id,flujo_version_id,concepto,contraparte,documento_tipo,moneda,importe_neto,importe_total,importe_liquido,accion_cierre_id,huella_cierre) VALUES ('55555555-5555-5555-5555-555555555555','R-1',current_date,'costo','99999999-9999-9999-9999-999999999999','33333333-3333-3333-3333-333333333333','c','c','Factura','BOB',1,1,1,(SELECT id FROM accion WHERE empresa_id='55555555-5555-5555-5555-555555555555' ORDER BY secuencia LIMIT 1),repeat('0',64));
\echo T104 registro de la empresa 3 sobre una accion de la empresa 2 (esperado: error de clave foranea)
INSERT INTO registro_unificado(empresa_id,codigo,fecha,familia,instancia_id,flujo_version_id,concepto,contraparte,documento_tipo,moneda,importe_neto,importe_total,importe_liquido,accion_cierre_id,huella_cierre) VALUES ('55555555-5555-5555-5555-555555555555','R-1',current_date,'costo','99999999-9999-9999-9999-999999999999',(SELECT id FROM flujo_version WHERE empresa_id='55555555-5555-5555-5555-555555555555'),'c','c','Factura','BOB',1,1,1,(SELECT id FROM accion WHERE empresa_id='22222222-2222-2222-2222-222222222222' AND secuencia=1),repeat('0',64));
INSERT INTO registro_unificado(empresa_id,codigo,fecha,familia,instancia_id,flujo_version_id,concepto,contraparte,documento_tipo,moneda,importe_neto,importe_total,importe_liquido,accion_cierre_id,huella_cierre) VALUES ('55555555-5555-5555-5555-555555555555','R-1',current_date,'costo','99999999-9999-9999-9999-999999999999',(SELECT id FROM flujo_version WHERE empresa_id='55555555-5555-5555-5555-555555555555'),'c','c','Factura','BOB',1,1,1,(SELECT id FROM accion WHERE empresa_id='55555555-5555-5555-5555-555555555555' ORDER BY secuencia LIMIT 1),repeat('0',64));
SELECT 'T105 un registro con todo de su empresa si se crea (esperado 1): '||count(*) FROM registro_unificado WHERE empresa_id='55555555-5555-5555-5555-555555555555';
\echo T106 registro_linea de la empresa 1 sobre un registro de la empresa 3 (esperado: error de clave foranea)
INSERT INTO registro_linea(registro_id,empresa_id,linea,cuenta,debe) VALUES ((SELECT id FROM registro_unificado WHERE empresa_id='55555555-5555-5555-5555-555555555555'),'11111111-1111-1111-1111-111111111111',1,'c',10);
\echo T107 regla de autoridad de la empresa 1 con un rol de la empresa 2 (esperado: error de clave foranea)
INSERT INTO regla_autoridad(empresa_id,familia,desde,rol_id) VALUES ('11111111-1111-1111-1111-111111111111','costo',0,'77777777-7777-7777-7777-777777777772');
-- Una huella previa alterada sola (empresa 6).
INSERT INTO empresa(id,razon_social,nit) VALUES ('66666666-6666-6666-6666-666666666666','Empresa Seis','6');
SELECT 'T108 copiar plantillas a la empresa 6 (esperado 1): '||empresa_copiar_plantillas('66666666-6666-6666-6666-666666666666');
INSERT INTO instancia(id,empresa_id,codigo,flujo_version_id,solicitante_id,datos) SELECT 'cccccccc-0000-0000-0000-000000000006',empresa_id,'I-1',id,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','{}' FROM flujo_version WHERE empresa_id='66666666-6666-6666-6666-666666666666';
INSERT INTO accion(empresa_id,secuencia,instancia_id,paso_nombre,actor_tipo,resultado,huella_previa,huella) SELECT '66666666-6666-6666-6666-666666666666',0,'cccccccc-0000-0000-0000-000000000006','Acción '||g,'sistema','ok','','' FROM generate_series(1,3) g;
SET ROLE app;
SET app.empresa_id='66666666-6666-6666-6666-666666666666';
SELECT 'T109 la cadena de la empresa 6 es integra (esperado true 3 NULL): '||integra||' '||acciones||' '||coalesce(primera_alterada::text,'NULL') FROM verificar_cadena();
RESET ROLE;
ALTER TABLE accion DISABLE TRIGGER accion_sin_cambios;
UPDATE accion SET huella_previa=repeat('9',64) WHERE empresa_id='66666666-6666-6666-6666-666666666666' AND secuencia=2;
ALTER TABLE accion ENABLE TRIGGER accion_sin_cambios;
SET ROLE app;
SELECT 'T110 una huella previa alterada sola se detecta (esperado false 3 2): '||integra||' '||acciones||' '||coalesce(primera_alterada::text,'NULL') FROM verificar_cadena();
RESET ROLE;
-- ---------- Bloque 17 (migración 0005): matriz sin superposición ----------
INSERT INTO regla_autoridad(empresa_id,familia,desde,hasta,rol_id,vigente_desde) VALUES ('11111111-1111-1111-1111-111111111111','costo',0,1000,'77777777-7777-7777-7777-777777777771','2030-01-01');
\echo T111 tramo superpuesto en la misma familia y vigencia (esperado: error se superpone)
INSERT INTO regla_autoridad(empresa_id,familia,desde,hasta,rol_id,vigente_desde) VALUES ('11111111-1111-1111-1111-111111111111','costo',500,2000,'77777777-7777-7777-7777-777777777771','2030-01-01');
INSERT INTO regla_autoridad(empresa_id,familia,desde,hasta,rol_id,vigente_desde) VALUES ('11111111-1111-1111-1111-111111111111','ingreso',500,2000,'77777777-7777-7777-7777-777777777771','2030-01-01');
SELECT 'T112 el mismo tramo en la otra familia se crea (esperado 1): '||count(*) FROM regla_autoridad WHERE empresa_id='11111111-1111-1111-1111-111111111111' AND familia='ingreso';
INSERT INTO regla_autoridad(empresa_id,familia,desde,hasta,rol_id,vigente_desde,vigente_hasta) VALUES ('11111111-1111-1111-1111-111111111111','costo',500,2000,'77777777-7777-7777-7777-777777777771','2020-01-01','2029-12-31');
SELECT 'T113 superpuesto con la vigencia anterior cerrada se crea (esperado 1): '||count(*) FROM regla_autoridad WHERE empresa_id='11111111-1111-1111-1111-111111111111' AND familia='costo' AND desde=500;
INSERT INTO regla_autoridad(empresa_id,familia,desde,hasta,rol_id,vigente_desde) VALUES ('22222222-2222-2222-2222-222222222222','costo',0,1000,'77777777-7777-7777-7777-777777777772','2030-01-01');
SELECT 'T114 la superposicion con otra empresa no cuenta (esperado 1): '||count(*) FROM regla_autoridad WHERE empresa_id='22222222-2222-2222-2222-222222222222' AND familia='costo';
-- Sesión nueva: sin planes en caché, los límites invertidos no deben fallar en el disparador (22000).
\c
\echo T115b hasta menor que desde en una sesion nueva (esperado: error regla_autoridad_check)
INSERT INTO regla_autoridad(empresa_id,familia,desde,hasta,rol_id,vigente_desde) VALUES ('11111111-1111-1111-1111-111111111111','ingreso',1000,500,'77777777-7777-7777-7777-777777777771','2032-01-01');
\echo T115 vigente_hasta anterior a vigente_desde (esperado: error de CHECK)
INSERT INTO regla_autoridad(empresa_id,familia,desde,hasta,rol_id,vigente_desde,vigente_hasta) VALUES ('11111111-1111-1111-1111-111111111111','ingreso',5000,6000,'77777777-7777-7777-7777-777777777771','2031-01-01','2030-12-31');
-- ---------- Bloque 17: cambios de gobernanza en la cadena ----------
INSERT INTO empresa(id,razon_social,nit) VALUES ('77777777-0000-0000-0000-000000000007','Empresa Siete','7');
SELECT 'T0 copiar plantillas a la empresa 7 (esperado 1): '||empresa_copiar_plantillas('77777777-0000-0000-0000-000000000007');
INSERT INTO instancia(id,empresa_id,codigo,flujo_version_id,solicitante_id,datos) SELECT 'cccccccc-0000-0000-0000-000000000007',empresa_id,'I-1',id,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','{}' FROM flujo_version WHERE empresa_id='77777777-0000-0000-0000-000000000007';
INSERT INTO accion(empresa_id,secuencia,instancia_id,paso_nombre,actor_tipo,resultado,huella_previa,huella) VALUES ('77777777-0000-0000-0000-000000000007',0,'cccccccc-0000-0000-0000-000000000007','Antes','sistema','ok','','');
INSERT INTO accion(empresa_id,secuencia,instancia_id,paso_nombre,actor_tipo,usuario_id,resultado,datos,huella_previa,huella) VALUES ('77777777-0000-0000-0000-000000000007',0,NULL,'Cambio de matriz','persona','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','ok','{"objeto":"regla_autoridad"}','','');
SELECT 'T116 accion sin instancia con objeto se inserta y encadena (esperado 2 true): '||secuencia||' '||(instancia_id IS NULL AND huella_previa<>repeat('0',64)) FROM accion WHERE empresa_id='77777777-0000-0000-0000-000000000007' AND instancia_id IS NULL;
\echo T117 accion sin instancia y sin datos.objeto (esperado: error de CHECK)
INSERT INTO accion(empresa_id,secuencia,instancia_id,paso_nombre,actor_tipo,resultado,huella_previa,huella) VALUES ('77777777-0000-0000-0000-000000000007',0,NULL,'Sin objeto','sistema','ok','','');
\echo T118 accion sin instancia con actor agente (esperado: error de CHECK)
INSERT INTO accion(empresa_id,secuencia,instancia_id,paso_nombre,actor_tipo,agente_modelo,resultado,datos,huella_previa,huella) VALUES ('77777777-0000-0000-0000-000000000007',0,NULL,'Agente','agente','m','ok','{"objeto":"x"}','','');
INSERT INTO accion(empresa_id,secuencia,instancia_id,paso_nombre,actor_tipo,resultado,huella_previa,huella) VALUES ('77777777-0000-0000-0000-000000000007',0,'cccccccc-0000-0000-0000-000000000007','Despues','sistema','ok','','');
SET ROLE app;
SET app.empresa_id='77777777-0000-0000-0000-000000000007';
SELECT 'T119 cadena mixta integra (esperado true 3 NULL): '||integra||' '||acciones||' '||coalesce(primera_alterada::text,'NULL') FROM verificar_cadena();
RESET ROLE;
-- ---------- Bloque 17: cupos de tasa ----------
SET ROLE app;
SELECT 'T120a primera llamada admitida (esperado 0): '||consumir_cupos('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','11111111-1111-1111-1111-111111111111',false,2,2,2);
SELECT 'T120 app sin privilegios sobre cupo_tasa (esperado false false false false): '||has_table_privilege('cupo_tasa','SELECT')||' '||has_table_privilege('cupo_tasa','INSERT')||' '||has_table_privilege('cupo_tasa','UPDATE')||' '||has_table_privilege('cupo_tasa','DELETE');
\echo T121 INSERT directo de app en cupo_tasa (esperado: permiso denegado)
INSERT INTO cupo_tasa(ambito,clave,ventana_inicio,cuenta) VALUES ('usuario','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',now(),1);
SELECT 'T122a segunda llamada con limite 2 admitida (esperado 0): '||consumir_cupos('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','11111111-1111-1111-1111-111111111111',false,2,2,2);
SELECT 'T122 tercera llamada con limite 2 espera de 1 a 60 (esperado true): '||(r BETWEEN 1 AND 60) FROM (SELECT consumir_cupos('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','11111111-1111-1111-1111-111111111111',false,2,2,2) AS r) x;
RESET ROLE;
SELECT 'T127 control positivo: la empresa 1 se conto en las 3 llamadas de una persona con membresia (esperado 3): '||cuenta FROM cupo_tasa WHERE ambito='empresa' AND clave='11111111-1111-1111-1111-111111111111';
SELECT 'T123a persona sin membresia en la empresa 7, admitida (esperado 0): '||consumir_cupos('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','77777777-0000-0000-0000-000000000007',false,5,5,5);
SELECT 'T123 sin membresia la empresa 7 no se conto y la persona si (esperado 0 1): '||(SELECT count(*) FROM cupo_tasa WHERE ambito='empresa' AND clave='77777777-0000-0000-0000-000000000007')||' '||(SELECT cuenta FROM cupo_tasa WHERE ambito='usuario' AND clave='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
SELECT 'T124 duenio gc_definidor y SECURITY DEFINER (esperado gc_definidor true): '||pg_get_userbyid(proowner)||' '||prosecdef FROM pg_proc WHERE proname='consumir_cupos';
SET ROLE gc_definidor;
\echo T125 gc_definidor lee membresia.desde (esperado: error de permiso)
SELECT desde FROM membresia LIMIT 1;
RESET ROLE;
\echo T126 alta de un tramo en REPEATABLE READ (esperado: error READ COMMITTED)
BEGIN ISOLATION LEVEL REPEATABLE READ;
INSERT INTO regla_autoridad(empresa_id,familia,desde,hasta,rol_id,vigente_desde) VALUES ('11111111-1111-1111-1111-111111111111','ingreso',9000,9500,'77777777-7777-7777-7777-777777777771','2033-01-01');
ROLLBACK;
SELECT 'T128 el ambito decision no se conto sin p_decision (esperado 0): '||count(*) FROM cupo_tasa WHERE ambito='decision';
SELECT 'T128a llamada con p_decision admitida (esperado 0): '||consumir_cupos('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','11111111-1111-1111-1111-111111111111',true,100,100,100);
SELECT 'T128b con p_decision el ambito decision se conto una vez (esperado 1): '||cuenta FROM cupo_tasa WHERE ambito='decision' AND clave='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
INSERT INTO membresia(empresa_id,usuario_id,activa) VALUES ('22222222-2222-2222-2222-222222222222','cccccccc-cccc-cccc-cccc-cccccccccccc',false);
SELECT 'T129a persona con membresia inactiva en la empresa 2, admitida (esperado 0): '||consumir_cupos('cccccccc-cccc-cccc-cccc-cccccccccccc','22222222-2222-2222-2222-222222222222',false,5,5,5);
SELECT 'T129 una membresia inactiva no cuenta la empresa (esperado 0): '||count(*) FROM cupo_tasa WHERE ambito='empresa' AND clave='22222222-2222-2222-2222-222222222222';
SELECT 'T129b una persona con membresia activa en la empresa 2, admitida (esperado 0): '||consumir_cupos('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','22222222-2222-2222-2222-222222222222',false,5,5,5);
SELECT 'T129c la membresia activa si cuenta la empresa (esperado 1): '||cuenta FROM cupo_tasa WHERE ambito='empresa' AND clave='22222222-2222-2222-2222-222222222222';
UPDATE cupo_tasa SET ventana_inicio = clock_timestamp() - interval '120 seconds' WHERE clave IN ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','11111111-1111-1111-1111-111111111111');
SELECT 'T130a con la ventana vencida se admite aunque la cuenta pasaba el limite (esperado 0): '||consumir_cupos('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','11111111-1111-1111-1111-111111111111',false,2,2,2);
SELECT 'T130 la cuenta de persona y de empresa reiniciaron (esperado 1 1): '||(SELECT cuenta FROM cupo_tasa WHERE ambito='usuario' AND clave='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')||' '||(SELECT cuenta FROM cupo_tasa WHERE ambito='empresa' AND clave='11111111-1111-1111-1111-111111111111');
-- ---------- Bloque 27 (migración 0006): tabla unificada ----------
RESET ROLE;
INSERT INTO instancia(id,empresa_id,codigo,flujo_version_id,solicitante_id,datos) SELECT 'cccccccc-0000-0000-0000-0000000000f1',empresa_id,'I-F1',id,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','{}' FROM flujo_version WHERE empresa_id='77777777-0000-0000-0000-000000000007';
INSERT INTO instancia(id,empresa_id,codigo,flujo_version_id,solicitante_id,datos) SELECT 'cccccccc-0000-0000-0000-0000000000f2',empresa_id,'I-F2',id,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','{}' FROM flujo_version WHERE empresa_id='77777777-0000-0000-0000-000000000007';
INSERT INTO instancia(id,empresa_id,codigo,flujo_version_id,solicitante_id,datos) SELECT 'cccccccc-0000-0000-0000-0000000000f3',empresa_id,'I-F3',id,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','{}' FROM flujo_version WHERE empresa_id='77777777-0000-0000-0000-000000000007';
INSERT INTO instancia(id,empresa_id,codigo,flujo_version_id,solicitante_id,datos) SELECT 'cccccccc-0000-0000-0000-0000000000f4',empresa_id,'I-F4',id,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','{}' FROM flujo_version WHERE empresa_id='77777777-0000-0000-0000-000000000007';
INSERT INTO instancia(id,empresa_id,codigo,flujo_version_id,solicitante_id,datos) SELECT 'cccccccc-0000-0000-0000-0000000000f5',empresa_id,'I-F5',id,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','{}' FROM flujo_version WHERE empresa_id='77777777-0000-0000-0000-000000000007';
INSERT INTO instancia(id,empresa_id,codigo,flujo_version_id,solicitante_id,datos) SELECT 'cccccccc-0000-0000-0000-0000000000f6',empresa_id,'I-F6',id,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','{}' FROM flujo_version WHERE empresa_id='77777777-0000-0000-0000-000000000007';
INSERT INTO membresia(empresa_id,usuario_id) VALUES ('77777777-0000-0000-0000-000000000007','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') ON CONFLICT DO NOTHING;
SET ROLE app;
SET app.empresa_id='77777777-0000-0000-0000-000000000007'; SET app.usuario_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
BEGIN;
INSERT INTO registro_unificado(id,empresa_id,codigo,fecha,familia,instancia_id,flujo_version_id,concepto,contraparte,documento_tipo,moneda,importe_neto,iva,importe_total,importe_liquido,accion_cierre_id,huella_cierre) VALUES ('dddddddd-0000-0000-0000-0000000000f1','77777777-0000-0000-0000-000000000007','R-F1',current_date,'costo','cccccccc-0000-0000-0000-0000000000f1',(SELECT id FROM flujo_version WHERE empresa_id='77777777-0000-0000-0000-000000000007'),'c','c','Factura','BOB',100,13,113,113,(SELECT id FROM accion WHERE empresa_id='77777777-0000-0000-0000-000000000007' ORDER BY secuencia LIMIT 1),repeat('0',64));
INSERT INTO registro_linea(registro_id,empresa_id,linea,cuenta,debe,haber) VALUES ('dddddddd-0000-0000-0000-0000000000f1','77777777-0000-0000-0000-000000000007',1,'Gastos',100,0),('dddddddd-0000-0000-0000-0000000000f1','77777777-0000-0000-0000-000000000007',2,'Crédito fiscal IVA',13,0),('dddddddd-0000-0000-0000-0000000000f1','77777777-0000-0000-0000-000000000007',3,'Bancos',0,113);
COMMIT;
SELECT 'T131 registro con asiento cuadrado en la misma transaccion (esperado 3 true): '||(SELECT count(*) FROM registro_linea WHERE registro_id=r.id)||' '||(r.creado_en IS NOT NULL) FROM registro_unificado r WHERE r.codigo='R-F1';
\echo T132 asiento descuadrado al confirmar (esperado: error no cuadra)
BEGIN;
INSERT INTO registro_unificado(id,empresa_id,codigo,fecha,familia,instancia_id,flujo_version_id,concepto,contraparte,documento_tipo,moneda,importe_neto,iva,importe_total,importe_liquido,accion_cierre_id,huella_cierre) VALUES ('dddddddd-0000-0000-0000-0000000000f2','77777777-0000-0000-0000-000000000007','R-F2',current_date,'costo','cccccccc-0000-0000-0000-0000000000f2',(SELECT id FROM flujo_version WHERE empresa_id='77777777-0000-0000-0000-000000000007'),'c','c','Factura','BOB',100,13,113,113,(SELECT id FROM accion WHERE empresa_id='77777777-0000-0000-0000-000000000007' ORDER BY secuencia LIMIT 1),repeat('0',64));
INSERT INTO registro_linea(registro_id,empresa_id,linea,cuenta,debe,haber) VALUES ('dddddddd-0000-0000-0000-0000000000f2','77777777-0000-0000-0000-000000000007',1,'Gastos',100,0),('dddddddd-0000-0000-0000-0000000000f2','77777777-0000-0000-0000-000000000007',2,'Bancos',0,90);
COMMIT;
\echo T133 modificar una linea del asiento (esperado: error solo insercion)
UPDATE registro_linea SET cuenta='x' WHERE registro_id='dddddddd-0000-0000-0000-0000000000f1' AND linea=1;
\echo T134 borrar una linea del asiento (esperado: error solo insercion)
DELETE FROM registro_linea WHERE registro_id='dddddddd-0000-0000-0000-0000000000f1' AND linea=1;
\echo T135 agregar una linea en otra transaccion (esperado: error solo al crearlo)
INSERT INTO registro_linea(registro_id,empresa_id,linea,cuenta,debe,haber) VALUES ('dddddddd-0000-0000-0000-0000000000f1','77777777-0000-0000-0000-000000000007',4,'Gastos',1,0);
\echo T136 cambiar el importe de un registro (esperado: error solo estado)
UPDATE registro_unificado SET importe_total=1 WHERE id='dddddddd-0000-0000-0000-0000000000f1';
\echo T137 borrar un registro (esperado: error)
DELETE FROM registro_unificado WHERE id='dddddddd-0000-0000-0000-0000000000f1';
\echo T138 pasar de listo a contabilizado (esperado: error)
UPDATE registro_unificado SET estado='contabilizado' WHERE id='dddddddd-0000-0000-0000-0000000000f1';
\echo T139 pasar a exportado sin lote (esperado: error)
UPDATE registro_unificado SET estado='exportado' WHERE id='dddddddd-0000-0000-0000-0000000000f1';
BEGIN;
INSERT INTO registro_unificado(id,empresa_id,codigo,fecha,familia,instancia_id,flujo_version_id,concepto,contraparte,documento_tipo,moneda,importe_neto,iva,importe_total,importe_liquido,accion_cierre_id,huella_cierre) VALUES ('dddddddd-0000-0000-0000-0000000000f3','77777777-0000-0000-0000-000000000007','R-F3',current_date,'costo','cccccccc-0000-0000-0000-0000000000f3',(SELECT id FROM flujo_version WHERE empresa_id='77777777-0000-0000-0000-000000000007'),'c','c','Factura','BOB',100,13,113,113,(SELECT id FROM accion WHERE empresa_id='77777777-0000-0000-0000-000000000007' ORDER BY secuencia LIMIT 1),repeat('0',64));
INSERT INTO registro_linea(registro_id,empresa_id,linea,cuenta,debe,haber) VALUES ('dddddddd-0000-0000-0000-0000000000f3','77777777-0000-0000-0000-000000000007',1,'Gastos',100,0),('dddddddd-0000-0000-0000-0000000000f3','77777777-0000-0000-0000-000000000007',2,'Crédito fiscal IVA',13,0),('dddddddd-0000-0000-0000-0000000000f3','77777777-0000-0000-0000-000000000007',3,'Bancos',0,113);
COMMIT;
BEGIN;
INSERT INTO registro_unificado(id,empresa_id,codigo,fecha,familia,instancia_id,flujo_version_id,concepto,contraparte,documento_tipo,moneda,importe_neto,iva,importe_total,importe_liquido,accion_cierre_id,huella_cierre) VALUES ('dddddddd-0000-0000-0000-0000000000f4','77777777-0000-0000-0000-000000000007','R-F4',current_date,'costo','cccccccc-0000-0000-0000-0000000000f4',(SELECT id FROM flujo_version WHERE empresa_id='77777777-0000-0000-0000-000000000007'),'c','c','Factura','BOB',100,13,113,113,(SELECT id FROM accion WHERE empresa_id='77777777-0000-0000-0000-000000000007' ORDER BY secuencia LIMIT 1),repeat('0',64));
INSERT INTO registro_linea(registro_id,empresa_id,linea,cuenta,debe,haber) VALUES ('dddddddd-0000-0000-0000-0000000000f4','77777777-0000-0000-0000-000000000007',1,'Gastos',100,0),('dddddddd-0000-0000-0000-0000000000f4','77777777-0000-0000-0000-000000000007',2,'Crédito fiscal IVA',13,0),('dddddddd-0000-0000-0000-0000000000f4','77777777-0000-0000-0000-000000000007',3,'Bancos',0,113);
COMMIT;
\echo T140 lote con la huella equivocada (esperado: error de CHECK)
INSERT INTO lote_exportacion(id,empresa_id,codigo,formato,desde,hasta,registros,lineas,total_debe,total_haber,contenido,sha256,nombre_archivo,creado_por) VALUES ('eeeeeeee-0000-0000-0000-0000000000f1','77777777-0000-0000-0000-000000000007','L-F1','csv_neutro_v1',current_date,current_date,1,3,113,113,'x'::bytea,repeat('0',64),'L-F1.csv','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
BEGIN;
INSERT INTO lote_exportacion(id,empresa_id,codigo,formato,desde,hasta,registros,lineas,total_debe,total_haber,contenido,sha256,nombre_archivo,creado_por) VALUES ('eeeeeeee-0000-0000-0000-0000000000f1','77777777-0000-0000-0000-000000000007','L-F1','csv_neutro_v1',current_date,current_date,1,3,113,113,'x'::bytea,encode(sha256('x'::bytea),'hex'),'L-F1.csv','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
INSERT INTO lote_registro(lote_id,registro_id,empresa_id) VALUES ('eeeeeeee-0000-0000-0000-0000000000f1','dddddddd-0000-0000-0000-0000000000f1','77777777-0000-0000-0000-000000000007');
UPDATE registro_unificado SET estado='exportado' WHERE id='dddddddd-0000-0000-0000-0000000000f1';
COMMIT;
SELECT 'T141 lote generado con su registro exportado (esperado generado exportado): '||(SELECT estado FROM lote_exportacion WHERE id='eeeeeeee-0000-0000-0000-0000000000f1')||' '||(SELECT estado FROM registro_unificado WHERE id='dddddddd-0000-0000-0000-0000000000f1');
\echo T142 agregar un registro a un lote en otra transaccion (esperado: error solo al crearlo)
INSERT INTO lote_registro(lote_id,registro_id,empresa_id) VALUES ('eeeeeeee-0000-0000-0000-0000000000f1','dddddddd-0000-0000-0000-0000000000f3','77777777-0000-0000-0000-000000000007');
\echo T143 cambiar el contenido de un lote (esperado: error solo cerrar)
UPDATE lote_exportacion SET contenido='y'::bytea WHERE id='eeeeeeee-0000-0000-0000-0000000000f1';
\echo T144 marcar importado sin referencia de destino (esperado: error de CHECK)
UPDATE lote_exportacion SET estado='importado',cerrado_por='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',cerrado_en=now(),fundamento_cierre='Cierre de prueba del lote' WHERE id='eeeeeeee-0000-0000-0000-0000000000f1';
UPDATE lote_exportacion SET estado='importado',cerrado_por='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',cerrado_en=now(),fundamento_cierre='Cierre de prueba del lote',referencia_destino='ASIENTO-1' WHERE id='eeeeeeee-0000-0000-0000-0000000000f1';
UPDATE registro_unificado SET estado='contabilizado' WHERE id='dddddddd-0000-0000-0000-0000000000f1';
SELECT 'T145 lote importado y registro contabilizado (esperado importado contabilizado): '||(SELECT estado FROM lote_exportacion WHERE id='eeeeeeee-0000-0000-0000-0000000000f1')||' '||(SELECT estado FROM registro_unificado WHERE id='dddddddd-0000-0000-0000-0000000000f1');
\echo T146 anular un lote importado (esperado: error)
UPDATE lote_exportacion SET estado='anulado' WHERE id='eeeeeeee-0000-0000-0000-0000000000f1';
\echo T147 borrar un lote (esperado: error)
DELETE FROM lote_exportacion WHERE id='eeeeeeee-0000-0000-0000-0000000000f1';
\echo T148 quitar un registro de un lote (esperado: error)
DELETE FROM lote_registro WHERE lote_id='eeeeeeee-0000-0000-0000-0000000000f1';
BEGIN;
INSERT INTO lote_exportacion(id,empresa_id,codigo,formato,desde,hasta,registros,lineas,total_debe,total_haber,contenido,sha256,nombre_archivo,creado_por) VALUES ('eeeeeeee-0000-0000-0000-0000000000f2','77777777-0000-0000-0000-000000000007','L-F2','csv_neutro_v1',current_date,current_date,1,3,113,113,'x'::bytea,encode(sha256('x'::bytea),'hex'),'L-F2.csv','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
INSERT INTO lote_registro(lote_id,registro_id,empresa_id) VALUES ('eeeeeeee-0000-0000-0000-0000000000f2','dddddddd-0000-0000-0000-0000000000f3','77777777-0000-0000-0000-000000000007');
UPDATE registro_unificado SET estado='exportado' WHERE id='dddddddd-0000-0000-0000-0000000000f3';
COMMIT;
UPDATE lote_exportacion SET estado='anulado',cerrado_por='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',cerrado_en=now(),fundamento_cierre='Cierre de prueba del lote' WHERE id='eeeeeeee-0000-0000-0000-0000000000f2';
UPDATE registro_unificado SET estado='listo' WHERE id='dddddddd-0000-0000-0000-0000000000f3';
SELECT 'T149 lote anulado y registro de vuelta a listo (esperado anulado listo): '||(SELECT estado FROM lote_exportacion WHERE id='eeeeeeee-0000-0000-0000-0000000000f2')||' '||(SELECT estado FROM registro_unificado WHERE id='dddddddd-0000-0000-0000-0000000000f3');
BEGIN;
INSERT INTO lote_exportacion(id,empresa_id,codigo,formato,desde,hasta,registros,lineas,total_debe,total_haber,contenido,sha256,nombre_archivo,creado_por) VALUES ('eeeeeeee-0000-0000-0000-0000000000f3','77777777-0000-0000-0000-000000000007','L-F3','csv_neutro_v1',current_date,current_date,1,3,113,113,'x'::bytea,encode(sha256('x'::bytea),'hex'),'L-F3.csv','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
INSERT INTO lote_registro(lote_id,registro_id,empresa_id) VALUES ('eeeeeeee-0000-0000-0000-0000000000f3','dddddddd-0000-0000-0000-0000000000f4','77777777-0000-0000-0000-000000000007');
UPDATE registro_unificado SET estado='exportado' WHERE id='dddddddd-0000-0000-0000-0000000000f4';
COMMIT;
\echo T150 volver a listo con el lote sin anular (esperado: error)
UPDATE registro_unificado SET estado='listo' WHERE id='dddddddd-0000-0000-0000-0000000000f4';
\echo T151 lote que declara mas registros de los que lleva (esperado: error no coincide)
BEGIN;
INSERT INTO lote_exportacion(id,empresa_id,codigo,formato,desde,hasta,registros,lineas,total_debe,total_haber,contenido,sha256,nombre_archivo,creado_por) VALUES ('eeeeeeee-0000-0000-0000-0000000000f4','77777777-0000-0000-0000-000000000007','L-F4','csv_neutro_v1',current_date,current_date,2,3,113,113,'x'::bytea,encode(sha256('x'::bytea),'hex'),'L-F4.csv','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
INSERT INTO lote_registro(lote_id,registro_id,empresa_id) VALUES ('eeeeeeee-0000-0000-0000-0000000000f4','dddddddd-0000-0000-0000-0000000000f3','77777777-0000-0000-0000-000000000007');
UPDATE registro_unificado SET estado='exportado' WHERE id='dddddddd-0000-0000-0000-0000000000f3';
COMMIT;
INSERT INTO cuenta_correspondencia(empresa_id,cuenta_sugerida,cuenta_destino,actualizado_por) VALUES ('77777777-0000-0000-0000-000000000007','Bancos','1.1.1.01','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
SELECT 'T152 alta de una correspondencia de cuentas (esperado 1): '||count(*) FROM cuenta_correspondencia;
\echo T153 cuenta de destino con formula (esperado: error de CHECK)
INSERT INTO cuenta_correspondencia(empresa_id,cuenta_sugerida,cuenta_destino,actualizado_por) VALUES ('77777777-0000-0000-0000-000000000007','Gastos','=1+1','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
SET app.empresa_id='11111111-1111-1111-1111-111111111111';
SELECT 'T154 la empresa 1 no ve lotes, composicion ni correspondencias de la 7 (esperado 0 0 0): '||(SELECT count(*) FROM lote_exportacion)||' '||(SELECT count(*) FROM lote_registro)||' '||(SELECT count(*) FROM cuenta_correspondencia);
\echo T155 insertar desde la empresa 1 un lote de la 7 (esperado: error de RLS)
INSERT INTO lote_exportacion(id,empresa_id,codigo,formato,desde,hasta,registros,lineas,total_debe,total_haber,contenido,sha256,nombre_archivo,creado_por) VALUES ('eeeeeeee-0000-0000-0000-0000000000f5','77777777-0000-0000-0000-000000000007','L-F5','csv_neutro_v1',current_date,current_date,1,3,113,113,'x'::bytea,encode(sha256('x'::bytea),'hex'),'L-F5.csv','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
SELECT 'T156 el primer correlativo de lote de la empresa 1 (esperado 1): '||siguiente_correlativo('lote');
SELECT 'T157 las 3 tablas nuevas tienen RLS forzada (esperado 3): '||count(*) FROM pg_class WHERE relname IN ('lote_exportacion','lote_registro','cuenta_correspondencia') AND relrowsecurity AND relforcerowsecurity;
SET app.empresa_id='77777777-0000-0000-0000-000000000007';
\echo T158 lote creado por quien no es miembro de la empresa (esperado: error de clave foranea)
INSERT INTO lote_exportacion(id,empresa_id,codigo,formato,desde,hasta,registros,lineas,total_debe,total_haber,contenido,sha256,nombre_archivo,creado_por) VALUES ('eeeeeeee-0000-0000-0000-0000000000f6','77777777-0000-0000-0000-000000000007','L-F6','csv_neutro_v1',current_date,current_date,1,3,113,113,'x'::bytea,encode(sha256('x'::bytea),'hex'),'L-F6.csv','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
RESET ROLE;
-- El RLS de cupo_tasa se ejerce aunque «app» tenga privilegios: se conceden solo para esta prueba.
GRANT SELECT, INSERT ON cupo_tasa TO app;
SET ROLE app;
SELECT 'T159 con privilegios app sigue viendo 0 filas de cupo_tasa (esperado 0): '||count(*) FROM cupo_tasa;
\echo T159 INSERT directo de app en cupo_tasa con privilegios (esperado: error de RLS)
INSERT INTO cupo_tasa(ambito,clave,ventana_inicio,cuenta) VALUES ('usuario','eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',now(),1);
RESET ROLE;
REVOKE ALL ON cupo_tasa FROM app;
