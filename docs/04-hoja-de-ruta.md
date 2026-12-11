# Hoja de ruta

Las fases están ordenadas por dependencia. No llevan fechas: dependen de la aprobación del plan y del equipo que se asigne.

| Fase | Resultado | Criterio de salida |
| --- | --- | --- |
| 0. Diseño (terminada) | Plan maestro multiempresa, esquema probado, contrato de API, catálogo de flujos, prototipo y guion del proyecto de Google Cloud | Proyecto de Google Cloud creado y plan aprobado |
| 1. Cimientos (terminada) | Repositorio con estándar DevSecOps, canalización, Terraform, VM con PostgreSQL y respaldo diario, primera migración, identidad | Prueba de aislamiento RLS en verde en la canalización; despliegue automático a Cloud Run; restauración de un respaldo comprobada |
| 2. Motor y bitácora (terminada) | Motor de flujos como paquete puro, bitácora encadenada, verificación de integridad | Los siete flujos del catálogo se ejecutan de extremo a extremo por API |
| 3. Diseñador y ejecución (terminada) | Pantallas de diseño, matriz de autoridad y bandeja de ejecución sobre la API | Un usuario diseña, publica y ejecuta un flujo sin intervención técnica |
| 4. Tabla unificada (siguiente) | Registro, asiento propuesto, trazabilidad y exportación | Un lote exportado se importa en el sistema contable elegido |
| 5. Bolivia en producción | Validación de facturas ante el SIN, paquete de país con vigencias, evidencias con conservación | Revisión de un contador y un abogado bolivianos sobre el paquete |
| 6. Agentes de IA | Decisiones con agente, con salida estructurada y límites | Evaluación sobre casos históricos: el agente no aprueba ningún caso que una persona rechazó |
| 7. Salida del nivel gratuito | Cloud SQL con respaldo gestionado | Antes de cargar datos reales de la primera empresa |
| 8. Otros países | Paquetes de país según el orden del documento de particularización | Un segundo país operando sin cambios en el núcleo |

## Fases terminadas

- **Fase 0:** proyecto de Google Cloud creado el 2026-11-20 y plan aprobado por Andrés, bloque por bloque y en su conjunto el 2026-12-03.
- **Fase 1:** prueba RLS en verde en el CI, despliegue automático a `staging`, respaldo cifrado diario con restauración comprobada e Identity Platform.
- **Fase 2:** los siete flujos del catálogo se ejecutan de extremo a extremo por API. La prueba corre en el CI (`flujos.integracion.test.ts`) y se repitió en staging con TOTP real de Identity Platform: Compras de 18.500 Bs completada con 16 acciones, cadena íntegra y registro R-0001 con huella de cierre coincidente. Detalle en `06-cierre-fase-2.md`.
- **Fase 3:** una persona diseña, publica y ejecuta un flujo en el cliente web de staging (`https://gobernanza-contable.web.app`), sin comandos ni SQL. El recorrido de los 8 pasos del criterio se repite en el CI (`prueba-e2e`) y se corrió en staging el 2026-12-11 con identidad real y TOTP real: 1 prueba aprobada, instancias completadas con sus registros y cadena íntegra. Quedan pendientes con dueño (la sesión con una persona no técnica, App Check en `exigir`, entre otros); detalle en `07-cierre-fase-3.md`.

## Riesgos que conviene resolver temprano

- **Base de datos en una sola VM gratuita.** Sin respaldo gestionado ni alta disponibilidad. Aceptable para desarrollo y demostraciones; no para el respaldo contable real de una empresa.
- **Cuota gratuita compartida entre empresas.** Una empresa muy activa puede agotar la cuota de todas; por eso hay límite de tasa por empresa (construido en la fase 3).
- **API pública.** Desde la fase 3 el servicio `api` admite `allUsers`; el cómputo queda acotado por `max-instances=2` y el presupuesto de 1 USD solo avisa. Se cierra con `api_publica=false` (ver `05-gcp-nivel-gratuito.md`).
- **Fecha del IVA sobre precio neto.** La Ley 1733 rige desde el mes siguiente a su decreto reglamentario. El paquete de país debe soportar ambos cálculos por fecha desde la fase 2.
- **Validación ante el SIN.** El mecanismo y sus credenciales por empresa no están investigados. Es el principal desconocido técnico de la fase 5.
- **Parámetros por confirmar.** Umbral de bancarización, retenciones en compras sin factura, tratamiento del IT y tope de donativos provienen de conocimiento general.
- **Formato de exportación.** Depende del sistema contable de destino y del texto completo de ISO 21378, aún no adquirido.

## Qué requiere su intervención

Puntos abiertos (los de la fase 0 están resueltos, salvo el cuarto):

1. Indicar el sistema contable de destino (fase 4).
2. ~~Decidir la segregación entre pasos y la bitácora de cambios~~ (resuelto en la fase 3, opción a de ambas; ver `07-cierre-fase-3.md`).
3. Conseguir la validación de un contador y un abogado bolivianos sobre los parámetros por confirmar (fase 5).

Todo lo demás lo puedo preparar y verificar por mi cuenta.
