# Catálogo de flujos estándar — Bolivia

Siete flujos cubren los procedimientos regulares de una empresa privada sin especialización. Todos están cargados en el prototipo y pueden rediseñarse desde la pantalla Diseñador.

Leyenda de tipos: **M** manual, **A** automático, **D** decisión fundamentada, **R** registro.

Las siete plantillas están en `packages/paquete-bo/` y se cargan con `db/semillas/0001_bolivia.sql` (solo prueba y staging). Cada paso cita su norma con el formato `Norma:edición, cláusula`, tomado de `Referencia/`. Donde `Referencia/` no da edición o artículo (RND 102100000011, DS 27874, Ley 843), la cita queda `Norma:por confirmar, por confirmar` hasta que la complete un profesional local (fase 5). La numeración de APQC 8.0 y de ISO 9001:2026 es CG según el compendio. Los pasos de pago se marcan con `configuracion.pago` y ya no por el nombre del paso, como hacía el prototipo.

## Flujos de costos

### 1. Compras a pago

Solicitud, orden, recepción, factura y pago a proveedores. Referencia APQC 4.2 y 9.6.1.

| N.º | Paso | Tipo | Responsable o regla | Evidencia | Norma |
| --- | --- | --- | --- | --- | --- |
| 1 | Solicitud de compra | M | Solicitante | Solicitud de compra | ISO 9001 8.4 |
| 2 | Control presupuestario | A | Presupuesto disponible | — | APQC 9.1 |
| 3 | Verificar proveedor en el maestro | A | Contraparte verificada | — | ISO 37001 8.2 |
| 4 | Aprobación de la compra | D | Matriz de autoridad | — | ISO 37001 5.3.3 |
| 5 | Orden de compra | M | Compras | Orden de compra | ISO 21378 4.9 |
| 6 | Recepción conforme | M | Almacén | Nota de recepción | ISO 21378 4.9 |
| 7 | Registro de factura | M | Contabilidad | Factura del proveedor | ISO 21378 4.9 |
| 8 | Validar documento fiscal | A | Factura válida | — | RND 102100000011 |
| 9 | Conciliación a tres vías | A | Expediente completo | — | COSO 10 |
| 10 | Regla de bancarización | A | Medio bancario sobre el umbral | — | DS 27874 |
| 11 | Calcular impuestos y retenciones | A | Paquete de país | — | Ley 843 |
| 12 | Autorización de pago | D | Agente de IA recomienda; confirma Gerente financiero | — | ISO 37001 8.3 |
| 13 | Pago al proveedor | M | Tesorería | Comprobante de pago | ISO 21378 4.8 |
| 14 | Registro en tabla unificada | R | Gastos o Inventarios / Bancos | — | ISO 21378 4.5 |

### 2. Gastos y rendiciones

Fondos a rendir y gastos menores. Referencia APQC 9.6.2.

Pasos: solicitud de fondo (M) → aprobación del jefe de área (D, persona) → entrega del fondo (M, Tesorería; **no se marca como pago**, igual que el prototipo; decisión D14 a validar por un profesional) → rendición con respaldos (M) → validar documento (A) → calcular impuestos (A) → revisión de la rendición (D, agente con autonomía hasta Bs 2.000; sobre ese importe confirma Contabilidad) → registro (R).

### 3. Planillas

Referencia APQC 9.5 e ISO 5405:2024, 4.4.

Pasos: novedades del mes (M, RRHH) → planilla de sueldos (M, RRHH) → validar número de planilla (A) → verificar expediente (A) → aprobación (D, matriz) → bancarización (A) → pago de sueldos (M, Tesorería) → registro (R).

Los conceptos de la planilla (aportes, aguinaldo, RC-IVA de dependientes) se modelarán como catálogo del paquete de país; el prototipo registra el total.

### 4. Donativos

Flujo propio exigido por ISO 37001:2025, 8.7. El PCF de APQC no tiene un proceso dedicado.

Pasos: solicitud (M) → verificar beneficiario y su exención (A) → declaración de conflicto de interés (M, Jefe de área) → aprobación de gerencia general (D, persona) → bancarización (A) → pago (M, Tesorería) → recibo del beneficiario (M, Contabilidad) → validar recibo (A) → registro (R).

Particularidad boliviana por confirmar: deducible hasta el 10 % de la utilidad imponible, a entidades sin fines de lucro exentas del IUE (Ley 843, art. 18).

### 5. Inversión en activos

Referencia APQC 9.4 y 10.0; ISO 21378, 4.11.

Pasos: solicitud de inversión (M) → control del presupuesto de capital (A) → verificar proveedor (A) → aprobación (D, matriz) → orden de compra (M) → recepción y alta del activo (M, Contabilidad) → registro de factura (M) → validar documento (A) → bancarización (A) → calcular impuestos (A) → pago (M) → registro (R).

## Flujos de ingresos

### 6. Venta a cobro

