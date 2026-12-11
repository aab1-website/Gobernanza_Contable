# Modelo de datos y trazabilidad

El esquema completo está en `db/schema.sql`. Este documento explica la tabla unificada y cómo se rastrea cada fila hasta cada acción individual.

## 1. Tres grupos de tablas

| Grupo | Ámbito | Tablas | Responde a |
| --- | --- | --- | --- |
| Gobernanza global | Plataforma | `parametro_def`, `parametro_pais`, `plantilla_flujo`, `control_obligatorio` | ¿Qué es común a todas las empresas? |
| Tenencia | Plataforma y empresa | `empresa`, `usuario`, `membresia`, `rol`, `usuario_rol` | ¿Quién pertenece a qué empresa y con qué rol? |
| Diseño | Empresa | `parametro_empresa`, `flujo`, `flujo_version`, `paso`, `regla_autoridad` | ¿Cómo debe hacerse en esta empresa? |
| Borde | Plataforma | `cupo_tasa` (contador técnico de los límites de tasa, sin datos de negocio; RLS `FORCE` y una política solo para `gc_definidor`, y solo `consumir_cupos` llega a ella) | ¿Cuántas solicitudes lleva cada persona, empresa y decisión en el último minuto? |
| Ejecución | Empresa | `instancia`, `accion`, `evidencia` | ¿Qué se hizo, quién, cuándo, por qué y con qué respaldo? |
| Salida contable | Empresa | `registro_unificado`, `registro_linea` | ¿Qué debe llegar al libro mayor? |

## 2. Parámetros en dos niveles

| Tabla | Contenido | Ejemplo |
| --- | --- | --- |
| `parametro_def` | Catálogo: qué parámetros existen, si una empresa puede ajustarlos y en qué sentido | `umbral_bancarizacion`, personalizable, `menor_o_igual` |
| `parametro_pais` | Valor global por país, con vigencia y base normativa | Bolivia, Bs 50.000, DS 27874 |
| `parametro_empresa` | Valor propio de una empresa, con vigencia y quién lo definió | Bs 20.000 |

La función `parametro_vigente(clave, fecha)` devuelve el más estricto entre el valor propio de la empresa activa y el global de su país en esa fecha (migración 0004; antes devolvía el propio aunque un global posterior fuera más estricto). Un parámetro propio rige desde hoy o desde una fecha posterior: la API rechaza una vigencia retroactiva con 422 (`rutas/parametros.ts`); la base no lo impone (decisión de Andrés, 2026-12-02). En la ejecución, un parámetro personalizable toma el más estricto entre su valor a la fecha del documento y el de hoy.

Un disparador (`parametro_empresa_control`, cuya función `parametro_empresa_valido` ahora comprueba `personalizable` antes de convertir a número) rechaza dos cosas: fijar un parámetro que no es personalizable y fijar un valor menos estricto que el global. Así, una empresa puede bajar su límite de pagos en efectivo de Bs 50.000 a Bs 20.000, o alargar su conservación de 8 a 10 años, pero no al revés, y no puede tocar la alícuota del IVA.

Parámetros previstos para Bolivia:

| Clave | Personalizable | Sentido |
| --- | --- | --- |
| Alícuota de IVA, régimen de IVA, IT, retenciones | No | — |
| Umbral de bancarización | Sí | Menor o igual |
| Conservación de registros | Sí | Mayor o igual |
| Tope de autonomía de agentes de IA | Sí | Menor o igual |

Las plantillas de flujo son globales; cada empresa trabaja sobre su copia (`flujo.plantilla_id` conserva el origen) y la versiona por su cuenta.

## 3. Tabla unificada de costos e ingresos

Una fila por operación concluida. Costos e ingresos comparten estructura; se distinguen por `familia`. En la fase 2 `registro_unificado` ya se crea al completarse la instancia, con su correlativo (R-0001) y la `huella_cierre`; `registro_linea` (asiento propuesto), la traza y la exportación quedan para la fase 4.

