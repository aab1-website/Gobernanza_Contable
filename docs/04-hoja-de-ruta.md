# Hoja de ruta

Las fases están ordenadas por dependencia. No llevan fechas: dependen de la aprobación del plan y del equipo que se asigne.

| Fase | Resultado | Criterio de salida |
| --- | --- | --- |
| 0. Diseño (actual) | Plan maestro multiempresa, esquema probado, contrato de API, catálogo de flujos, prototipo y guion del proyecto de Google Cloud | Proyecto de Google Cloud creado y plan aprobado |
| 1. Cimientos | Repositorio con estándar DevSecOps, canalización, Terraform, VM con PostgreSQL y respaldo diario, primera migración, identidad | Prueba de aislamiento RLS en verde en la canalización; despliegue automático a Cloud Run; restauración de un respaldo comprobada |
| 2. Motor y bitácora | Motor de flujos como paquete puro, bitácora encadenada, verificación de integridad | Los siete flujos del catálogo se ejecutan de extremo a extremo por API |
| 3. Diseñador y ejecución | Pantallas de diseño, matriz de autoridad y bandeja de ejecución sobre la API | Un usuario diseña, publica y ejecuta un flujo sin intervención técnica |
| 4. Tabla unificada | Registro, asiento propuesto, trazabilidad y exportación | Un lote exportado se importa en el sistema contable elegido |
| 5. Bolivia en producción | Validación de facturas ante el SIN, paquete de país con vigencias, evidencias con conservación | Revisión de un contador y un abogado bolivianos sobre el paquete |
| 6. Agentes de IA | Decisiones con agente, con salida estructurada y límites | Evaluación sobre casos históricos: el agente no aprueba ningún caso que una persona rechazó |
| 7. Salida del nivel gratuito | Cloud SQL con respaldo gestionado | Antes de cargar datos reales de la primera empresa |
| 8. Otros países | Paquetes de país según el orden del documento de particularización | Un segundo país operando sin cambios en el núcleo |

## Riesgos que conviene resolver temprano

- **Base de datos en una sola VM gratuita.** Sin respaldo gestionado ni alta disponibilidad. Aceptable para desarrollo y demostraciones; no para el respaldo contable real de una empresa.
- **Cuota gratuita compartida entre empresas.** Una empresa muy activa puede agotar la cuota de todas; por eso hay límite de tasa por empresa.
- **Fecha del IVA sobre precio neto.** La Ley 1733 rige desde el mes siguiente a su decreto reglamentario. El paquete de país debe soportar ambos cálculos por fecha desde la fase 2.
- **Validación ante el SIN.** El mecanismo y sus credenciales por empresa no están investigados. Es el principal desconocido técnico de la fase 5.
- **Parámetros por confirmar.** Umbral de bancarización, retenciones en compras sin factura, tratamiento del IT y tope de donativos provienen de conocimiento general.
- **Formato de exportación.** Depende del sistema contable de destino y del texto completo de ISO 21378, aún no adquirido.

## Qué requiere su intervención

Cuatro puntos, todos de la fase 0:

1. Crear el proyecto de Google Cloud, que requiere sus credenciales.
2. Aprobar o corregir el plan maestro.
3. Elegir proveedor de identidad (resuelto el 2026-11-27: Identity Platform).
4. Indicar el sistema contable de destino.

Todo lo demás lo puedo preparar y verificar por mi cuenta.
