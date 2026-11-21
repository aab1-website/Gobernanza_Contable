# Estándares de referencia para el sistema de Gobernanza contable

Nov 10, 2026 · @Andres

## Conclusión principal

No existe un único "estándar ERP". El proyecto describe una capa de gobernanza y evidencia previa al libro mayor, y se planifica combinando cinco tipos de norma: catálogo de procesos, control interno, cumplimiento, modelo de datos contable y evidencia documental.

Para cada tipo hay una referencia internacional clara. El hallazgo más útil es ISO 21378 con su extensión ISO 5405, porque define el contrato de datos hacia cualquier sistema contable.

## Marco normativo recomendado

Seis referencias cubren el diseño completo, una por capa.

| Capa | Estándar | Qué aporta al diseño |
| --- | --- | --- |
| Catálogo de procesos | [APQC PCF v8.0](https://www.apqc.org/pcf-pdf) (intersectorial) | Taxonomía para nombrar e inventariar los flujos de costos e ingresos |
| Control interno | [COSO 2013](https://aaahq.org/node/35151) | Criterio para decidir qué controles lleva cada flujo |
| Antisoborno y donativos | [ISO 37001:2025](https://standards.iteh.ai/catalog/standards/iso/413ceee7-f66a-4eae-8806-752e96cdccdb/iso-37001-2025) | Controles financieros y no financieros, regalos y donaciones, decisión delegada |
| Modelo de datos contable | [ISO 21378:2019](https://standards.iteh.ai/catalog/standards/iso/95c09a16-863a-4b26-8495-0c52a2e9b8d3/iso-21378-2019) + [ISO 5405:2024](https://standards.iteh.ai/catalog/standards/iso/6ceb0c22-f84b-4c23-8998-3d6e40476fa6/iso-5405-2024) | Contrato de salida hacia el sistema contable |
| Enfoque de procesos | ISO 9001 | Procedimientos documentados y mejora continua |
| Marco contable | NIIF plenas o NIIF para PYMES | Reglas de reconocimiento que cada flujo debe alimentar |

### APQC PCF

La versión 8.0 se publicó el 27 de febrero de 2026 y está disponible en español. Está pensada para adaptarse a cada organización, no como lista exhaustiva, lo que encaja con la exclusión de sectores especializados.

### COSO

El marco de 2013 tiene 5 componentes y 17 principios. Los que el sistema materializa directamente son los principios 10 a 12: actividades de control que mitigan riesgos, controles generales sobre tecnología, y despliegue mediante políticas y procedimientos.

### ISO 37001:2025

Se publicó el 28 de febrero de 2025. Su índice incluye las cláusulas que el proyecto necesita: 5.3.3 decisión delegada, 8.3 controles financieros, 8.4 controles no financieros y 8.7 regalos, hospitalidad y donaciones. La nueva edición refuerza la exigencia de registros documentados de regalos, donaciones benéficas y contribuciones políticas.

### ISO 21378 e ISO 5405

Define un enfoque independiente del ERP con ocho módulos: Base, Libro Mayor, Cuentas por Cobrar, Ventas, Cuentas por Pagar, Compras, Inventario y Activos Fijos, con 71 tablas en total. ISO 5405:2024 lo extiende con módulos de planillas y de reportes financieros regulados. Se construyó sobre formatos previos como SAF-T de la OCDE y los Audit Data Standards del AICPA.

### ISO 9001

La publicación de la edición 2026 quedó confirmada para el 16 de septiembre de 2026, con una transición prevista de tres años. Pendiente de verificar: que la publicación se haya concretado en esa fecha.

### Marco contable

La tercera edición de NIIF para PYMES rige para ejercicios iniciados desde el 1 de enero de 2027.

Si la jurisdicción es Bolivia, las fuentes consultadas indican que el país no ha implementado formalmente las NIIF y que estas se aplican de forma obligatoria solo en ausencia de norma local específica. Esas fuentes son un artículo académico y un blog tributario; conviene confirmarlo con las resoluciones vigentes del CTNAC.

### Normas complementarias

Citadas de conocimiento general, sin búsqueda de verificación:

- ISO 15489 e ISO 30301 para gestión de registros.
- ISO/IEC 27001 para seguridad.
- ISO 37301 para cumplimiento.
- ISO 31000 para riesgo.
- BPMN 2.0 (ISO/IEC 19510) y DMN para modelar flujos y reglas de autorización.
- ISO 20022 para pagos.
- UBL (ISO/IEC 19845) para documentos de compra.

## Ciclos que usan los ERP de referencia

SAP, Oracle, Dynamics y Odoo organizan lo mismo en ciclos de extremo a extremo, que se corresponden con las dos familias de flujos del proyecto.

| Familia | Ciclo | Alcance |
| --- | --- | --- |
| Costos | Compras a pago | Solicitud, orden, recepción, factura, pago |
| Costos | Contratación a jubilación | Planillas |
| Costos | Adquisición a baja de activos | Inversiones |
| Costos | Gastos y rendiciones | Gastos operativos y su rendición |
| Costos | Donativos | Autorización y registro de donaciones |
| Ingresos | Pedido a cobro | Ventas, facturación, cobranza |
| Ingresos | Tesorería e inversiones financieras | Intereses, pérdidas |
| Transversal | Registro a reporte | Frontera con el sistema contable |

## Patrones de control comunes

Cuatro patrones aparecen en todos los ERP de referencia y deben estar en el diseño desde el inicio.

- **Matriz de delegación de autoridad:** roles de aprobación, umbrales monetarios, reglas de segregación y lógica de escalamiento, con sustitutos por ausencia que no eluden la estructura de autoridad.
- **Conciliación a tres vías:** la factura se coteja contra la orden y la recepción antes de pagar, con variantes a dos vías o por hitos para servicios.
- **Segregación de funciones:** sin ella, un solo usuario puede fabricar los tres documentos y la conciliación no prueba nada.
- **Maestro de proveedores controlado:** el alta y el cambio de datos bancarios son puntos donde la autoridad cambia de manos y requieren su propio flujo.

## Implicaciones para la planificación

El plan parte de cuatro decisiones de diseño derivadas de los estándares.

1. Tomar el PCF 8.0 como inventario inicial y recortarlo a los ciclos anteriores.
2. Diseñar cada flujo como una cadena de evidencia: solicitud, autorización según matriz, ejecución, documento fuente y propuesta de asiento.
3. Asignar a cada asiento un identificador que enlace toda esa cadena, y exponerlo con la estructura de ISO 21378/5405 para que cualquier sistema contable lo consuma.
4. Modelar la matriz de autoridad como reglas configurables (DMN), no como código.

### Definiciones pendientes

Tres definiciones condicionan el plan y no están en el contexto del proyecto:

- [ ] Jurisdicción o jurisdicciones objetivo.
- [ ] Destino: solo sector privado o también público.
- [ ] Sistema contable que recibirá los respaldos.

## Fuentes

- [ISO 21378:2019 – Audit data collection (iTeh)](https://standards.iteh.ai/catalog/standards/iso/95c09a16-863a-4b26-8495-0c52a2e9b8d3/iso-21378-2019)
- [Extending the ISO Audit Data Collection Standard (WCO News)](https://mag.wcoomd.org/?p=10467)
- [ISO 5405:2024 – Payroll and regulated reports extension (iTeh)](https://standards.iteh.ai/catalog/standards/iso/6ceb0c22-f84b-4c23-8998-3d6e40476fa6/iso-5405-2024)
- [APQC PCF Cross-Industry v8.0](https://www.apqc.org/pcf-pdf)
- [APQC PCF FAQs](https://www.apqc.org/process-frameworks/pcf-faqs)
- [APQC PCF Cross-Industry v7.2.1](https://www.apqc.org/resource-library/resource-listing/apqc-process-classification-framework-pcf-cross-industry-excel-7)
- [COSO – resumen de componentes y principios (AAA)](https://aaahq.org/node/35151)
- [COSO Framework guide (Eduyush)](https://eduyush.com/en-us/blogs/cima/coso-framework)
- [ISO 37001:2025 – índice (iTeh)](https://standards.iteh.ai/catalog/standards/iso/413ceee7-f66a-4eae-8806-752e96cdccdb/iso-37001-2025)
- [ISO 37001:2025 – ficha (Genorma)](https://genorma.com/en/standards/iso-37001-2025)
- [ISO 37001:2025 changes (Risk Professionals)](https://riskprofs.com/?p=12752)
- [ISO 9001 publication date confirmed (LRQA)](https://www.lrqa.com/en-gb/latest-news/iso-9001-publication-date-confirmed/)
- [ISO 9001:2026 small business guide (Core Business Solutions)](https://www.thecoresolution.com/iso-9001-2026-revision-small-business-guide)
- [IFRS for SMEs Third Edition implementation guide](https://beancount.io/blog/2026/09/01/ifrs-for-smes-third-edition-2025-implementation-guide)
- [Convergencia contable Perú–Bolivia (Universidad de Panamá)](https://revistas.up.ac.pa/index.php/faeco_sapiens/article/download/9030/6754/19699)
- [Convergencia a las NIIF en Bolivia (Bolivia Impuestos)](https://boliviaimpuestos.com/b/B)
- [Finance ERP approval workflow best practices (SysGenPro)](https://sysgenpro.com/industries/finance-erp-best-practices-for-standardizing-approvals-and-operational-reporting)
- [Finance ERP procurement and approval control (SysGenPro)](https://sysgenpro.com/industries/how-finance-erp-improves-procurement-operations-and-approval-workflow-control)
- [Three-way matching (ERP Research)](https://erpresearch.com/glossary/three-way-matching)
- [Procure-to-pay controls for SMEs (Dawgen Global)](https://www.dawgen.global/?p=18089)
- [Procure-to-pay authority handoffs (NHIMG)](https://nhimg.org/?p=135695)