Referencia APQC 9.2; ISO 21378, 4.6 y 4.7.

Pasos: pedido del cliente (M, Ventas) → verificar cliente (A) → aprobación de crédito (D, agente con autonomía hasta Bs 10.000) → entrega (M, Almacén) → emisión de factura (M, Contabilidad) → validar documento (A) → calcular impuestos (A) → cobro (M, Tesorería) → registro (R).

### 7. Intereses e inversiones financieras

Referencia APQC 9.7.

Pasos: registro del rendimiento (M, Tesorería) → validar número de extracto (A) → verificar expediente (A) → aprobación del gerente financiero (D, persona) → registro (R).

## Reglas automáticas disponibles

| Regla | Qué verifica | Si no se cumple |
| --- | --- | --- |
| Control presupuestario | Importe dentro del presupuesto | Bloquea |
| Verificar contraparte | Alta y datos bancarios vigentes en el maestro | Bloquea |
| Validar documento fiscal | Número de documento; en producción, autorización ante el SIN | Bloquea |
| Verificar expediente completo | Evidencias de los pasos previos | Bloquea |
| Regla de bancarización | Efectivo no permitido desde el umbral | Bloquea |
| Calcular impuestos y retenciones | IVA, IT y retenciones según el paquete de país | — |

Una instancia bloqueada se destraba corrigiendo los datos; la corrección queda en la bitácora con quién la hizo y qué cambió. Solo la hace el solicitante y solo toca el dato de la regla bloqueada. Si la matriz no tiene regla para el importe, la instancia se bloquea (deniega por defecto). En la fase 2 las decisiones de agente escalan siempre a una persona: los agentes llegan en la fase 6.

## Segregación de funciones en el pago y personas mínimas por flujo

Desde la fase 3 (decisión D-a, opción a, de Andrés, 2026-12-03), quien **solicitó** la instancia o **aprobó** una decisión en ella no ejecuta un paso marcado como pago (`configuracion.pago`): la API responde 403 `segregacion_funciones` (COSO, principio 10; ISO 37001:2025, 8.3). Se suma a la regla anterior de que quien solicita no aprueba. Cada persona puede tener varios roles, pero no puede cubrir con ellos esas funciones en una misma instancia.

Las personas distintas que necesita una instancia de cada flujo, como mínimo, son:

| Flujo | Paso de pago | Personas mínimas | Quiénes |
| --- | --- | --- | --- |
| Compras a pago | Pago al proveedor (13) | 3 | Solicitante; quien aprueba (paso 4 por matriz y paso 12, que pueden ser la misma persona); Tesorería |
| Planillas | Pago de sueldos | 3 | Quien inicia (RRHH); quien aprueba por matriz; Tesorería |
| Donativos | Pago del donativo | 3 | Solicitante; quien aprueba (gerencia general); Tesorería |
| Inversión en activos | Pago al proveedor | 3 | Solicitante; quien aprueba por matriz; Tesorería |
| Gastos y rendiciones | Ninguno (la entrega del fondo no se marca como pago; decisión D14, a validar por un profesional) | 2 | Solicitante; quien aprueba |
| Venta a cobro | Ninguno (el cobro no es pago) | 2 | Quien inicia; quien aprueba el crédito |
| Intereses e inversiones financieras | Ninguno | 2 | Tesorería, que registra; gerente financiero, que aprueba |

En los flujos sin paso de pago, las dos personas salen de la regla de que quien solicita no aprueba.

Una empresa con menos personas de las indicadas queda bloqueada en el paso de pago; la interfaz muestra el mensaje de la API. La decisión alternativa (b), que además impedía decidir dos veces en la misma instancia, se descartó: habría exigido al menos cuatro personas y cambiar la plantilla de Compras. La opción (c), con exclusiones configurables por paso en el diseñador, no se construyó. El control depende de que el diseño marque `pago` en el paso manual; no marcarlo lo desactiva para ese paso (riesgo anotado en el PR del motor, con dueño en las pantallas de diseño).

## Validaciones del diseño

El diseñador revisa cada flujo mientras se edita:

- Termina en un paso de Registro.
- Tiene al menos una decisión fundamentada antes del registro (COSO 10).
- El rol que aprueba no es el que solicita (ISO 37001 8.3).
- Toda decisión tiene criterios escritos.
- Un agente con autonomía tiene límite de importe mayor a cero.
- Los flujos de costos con pago (`configuracion.pago`) incluyen la regla de bancarización (DS 27874); es un error que impide publicar, no un aviso.
- Los flujos con IVA incluyen el cálculo de impuestos (Ley 843).
- Al menos un paso exige evidencia documental (ISO 15489-1, 5.2.2).

## Flujos pendientes de modelar

Quedan fuera del prototipo y deberían agregarse antes de producción: alta y cambio de datos bancarios en el maestro de proveedores, notas de crédito y devoluciones, anticipos, préstamos e intereses pagados, castigos y pérdidas, reversión de registros y caja chica.