| Campo | Contenido | Origen |
| --- | --- | --- |
| `codigo` | Identificador legible, p. ej. R-0001 | Correlativo por empresa |
| `fecha` | Fecha del registro | Paso de Registro |
| `familia` | `costo` o `ingreso` | Flujo |
| `instancia_id` | Instancia que lo originó (única) | Motor |
| `flujo_version_id` | Versión exacta del flujo aplicada | Motor |
| `concepto` | Naturaleza de la operación | Configuración del paso de Registro |
| `contraparte`, `contraparte_nit` | Proveedor, cliente o beneficiario | Datos de la instancia |
| `documento_tipo`, `documento_numero`, `codigo_autorizacion` | Documento fuente y su autorización ante el SIN | Paso manual y validación automática |
| `moneda`, `tipo_cambio` | Moneda de la transacción | Datos de la instancia |
| `importe_neto`, `iva`, `importe_total` | Base, impuesto y total | Regla de cálculo de impuestos |
| `retencion_iue`, `retencion_it` | Retenciones en compras sin factura | Regla de cálculo de impuestos |
| `it` | Impuesto a las transacciones en ingresos | Regla de cálculo de impuestos |
| `importe_liquido` | Total menos retenciones | Regla de cálculo de impuestos |
| `estado` | `listo`, `exportado`, `contabilizado` o `revertido` | Exportación |
| `accion_cierre_id`, `huella_cierre` | Última acción del flujo y su huella | Bitácora |

`registro_linea` guarda el asiento propuesto: una línea por movimiento, con cuenta sugerida y un importe al debe o al haber. El sistema contable puede reasignar la cuenta; el respaldo no cambia.

### Cálculo según el paquete de Bolivia

| Caso | Neto | IVA | Retenciones | Líquido |
| --- | --- | --- | --- | --- |
| Costo con factura, IVA incluido (vigente) | Total − 13 % del total | 13 % del total | — | Total |
| Costo con factura, IVA separado (Ley 1733) | Total ÷ 1,13 | Total − neto | — | Total |
| Costo sin factura | Total | — | IUE e IT sobre el total | Total − retenciones |
| Ingreso con IVA | Como el costo con factura | Débito fiscal | — | Total |
| Planilla, donativo, intereses | Total | — | — | Total |

Las tasas de retención y el tratamiento del IT bajo la Ley 1733 están marcados «por confirmar» en el paquete de país. La regla de redondeo («mitad hacia arriba») no tiene fuente y está marcada CG.

## 4. Trazabilidad: de la fila a la acción

```mermaid
flowchart RL
  L[registro_linea: asiento propuesto] --> R[registro_unificado]
  R -->|instancia_id| I[instancia]
  R -->|flujo_version_id| V[flujo_version y sus pasos]
  I --> A[accion 1..n]
  A --> E[evidencia con huella del archivo]
  A -->|paso_id| P[paso: tipo, rol, norma, criterios]
```

Desde cualquier línea del libro mayor se llega, con el `registro_id`, a:

1. La instancia y la versión exacta del flujo que se aplicó.
2. Todas las acciones en orden: actor (persona, sistema o agente), rol, resultado, fundamento, norma y fecha.
3. Las evidencias de cada acción. En la fase 2 son metadatos (tipo, nombre y SHA-256) dentro de la acción encadenada; los archivos y la tabla `evidencia` llegan en la fase 5.

## 5. Bitácora encadenada

Cada acción guarda `huella_previa` (la huella de la acción anterior de la misma empresa) y `huella`:

```
huella = SHA-256( huella_previa || contenido canónico de la acción )
```

El contenido canónico (`accion_contenido_canonico`, migración 0004) es un arreglo JSON de orden fijo: `empresa_id`, `secuencia`, `instancia_id`, `paso_id`, `paso_nombre`, `actor_tipo`, `usuario_id`, `rol_nombre`, `agente_modelo`, `resultado`, `fundamento`, `norma`, `datos` y la fecha en UTC con microsegundos. Cambiarlo invalida toda huella anterior. La primera acción de una empresa usa 64 ceros como huella previa. La base, no el cliente, asigna `secuencia`, `huella_previa`, hora y `huella`: un candado consultivo por empresa serializa las inserciones y exige READ COMMITTED. `verificar_cadena()` recorre la cadena de la empresa activa y devuelve si es íntegra, cuántas acciones tiene y la primera secuencia alterada; `db/verificar_cadena.sh` la ejecuta desde la línea de comandos.

Consecuencias:

- Alterar, borrar o reordenar una acción invalida todas las huellas posteriores.
- La `huella_cierre` de un registro compromete toda la historia previa de la empresa hasta ese punto.
- La verificación es un recorrido lineal que puede ejecutar un auditor sin acceso de escritura.

Refuerzo recomendado para producción, aún no construido: publicar periódicamente la última huella fuera del sistema (correo certificado, sello de tiempo o un tercero). La asignación de `secuencia` serializada por empresa ya está en la base. 
### Cambios de gobernanza en la misma cadena

