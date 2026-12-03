# Cierre de la fase 2: motor y bitácora

Criterio de salida: los siete flujos del catálogo se ejecutan de extremo a extremo por API. Se cumple en el CI (`flujos.integracion.test.ts`, en cada PR) y se comprobó en staging.

## 1. Qué se construyó

| Bloque | Resultado |
| --- | --- |
| 7 | Migración 0003: el rol `gc_definidor` (NOLOGIN) es dueño de `usuario_por_sub`. `enTransaccionDeEmpresa` es la única puerta para fijar la empresa |
| 8 | `packages/motor`: motor de flujos puro, sin E/S |
| 9 | `packages/paquete-bo`: impuestos, reglas, 7 plantillas y semillas `db/semillas/0001_bolivia.sql` (solo prueba y staging; los parámetros CG van con `verificado=false`) |
| 10 | Migración 0004: bitácora encadenada en la base, `verificar_cadena()` y `db/verificar_cadena.sh`, claves foráneas compuestas, inmutabilidad del diseño publicado y de la instancia, correlativos, idempotencia, parámetro más estricto, `search_path` fijo y `REVOKE TEMPORARY` |
| 11 | API de diseño de flujos y parámetros; escrituras solo con el rol «Administrador de la empresa» vigente |
| 12 | API de ejecución y registro: decisiones con TOTP, correcciones, instantánea al iniciar y fila de `registro_unificado` al completar |
| 13 | `POST /v1/integridad/verificaciones` y los siete flujos de punta a punta en el CI |
| 14 | Guiones de alta de empresas e invitación de personas (`infra/gcp/`, `db/admin/`) y `probar-flujos-staging.sh` |
| 15 | Esta documentación |

Reglas de la API que conviene recordar:

- Decidir exige un TOTP de 12 horas o menos.
- La corrección solo toca el dato de la regla bloqueada.
- `fechaDocumento` no puede ser futura.
- Un parámetro personalizable toma el más estricto entre su valor a la fecha del documento y el de hoy.
- La bitácora guarda una instantánea al iniciar la instancia.
- `Instancia.datos` está expuesto.

La prueba RLS (`db/pruebas/aislamiento_y_parametros.sql`) tiene ahora 109 comprobaciones, una por línea de `aislamiento_y_parametros.esperado`; `verificar_aislamiento.sh` agrega `verificar_cadena.sh` sobre dos empresas y la concurrencia de 8 sesiones.

## 2. Evidencia de staging (2026-12-02 y 2026-12-03)

- **Migraciones aplicadas** (primeros 12 caracteres de la huella SHA-256): 0001 `34386b019599`, 0002 `ad356c9de74f`, 0003 `a031de5bd66a`, 0004 `00e1ba4f4e7d`.
- **Semillas de Bolivia:** 7 definiciones, 7 valores, 12 controles y 7 plantillas. La segunda corrida no insertó nada.
- **`REVOKE TEMPORARY`:** ni `public` ni `app` pueden crear tablas temporales.
- **`probar-flujos-staging.sh`** con TOTP real de Identity Platform, sobre la empresa de prueba `PRUEBA-0000002` (7 flujos y 5 reglas):
  - Compras de 18.500 Bs completada, con 16 acciones.
  - 403 al solicitante y al aprobador sin TOTP.
  - TOTP retirado al final.
  - `verificar_cadena.sh`: `integra=t acciones=16`.
  - Registro R-0001: neto 16.095,00, IVA 2.405,00 y huella de cierre coincidente.
- **Despliegues:** cada despliegue de `main` corrió `prueba-identidad` con 4 de 4 comprobaciones.

## 3. Decisiones de Andrés

Las catorce del plan de la fase 2 (sección 4, documento fuera del repositorio), todas en su opción a, más dos:

1. Invitación de personas por guion del repositorio, sin ruta de administración en la API.
2. TOTP exigido para decidir desde la fase 2, con una persona de prueba aparte en staging.
3. Parámetros CG y plantillas como semillas fuera de las migraciones, solo para prueba y staging, con `verificado=false`.
4. `registro_unificado` se crea en la fase 2; el asiento, la traza y la exportación quedan para la fase 4.
5. Evidencias como metadatos dentro de la acción encadenada; archivos y tabla `evidencia` en la fase 5.
6. Presupuesto y contraparte como dato declarado por el solicitante y anotado como «declarado».
7. «Pago sin bancarización» y «sin evidencia» son errores que impiden publicar el diseño.
8. Una matriz sin regla para el importe bloquea la instancia.
9. Quien diseña y fija parámetros tiene el rol reservado «Administrador de la empresa».
10. Matriz y roles por guion en la fase 2; su API en la fase 3.
11. Integración en el CI en cada PR, más una corrida en staging al cierre.
12. Normas sin edición ni artículo en `Referencia/` se citan `Norma:por confirmar, por confirmar`.
13. Solo el solicitante corrige una instancia bloqueada.
14. «Entrega del fondo» en Gastos y rendiciones no se marca como pago; se anota para un profesional.
15. Un parámetro propio rige desde hoy o desde una fecha posterior, nunca con vigencia retroactiva (decisión del 2026-12-02).
16. Plan maestro aprobado en su conjunto (decisión del 2026-12-03).

## 4. Lo que no se construyó, y por qué

- **Agentes de IA:** fase 6. Solo quedan el puerto `EvaluadorAgente`, `SIN_AGENTE` y `limiteEfectivoAgente`. Gastos (hasta 2.000 Bs) y Venta (hasta 10.000 Bs) escalan siempre a una persona.
- **Cliente web, apertura de la API, App Check y límites de tasa:** fase 3. La API es privada.
- **API de matriz, roles y membresías, y bandeja `GET /instancias`:** fase 3 (decisión 10).
- **`registro_linea`, `/registros`, traza y exportación:** fase 4 (decisión 4).
- **Validación ante el SIN, archivos de evidencia y conservación:** fase 5.
- **Anclaje externo de la última huella:** requiere un servicio externo; es un refuerzo de producción.
- **Caché:** hay una sola instancia y los datos de control nunca se guardan en caché.
- **Particionamiento de `accion`, Cloud SQL y conceptos de planilla:** fase 7 y posteriores.
- **Flujos pendientes de modelar y maestro de contrapartes o presupuesto:** decisión 6.

## 5. Huecos que quedan, con dueño

| Hueco | Dueño y momento |
| --- | --- |
| Conservación de registros: `docs/02` dice 8 años, la particularización dice 8 para períodos anteriores a la Ley 1733 y un mínimo de 6 para los nuevos | Profesional local, fase 5 |
| Normas «por confirmar» (RND 102100000011, DS 27874, Ley 843) | Profesional local, fase 5 |
| Redondeo de impuestos sin fuente (marcado CG) e IT bajo la Ley 1733 | Profesional local |
| Los cambios de diseño, parámetros, membresías y roles no entran a la bitácora | Decisión de Andrés |
| Ancla externa de la última huella | Producción |
| Zona horaria por empresa (hoy America/La_Paz para Bolivia) | Fase 8 |
| Segregación entre pasos: una misma persona puede aprobar en los pasos 4 y 12 de Compras y además pagar | Decisión de Andrés, fase 3 |
| Excepción CVE-2026-137199 (cross-spawn 7.0.6, solo desarrollo), que vence el 2026-12-12: subir cross-spawn a 7.1.0, instalable desde el 2026-12-05 | Claude, antes del 2026-12-12 |
| `tope_agente` de 10.000: es solo política del prototipo | Fase 6 |
| `regla_autoridad` no impide tramos superpuestos (el motor bloquea si la matriz es ambigua) | Fase 3, con la API de matriz |
| Nombres de campo de ISO 21378, no consultados | Fase 4 |