Desde la fase 3 (migración 0005, decisión de Andrés del 2026-12-03) los cambios de gobernanza también entran a la cadena de la empresa, de modo que `verificar_cadena()` los cubre junto con las acciones de las instancias. Son acciones **sin instancia**:

- `accion.instancia_id` admite nulo, con la restricción `accion_instancia_o_cambio_ck`: sin instancia, la acción no tiene paso, su actor es una persona o el sistema (nunca un agente) y `datos` lleva la clave `objeto`.
- Registran cambios de diseño (flujos y versiones publicadas, con la huella del diseño), de parámetros, de matriz, de roles y de membresías. Las escrituras de la API dejan la acción en la misma transacción; una escritura rechazada no deja acción. Los guiones de `db/admin` registran «Alta por guion» con actor `sistema`, solo si hubo un cambio real; el formato de `datos` de esas acciones difiere del de la API y la pantalla de cambios admite ambos.
- `GET /v1/cambios` las lista por cursor sin exponer correos ni `sub`; el panel muestra los últimos 20.
- El índice parcial `accion_cambios_idx` las ubica por empresa y secuencia.
- **No cambian las huellas existentes:** `accion_contenido_canonico` no se tocó, y un `instancia_id` nulo entra como `null` en el arreglo.
- **Son permanentes.** Como toda acción, son inmutables: una migración posterior puede dejar de admitir acciones nuevas sin instancia, pero no quitar las ya escritas.

## 5-bis. Matriz de autoridad sin superposición

La matriz (`regla_autoridad`) asigna a cada tramo de importe, por familia, la regla que decide. Desde la migración 0005 no admite tramos superpuestos:

- Un `CHECK` exige `vigente_hasta >= vigente_desde`.
- El disparador `regla_autoridad_sin_superposicion` (`plpgsql`, `search_path` fijo) toma un candado consultivo por empresa y familia y rechaza una fila cuyo tramo `[desde, hasta)` se cruce con otro de la misma empresa y familia **y** cuya vigencia `[vigente_desde, vigente_hasta)` también se cruce. El mismo tramo en la otra familia, o con la vigencia anterior cerrada, o en otra empresa, no cuenta como superposición. No usa extensiones (se descartó `btree_gist`).
- La API (`PUT /v1/matriz/{familia}`) responde 422 «Los tramos de la matriz se superponen.» y, para un vacío, devuelve un aviso («Desde Bs A en adelante no hay regla: …»). Un vacío no impide guardar, porque una instancia cuyo importe no tiene regla ya se bloquea (decisión 8 de la fase 2).
- El motor conserva `matriz_ambigua` como segunda barrera.
- Los guiones de alta ya comprobaban las superposiciones.

## 6. Entrega al sistema contable

El lote de exportación contiene una línea por movimiento con: registro, línea, fecha, cuenta, debe, haber, moneda, familia, flujo de origen, versión, instancia, documento, contraparte y huella de cierre.

La estructura está orientada a los módulos de ISO 21378:2019 (Libro Mayor, cláusula 4.5, con su tabla de origen) e ISO 5405:2024 para planillas. **Los nombres de campo definitivos deben tomarse del texto de la norma**, que no fue consultado; solo se dispuso de su índice. Mientras no se defina el sistema contable de destino, el formato es CSV con separador punto y coma.

## 7. Correspondencia con las normas de referencia

| Elemento del modelo | Norma |
| --- | --- |
| `paso.norma` en cada paso | Compendio normativo: cita «Norma:edición, cláusula» |
| `regla_autoridad` | COSO, principio 3; ISO 37001:2025, 5.3.3 |
| Segregación solicitante/aprobador, y de ambos frente al pago | COSO, principio 10; ISO 37001:2025, 8.3; ISO/IEC 27001 A.5.3 |
| Cambios de gobernanza en la cadena | ISO/IEC 27001 A.8.15 |
| El administrador no cambia sus propios roles | ISO/IEC 27001 A.5.3 y A.5.18 |
| `accion` inmutable y encadenada | COSO, principio 11; ISO/IEC 27001 A.8.15; ISO 15489-1, 5.2.2 |
| `evidencia.conservar_hasta` | ISO 15489-1, 8.5; Ley 2492, art. 59 |
| Identificador único de la cadena | ISO 9001, 8.5.2 |
| `parametro_pais` con vigencia | Ley 843; Ley 1733; DS 27874 |
| `parametro_empresa` solo más estricto | COSO, principio 12; ISO 37301:2021, 8.2 |
| Aislamiento entre empresas | ISO/IEC 27001 A.5.15 y A.8.3 |
