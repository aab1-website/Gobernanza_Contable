# Compendio normativo de referencia — Gobernanza contable

Nov 10, 2026 · @Andres

## Alcance y forma de uso

Este compendio reúne los artículos, cláusulas, principios y tablas de cada norma que sustentan el diseño del sistema de Gobernanza contable. Parte del documento [Estándares de referencia para el sistema de Gobernanza contable](https://claude.ai/artifact/Ez7t9bJAVwbFaf9vB1gu1b) y baja cada norma al nivel de artículo citable.

El alcance es una empresa privada sin especialización sectorial. Quedan fuera las normas del sector público (NICSP, INTOSAI) y las sectoriales (minería, aeronáutica, banca, seguros).

Tres reglas de uso:

1.  **Cada artículo se cita como requisito de diseño.** El formato recomendado es `Norma:edición, cláusula` (ejemplo: `ISO 37001:2025, 8.3`). Ese identificador se registra en la especificación de cada flujo y en la matriz de trazabilidad del final.

2.  **Los textos son paráfrasis, no transcripciones.** Las normas ISO, COSO, APQC y NIIF tienen derechos de autor. Aquí se cita número y título del artículo y se resume su exigencia; el texto literal debe leerse en la norma adquirida.

3.  **Cada cita indica su nivel de verificación.** *Índice verificado* significa que el número y título se confirmaron en una fuente pública enlazada. *Conocimiento general* significa que se cita de memoria técnica y debe confirmarse contra la norma antes de usarla como requisito contractual.

## Mapa general

Trece referencias cubren el sistema; seis son núcleo y siete son complementarias.

| Capa del sistema                | Norma y edición                                                                   | Artículos clave                                                | Rol            | Verificación                                                             |
|---------------------------------|-----------------------------------------------------------------------------------|----------------------------------------------------------------|----------------|--------------------------------------------------------------------------|
| Catálogo de procesos            | APQC PCF intersectorial v8.0 (27-feb-2026)                                        | 9.1 a 9.9, 4.2, 10.1 a 10.4, 11.1 a 11.2                       | Núcleo         | Categoría 9 verificada en versión previa; resto, conocimiento general    |
| Control interno                 | COSO 2013                                                                         | Principios 3, 5, 8, 10, 11, 12, 13, 16, 17                     | Núcleo         | Índice verificado                                                        |
| Antisoborno y donativos         | ISO 37001:2025                                                                    | 5.3.3, 7.5, 8.2, 8.3, 8.4, 8.7, 8.9, 9.2                       | Núcleo         | Índice verificado                                                        |
| Contrato de datos contable      | ISO 21378:2019                                                                    | 4.4 a 4.11, 5, 6                                               | Núcleo         | Índice verificado                                                        |
| Planillas y reportes regulados  | ISO 5405:2024                                                                     | 4.3, 4.4                                                       | Núcleo         | Índice verificado                                                        |
| Enfoque de procesos             | ISO 9001:2026 (16-sep-2026)                                                       | 4.4, 5.3, 6.1, 7.5, 8.1, 8.4, 8.5.2, 9.2, 10.1, 10.2           | Núcleo         | Publicación y cambios verificados; numeración base, conocimiento general |
| Marco contable                  | NIIF para PYMES 3.ª ed. (2025) o NIIF plenas                                      | Secciones 2, 10, 11, 13, 17, 21, 23, 25, 28                    | Núcleo         | Secciones PYMES verificadas; NIIF plenas, conocimiento general           |
| Evidencia documental            | ISO 15489-1:2016                                                                  | 5.2.2, 5.2.3, 8.2 a 8.5, 9.2 a 9.9                             | Complementaria | Índice verificado                                                        |
| Sistema de gestión de registros | ISO 30301:2019                                                                    | 4.1.2, 8.2, 8.3, Anexo A                                       | Complementaria | Índice verificado                                                        |
| Seguridad de la información     | ISO/IEC 27001:2022                                                                | A.5.3, A.5.15 a A.5.18, A.5.28, A.5.33, A.8.2, A.8.15 a A.8.17 | Complementaria | Controles verificados                                                    |
| Cumplimiento                    | ISO 37301:2021                                                                    | 4.5, 4.6, 8.2, 8.3, 8.4, 9.1.5                                 | Complementaria | Índice verificado                                                        |
| Riesgo                          | ISO 31000:2018                                                                    | 5.4.3, 6.3.4, 6.4, 6.5, 6.7                                    | Complementaria | Índice verificado                                                        |
| Modelado e intercambio          | BPMN 2.0.2 (ISO/IEC 19510:2013), DMN 1.5, ISO 20022, UBL 2.1 (ISO/IEC 19845:2015) | Elementos y mensajes indicados en su sección                   | Complementaria | DMN verificada; resto, conocimiento general                              |

## APQC PCF — catálogo de procesos

El PCF aporta el nombre y el número canónico de cada flujo; la categoría 9.0 *Manage Financial Resources* contiene casi todos los flujos del proyecto. La versión vigente es la [8.0, publicada el 27 de febrero de 2026](https://www.apqc.org/pcf-pdf).

La numeración de la tabla proviene de un [listado público de la categoría 9](https://capechamber.co.za/enterprise/improve-your-business-processes/9-manage-financial-resources) que no declara versión y coincide con la serie 7.x. Antes de fijarla como requisito debe cotejarse con el Excel oficial de la versión 8.0.

| Grupo de procesos                                       | Procesos                                                                                                                                                   | Flujo del sistema que sustenta                                  |
|---------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------|
| 9.1 Perform planning and management accounting          | 9.1.1 presupuesto y pronóstico; 9.1.2 contabilidad de costos y control; 9.1.3 gestión de costos; 9.1.4 desempeño financiero                                | Control presupuestario previo a cada autorización de gasto      |
| 9.2 Perform revenue accounting                          | 9.2.1 crédito a clientes; 9.2.2 facturación; 9.2.3 cuentas por cobrar; 9.2.4 cobranzas; 9.2.5 ajustes y deducciones                                        | Pedido a cobro: ventas, facturación, cobranza, notas de crédito |
| 9.3 Perform general accounting and reporting            | 9.3.1 políticas y procedimientos; 9.3.2 contabilidad general; 9.3.3 contabilidad de activos fijos; 9.3.4 reportes financieros                              | Frontera con el sistema contable: propuesta de asiento          |
| 9.4 Manage fixed-asset project accounting               | 9.4.1 planificación de capital y aprobación de proyectos; 9.4.2 contabilidad de proyectos de capital                                                       | Autorización de inversiones                                     |
| 9.5 Process payroll                                     | 9.5.1 reporte de tiempo; 9.5.2 gestión de pagos; 9.5.3 impuestos de planilla                                                                               | Planillas                                                       |
| 9.6 Process accounts payable and expense reimbursements | 9.6.1 cuentas por pagar; 9.6.2 reembolso de gastos; 9.6.3 tarjetas corporativas                                                                            | Pago a proveedores, gastos y rendiciones                        |
| 9.7 Manage treasury operations                          | 9.7.1 políticas de tesorería; 9.7.2 efectivo; 9.7.3 cuentas bancarias internas; 9.7.4 deuda e inversión; 9.7.5 riesgo y cobertura; 9.7.6 fraude y disputas | Tesorería, inversiones financieras, intereses y pérdidas        |
| 9.8 Manage internal controls                            | 9.8.1 establecer controles, políticas y procedimientos; 9.8.2 operar controles y monitorear cumplimiento; 9.8.3 reportar cumplimiento                      | El propio sistema de gobernanza                                 |
| 9.9 Manage taxes                                        | 9.9.1 estrategia tributaria; 9.9.2 procesamiento de impuestos                                                                                              | Respaldo tributario de cada documento fuente                    |

Los grupos 9.10 (fondos internacionales y consolidación) y 9.11 (comercio exterior) quedan fuera del alcance inicial.

Fuera de la categoría 9, cuatro referencias completan el inventario. Se citan de conocimiento general de la serie 7.x y deben confirmarse en la 8.0:

- **4.2 Procure materials and services:** estrategia de abastecimiento, selección de proveedores y contratos, órdenes de compra y gestión de proveedores. Sustenta solicitud, orden y recepción.

- **7.0 Develop and manage human capital:** alta, cambios y baja del personal que alimentan la planilla.

- **10.0 Acquire, construct, and manage assets:** planificar y adquirir, construir, mantener y dar de baja activos.

- **11.0 Manage enterprise risk, compliance, remediation and resiliency:** riesgo empresarial y cumplimiento.

El PCF no tiene un proceso dedicado a donativos. Lo más cercano está en la categoría 12.0 (relaciones externas), por lo que ese flujo se sustenta en ISO 37001, cláusula 8.7.

## COSO 2013 — control interno

COSO es el criterio para decidir qué controles lleva cada flujo: 5 componentes y 17 principios, de los cuales nueve se materializan directamente en funciones del sistema. Los enunciados son paráfrasis del [resumen de la American Accounting Association](https://aaahq.org/node/35151).

| N.º | Componente                 | Principio (paráfrasis)                                    | Función del sistema                                               |
|-----|----------------------------|-----------------------------------------------------------|-------------------------------------------------------------------|
| 1   | Entorno de control         | Compromiso con la integridad y los valores éticos         | Declaración de conflicto de interés en solicitudes sensibles      |
| 2   | Entorno de control         | Supervisión independiente del órgano de gobierno          | Reportes de excepciones al directorio                             |
| 3   | Entorno de control         | Estructuras, líneas de reporte y autoridades              | **Matriz de delegación de autoridad**                             |
| 4   | Entorno de control         | Atraer, desarrollar y retener personal competente         | Fuera del sistema                                                 |
| 5   | Entorno de control         | Rendición de cuentas por las responsabilidades de control | **Identidad del aprobador en cada paso**                          |
| 6   | Evaluación de riesgos      | Objetivos definidos con claridad suficiente               | Parámetros de cada flujo                                          |
| 7   | Evaluación de riesgos      | Identificación y análisis de riesgos                      | Clasificación de riesgo por tipo de transacción                   |
| 8   | Evaluación de riesgos      | Consideración del riesgo de fraude                        | **Segregación de funciones y control del maestro de proveedores** |
| 9   | Evaluación de riesgos      | Evaluación de cambios significativos                      | Versionado de reglas de autorización                              |
| 10  | Actividades de control     | Selección y desarrollo de controles que mitigan riesgos   | **Umbrales, conciliación a tres vías, doble aprobación**          |
| 11  | Actividades de control     | Controles generales sobre tecnología                      | **Accesos, bitácora inalterable, gestión de cambios**             |
| 12  | Actividades de control     | Despliegue mediante políticas y procedimientos            | **Cada flujo enlazado a su procedimiento vigente**                |
| 13  | Información y comunicación | Información relevante y de calidad                        | **Documento fuente completo antes de proponer el asiento**        |
| 14  | Información y comunicación | Comunicación interna                                      | Notificaciones y escalamiento                                     |
| 15  | Información y comunicación | Comunicación con partes externas                          | Exportación para auditoría externa                                |
| 16  | Supervisión                | Evaluaciones continuas o separadas                        | **Monitoreo de excepciones y aprobaciones fuera de matriz**       |
| 17  | Supervisión                | Evaluación y comunicación oportuna de deficiencias        | **Registro de deficiencias con responsable y plazo**              |

Los principios en negrita son requisitos funcionales; el resto son condiciones organizacionales que el sistema solo evidencia.

## ISO 37001:2025 — antisoborno, regalos y donativos

ISO 37001 es la única norma del conjunto que exige de forma expresa controles sobre pagos, compras y donaciones. La segunda edición se publicó el 27 de febrero de 2025 y reemplaza a la de 2016; la numeración proviene del [índice publicado por iTeh](https://standards.iteh.ai/catalog/standards/iso/413ceee7-f66a-4eae-8806-752e96cdccdb/iso-37001-2025).

| Cláusula | Título                                                      | Exigencia resumida                                                                         | Requisito de diseño                                                                                       |
|----------|-------------------------------------------------------------|--------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------|
| 4.5      | Evaluación del riesgo de soborno                            | Evaluar periódicamente el riesgo y conservar evidencia                                     | Nivel de riesgo como atributo de cada tipo de transacción y contraparte                                   |
| 5.3.3    | Toma de decisiones delegada                                 | Quien decide por delegación no debe tener conflicto de interés; la delegación se revisa    | Matriz de autoridad con declaración de conflicto y revisión periódica                                     |
| 7.5      | Información documentada                                     | Crear, actualizar y controlar los registros del sistema                                    | Expediente por transacción con control de versiones                                                       |
| 8.2      | Debida diligencia                                           | Verificar transacciones, proyectos y socios de negocio con riesgo superior al bajo         | Paso de debida diligencia previo al alta de proveedor o beneficiario                                      |
| 8.3      | Controles financieros                                       | Controles sobre la gestión y el registro de las transacciones financieras                  | Segregación entre quien solicita, aprueba y paga; niveles de aprobación escalonados; respaldo obligatorio |
| 8.4      | Controles no financieros                                    | Controles sobre compras, operaciones, ventas y otras áreas                                 | Evaluación competitiva, más de un evaluador, verificación de recepción                                    |
| 8.5      | Controles en organizaciones controladas y socios de negocio | Exigir controles equivalentes a terceros                                                   | Cláusulas y evidencias del proveedor en su ficha                                                          |
| 8.6      | Compromisos antisoborno                                     | Obtener compromisos de socios de mayor riesgo                                              | Documento obligatorio en contratos de riesgo                                                              |
| 8.7      | Regalos, hospitalidad, donaciones y beneficios similares    | Procedimientos que impidan ofrecer o aceptar beneficios que puedan percibirse como soborno | **Flujo propio de donativos:** solicitud, beneficiario verificado, aprobación elevada, registro           |
| 8.9      | Planteamiento de inquietudes                                | Canal de denuncia confidencial                                                             | Enlace desde el sistema, sin exponer al denunciante                                                       |
| 8.10     | Investigación y tratamiento del soborno                     | Investigar y actuar                                                                        | Congelamiento y exportación del expediente                                                                |
| 9.2.3    | Procedimientos, controles y sistemas de auditoría           | La auditoría interna revisa procedimientos y controles                                     | Acceso de solo lectura para auditoría                                                                     |
| 9.4      | Revisión por la función antisoborno                         | Revisión continua de la eficacia                                                           | Tablero de excepciones                                                                                    |

El Anexo A es informativo y da ejemplos de cada control. Según el documento de referencia, la edición 2025 refuerza los registros de regalos, donaciones benéficas y contribuciones políticas.

## ISO 21378:2019 e ISO 5405:2024 — contrato de datos

ISO 21378 define 71 tablas en ocho módulos, independientes de cualquier ERP; son la estructura con la que el sistema entrega cada respaldo al sistema contable. Se publicó el 19 de noviembre de 2019 y su [índice](https://standards.iteh.ai/catalog/standards/iso/95c09a16-863a-4b26-8495-0c52a2e9b8d3/iso-21378-2019) lista cada tabla.

| Cláusula | Módulo                                     | Tablas                                                                                                                                                                                                                                      | Flujo que las alimenta                                                   |
|----------|--------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------|
| 4.4      | Base (BAS), 23 tablas                      | Business_Segment, Employee, User, Customer, Supplier, Chart_Of_Accounts, Accounting_Period, Journal_Entry_Type, Bill_Type, Settlement_Method, Currency, Payment_Term, Project, Bank_Account, Tax_Regulatory, Tax_Type, Profile, entre otras | Maestros: proveedores, clientes, usuarios aprobadores, cuentas bancarias |
| 4.5      | Libro Mayor (GL), 5 tablas                 | Trial_Balance, Details, Source, Account_Segment, Accounts_Period_Balance                                                                                                                                                                    | Propuesta de asiento; GL_Source identifica el origen                     |
| 4.6      | Cuentas por Cobrar (AR), 5 tablas          | Open_Accounts_Receivable, Cash_Received, Cash_Application, Adjustments, Adjustments_Details                                                                                                                                                 | Cobranza y ajustes                                                       |
| 4.7      | Ventas (SAL), 8 tablas                     | Contracts, Orders, Invoices_Generated, Shipments_Made, cada una con su tabla de detalle                                                                                                                                                     | Pedido a cobro                                                           |
| 4.8      | Cuentas por Pagar (AP), 5 tablas           | Open_Accounts_Payable, Payments_Made, Cash_Application, Adjustments, Adjustments_Details                                                                                                                                                    | Pago a proveedores                                                       |
| 4.9      | Compras (PUR), 10 tablas                   | Requisitions, Contracts, Orders, Invoices_Received, Materials_Received, cada una con su tabla de detalle                                                                                                                                    | Solicitud, orden, recepción, factura: la conciliación a tres vías        |
| 4.10     | Inventario (INV), 7 tablas                 | Location, Product_Type, Product, On_Hand, Transaction, Physical_Inventory, Period_Balance                                                                                                                                                   | Recepción y consumo                                                      |
| 4.11     | Propiedad, Planta y Equipo (PPE), 8 tablas | Type, Master, Addition, Removal, Change, Department_Allocation, Depreciation_Method, Depreciation                                                                                                                                           | Inversiones: alta, cambio y baja de activos                              |

Otras cláusulas que el diseño debe citar:

- **4.2 Convenciones de nombres** y **4.3 Representación y tipo de dato:** reglas para nombrar tablas y campos.

- **3.9 Clave primaria** y **3.10 Identificador de referencia:** base del identificador único que enlaza la cadena de evidencia con el asiento.

- **5 Sintaxis y formato técnico** (5.2 a 5.5): archivos planos, extensión y nombres de carpeta y archivo.

- **6 Transporte y versionado** (6.1 a 6.4): codificación de caracteres, versión, transferencia entre sistemas y compresión.

- **Anexos A y B (informativos):** uso de segmentos de negocio y de segmentos de cuenta.

[ISO 5405:2024](https://standards.iteh.ai/catalog/standards/iso/6ceb0c22-f84b-4c23-8998-3d6e40476fa6/iso-5405-2024), publicada el 23 de mayo de 2024, agrega dos módulos:

| Cláusula | Módulo                                | Tablas                                                                 | Flujo                                                  |
|----------|---------------------------------------|------------------------------------------------------------------------|--------------------------------------------------------|
| 4.3      | Reportes financieros regulados (GRFR) | GRFR_Report_Header, GRFR_Report_Body                                   | Fuera del alcance; referencia para el sistema contable |
| 4.4      | Planillas (PAY)                       | PAY_Payroll_Period, PAY_Payroll_Item, PAY_Payslips, PAY_Payslip_Detail | Planillas                                              |

La norma no tiene tablas para donativos, rendiciones de gastos ni inversiones financieras. Esos flujos deben salir por GL_Details y GL_Source, con tablas propias que sigan las convenciones de 4.2.

## ISO 9001:2026 — enfoque de procesos

ISO 9001 respalda que cada flujo sea un proceso definido, con responsable, información documentada y mejora. La edición 2026 [se publicó el 16 de septiembre de 2026](https://www.dnv.com/assurance/Management-Systems/new-iso/transition/iso-9001-revision/), con transición de tres años; los certificados de la edición 2015 vencen el 30 de septiembre de 2029. Esto resuelve la verificación pendiente del documento de referencia.

La estructura de cláusulas 4 a 10 se mantiene. Los números siguientes son los de la edición 2015, citados de conocimiento general, con los cambios de 2026 que reportan [DNV](https://www.dnv.com/assurance/Management-Systems/new-iso/transition/iso-9001-revision/) y [Advisera](https://advisera.com/articles/iso-9001-2026-revision-key-changes/).

| Cláusula | Título                                                                | Requisito de diseño                                                               | Cambio en 2026                                       |
|----------|-----------------------------------------------------------------------|-----------------------------------------------------------------------------------|------------------------------------------------------|
| 4.4      | Sistema de gestión y sus procesos                                     | Cada flujo declara entradas, salidas, secuencia, responsable, criterios y riesgos | Sin cambio reportado                                 |
| 5.1.1    | Liderazgo y compromiso                                                | Aprobación de políticas por la alta dirección                                     | Agrega cultura de calidad y comportamiento ético     |
| 5.3      | Roles, responsabilidades y autoridades                                | Roles del sistema asignados formalmente                                           | Sin cambio reportado                                 |
| 6.1      | Acciones para abordar riesgos y oportunidades                         | Riesgos por flujo, analizados y evaluados                                         | Se divide en 6.1.1 a 6.1.3                           |
| 6.3      | Planificación de los cambios                                          | Cambios de reglas con comunicación y revisión de resultados                       | Reforzada                                            |
| 7.5      | Información documentada                                               | Procedimientos controlados y registros conservados                                | Sin cambio reportado                                 |
| 8.1      | Planificación y control operacional                                   | Criterios de aceptación por flujo                                                 | Sin cambio reportado                                 |
| 8.4      | Control de procesos, productos y servicios suministrados externamente | Evaluación y selección de proveedores; verificación de lo recibido                | 8.4.3 amplía la información a comunicar al proveedor |
| 8.5.2    | Identificación y trazabilidad                                         | Identificador único de la cadena de evidencia                                     | Sin cambio reportado                                 |
| 8.7      | Control de las salidas no conformes                                   | Tratamiento de transacciones rechazadas u observadas                              | Sin cambio reportado                                 |
| 9.2      | Auditoría interna                                                     | Evidencia consultable por auditoría                                               | Cada auditoría con objetivos definidos               |
| 10.1     | Mejora continua                                                       | Ciclo de mejora sobre excepciones                                                 | Consolida las antiguas 10.1 y 10.3                   |
| 10.2     | No conformidad y acción correctiva                                    | Registro de causa y acción                                                        | Sin cambio reportado                                 |

## NIIF para PYMES y NIIF plenas — marco contable

El marco contable fija qué hecho debe quedar evidenciado para que el asiento sea reconocible; el sistema no contabiliza, pero debe capturar ese hecho. La tercera edición de la NIIF para PYMES tiene [35 secciones](https://www.ifrs.org/content/dam/ifrs/publications/html-standards/english/2025/issued/html-ifrs-for-smes.html) y rige para ejercicios iniciados desde el [1 de enero de 2027, con aplicación anticipada permitida](https://kpmg.com/xx/en/our-insights/ifrg/2024/ifrs-sme.html).

La columna de NIIF plenas se cita de conocimiento general.

| Flujo                              | NIIF para PYMES, 3.ª ed.                                                     | NIIF plenas equivalente | Hecho que el sistema debe evidenciar                                     |
|------------------------------------|------------------------------------------------------------------------------|-------------------------|--------------------------------------------------------------------------|
| Ventas e ingresos                  | Sección 23 Ingresos de contratos con clientes                                | NIIF 15                 | Contrato, obligación de desempeño cumplida, precio, fecha de entrega     |
| Compras e inventario               | Sección 13 Inventarios                                                       | NIC 2                   | Recepción conforme, costo de adquisición                                 |
| Inversiones en activos             | Sección 17 Propiedades, planta y equipo; Sección 18 Intangibles              | NIC 16, NIC 38          | Aprobación de capital, fecha de disponibilidad para uso, vida útil, baja |
| Arrendamientos                     | Sección 20 Arrendamientos                                                    | NIIF 16                 | Contrato, plazo, cuotas                                                  |
| Planillas                          | Sección 28 Beneficios a los empleados                                        | NIC 19                  | Período trabajado, conceptos devengados, retenciones                     |
| Inversiones financieras, intereses | Sección 11 Instrumentos financieros; Sección 12 Medición del valor razonable | NIIF 9, NIIF 13         | Instrumento, tasa, fecha de devengo, valoración                          |
| Pérdidas y deterioro               | Sección 27 Deterioro del valor de los activos                                | NIC 36                  | Indicio, estimación y aprobación del castigo                             |
| Préstamos e intereses pagados      | Sección 25 Costos por préstamos                                              | NIC 23                  | Contrato de préstamo, tabla de devengo                                   |
| Provisiones y contingencias        | Sección 21 Provisiones y contingencias                                       | NIC 37                  | Obligación presente, estimación aprobada                                 |
| Moneda extranjera                  | Sección 30 Conversión de moneda extranjera                                   | NIC 21                  | Moneda de la transacción, tipo de cambio y fecha                         |
| Impuestos                          | Sección 29 Impuesto a las ganancias                                          | NIC 12                  | Documento fiscal válido                                                  |
| Partes relacionadas                | Sección 33 Información a revelar sobre partes relacionadas                   | NIC 24                  | Marca de parte relacionada en el maestro                                 |
| Correcciones                       | Sección 10 Políticas, estimaciones y errores                                 | NIC 8                   | Flujo de reversión con autorización y motivo                             |
| Subvenciones recibidas             | Sección 24 Subvenciones del gobierno                                         | NIC 20                  | Condiciones y cumplimiento                                               |
| Todos                              | Sección 2 Conceptos y principios generales                                   | Marco Conceptual 2018   | Devengo, representación fiel, verificabilidad                            |

Los donativos otorgados no tienen sección propia: se reconocen como gasto según la Sección 2. Su control proviene de ISO 37001, cláusula 8.7.

En NIIF plenas, la NIIF 18 reemplaza a la NIC 1 para ejercicios iniciados desde el 1 de enero de 2027 (conocimiento general, por confirmar). Afecta la presentación, no la evidencia por transacción.

## Normas complementarias

Siete referencias dan sustento a la evidencia, la seguridad, el cumplimiento, el riesgo y el intercambio de datos.

### ISO 15489-1:2016 — gestión de registros

Define cuándo un registro tiene valor probatorio. Índice verificado en la [muestra de iTeh](https://cdn.standards.iteh.ai/samples/62542/fe383f4fe10448d5b22ce628b1542ed6/ISO-15489-1-2016.pdf).

| Cláusula  | Título                                                                                            | Requisito de diseño                                                    |
|-----------|---------------------------------------------------------------------------------------------------|------------------------------------------------------------------------|
| 5.2.2     | Características de los registros fidedignos                                                       | Autenticidad, fiabilidad, integridad y usabilidad de cada respaldo     |
| 5.2.3     | Metadatos de los registros                                                                        | Quién, cuándo, en qué contexto y bajo qué regla se creó cada documento |
| 5.3.2     | Características de los sistemas de registros                                                      | Sistema fiable, seguro, conforme y completo                            |
| 8.2       | Esquemas de metadatos                                                                             | Esquema único de metadatos por tipo de documento                       |
| 8.3       | Cuadros de clasificación                                                                          | Clasificación por proceso, alineada al PCF                             |
| 8.4       | Reglas de acceso y permisos                                                                       | Permisos por rol y por clasificación                                   |
| 8.5       | Calendarios de disposición                                                                        | Plazo de conservación por tipo de registro                             |
| 9.2 a 9.9 | Creación, captura, clasificación, control de acceso, almacenamiento, uso, migración y disposición | Ciclo de vida completo del respaldo                                    |

### ISO 30301:2019 — sistema de gestión para registros

Convierte lo anterior en requisitos auditables. Índice verificado en la [muestra de iTeh](https://cdn.standards.iteh.ai/samples/74292/2038648c4bf74ed3811b0e1c7207975b/ISO-30301-2019.pdf).

- **4.1.2 Requisitos de registros:** identificar requisitos de negocio, legales y de otra índole.

- **8.2 Determinación de los registros a crear:** qué registro nace en cada paso del flujo.

- **8.3 Diseño e implementación de procesos, controles y sistemas de registros.**

- **Anexo A (normativo):** requisitos operativos de procesos, controles y sistemas.

### ISO/IEC 27001:2022 — seguridad de la información

El Anexo A tiene 93 controles en cuatro temas. Títulos verificados en una [guía de referencia del Anexo A](https://hightable.io/iso-27001-annex-a-controls-reference-guide/).

| Control         | Título                                                                                    | Requisito de diseño                                                    |
|-----------------|-------------------------------------------------------------------------------------------|------------------------------------------------------------------------|
| A.5.3           | Segregación de funciones                                                                  | Reglas de incompatibilidad entre roles                                 |
| A.5.15 a A.5.18 | Control de acceso, gestión de identidad, información de autenticación, derechos de acceso | Identidad única por aprobador; alta, cambio y baja de permisos         |
| A.5.28          | Recopilación de evidencia                                                                 | Exportación forense del expediente                                     |
| A.5.33          | Protección de registros                                                                   | Registros protegidos contra pérdida, alteración y acceso no autorizado |
| A.5.34          | Privacidad y protección de datos personales                                               | Datos de planilla y de beneficiarios                                   |
| A.8.2, A.8.3    | Accesos privilegiados; restricción de acceso a la información                             | Administradores sin capacidad de aprobar                               |
| A.8.5           | Autenticación segura                                                                      | Autenticación reforzada para aprobar                                   |
| A.8.15 a A.8.17 | Registro de eventos, monitoreo, sincronización de relojes                                 | Bitácora inalterable con marca de tiempo confiable                     |
| A.8.24          | Uso de criptografía                                                                       | Firma e integridad de documentos                                       |
| A.8.32          | Gestión de cambios                                                                        | Cambios de reglas y umbrales con aprobación                            |

### ISO 37301:2021 — cumplimiento

Índice verificado en la [muestra de iTeh](https://cdn.standards.iteh.ai/samples/75080/98db41625e0445a193a12f005dd5f30b/ISO-37301-2021.pdf).

- **4.5 Obligaciones de cumplimiento** y **4.6 Evaluación de riesgos de cumplimiento:** inventario de obligaciones por jurisdicción que cada flujo debe satisfacer.

- **8.2 Establecimiento de controles y procedimientos.**

- **8.3 Planteamiento de inquietudes** y **8.4 Procesos de investigación.**

- **9.1.5 Mantenimiento de registros.**

### ISO 31000:2018 — riesgo

Es una guía, no certificable. Índice verificado en la [muestra de iTeh](https://cdn.standards.iteh.ai/samples/65694/7ced163880234659809e5202d306b3a4/ISO-31000-2018.pdf).

- **5.4.3 Asignación de roles, autoridades y responsabilidades.**

- **6.3.4 Definición de criterios de riesgo:** base de los umbrales monetarios.

- **6.4 Evaluación del riesgo** (6.4.2 identificación, 6.4.3 análisis, 6.4.4 valoración).

- **6.5 Tratamiento del riesgo** y **6.7 Registro e informe.**

### BPMN 2.0.2 y DMN 1.5 — modelado de flujos y reglas

BPMN 2.0.2 equivale a ISO/IEC 19510:2013 (conocimiento general). Los elementos que el diseño usa son tareas de usuario para cada aprobación, compuertas exclusivas para los umbrales, eventos de temporizador y escalamiento, objetos de datos para los documentos fuente y carriles para la segregación.

[DMN 1.5](https://www.omg.org/spec/DMN/1.5/About-DMN) es la versión formal del OMG, de agosto de 2024. La matriz de delegación de autoridad se modela como tabla de decisión con política de acierto explícita y expresiones FEEL (conocimiento general).

### ISO 20022 y UBL 2.1 — intercambio

Ambas se citan de conocimiento general y solo aplican si el sistema intercambia archivos con bancos o proveedores.

- **ISO 20022:** `pain.001` orden de transferencia, `pain.002` estado del pago, `camt.053` extracto bancario, `camt.054` notificación de débito o crédito. Sustentan la evidencia de pago y la conciliación bancaria.

- **UBL 2.1 (ISO/IEC 19845:2015):** Order, Despatch Advice, Receipt Advice, Invoice, Credit Note y Remittance Advice. Son los documentos de la conciliación a tres vías en formato estándar.

## Matriz de trazabilidad por ciclo

Cada ciclo del sistema queda sustentado por al menos un artículo de proceso, uno de control, uno de datos y uno contable.

| Ciclo                               | Proceso (APQC)       | Control (COSO / ISO 37001)            | Datos (ISO 21378 / 5405)                             | Contable (NIIF PYMES)     | Evidencia y seguridad      |
|-------------------------------------|----------------------|---------------------------------------|------------------------------------------------------|---------------------------|----------------------------|
| Compras a pago                      | 4.2, 9.6.1           | COSO 10 y 12; ISO 37001 8.2, 8.3, 8.4 | 4.9 PUR, 4.8 AP, BAS_Supplier                        | Secciones 13 y 2          | ISO 15489 9.2 a 9.4; A.5.3 |
| Planillas                           | 9.5, 7.0             | COSO 10 y 11; ISO 37001 8.3           | ISO 5405 4.4 PAY, BAS_Employee                       | Sección 28                | A.5.34; ISO 15489 8.4      |
| Inversiones en activos              | 9.4, 10.0            | COSO 3 y 10; ISO 37001 5.3.3          | 4.11 PPE                                             | Secciones 17, 18 y 27     | ISO 15489 8.5              |
| Gastos y rendiciones                | 9.6.2, 9.6.3         | COSO 10 y 16; ISO 37001 8.3, 8.7      | 4.5 GL_Details y GL_Source                           | Sección 2                 | A.8.15                     |
| Donativos                           | Sin proceso dedicado | ISO 37001 8.7, 8.2, 5.3.3; COSO 8     | 4.5 GL_Details y GL_Source                           | Sección 2                 | ISO 15489 5.2.2            |
| Pedido a cobro                      | 9.2                  | COSO 10 y 13; ISO 37001 8.4           | 4.7 SAL, 4.6 AR, BAS_Customer                        | Sección 23                | ISO 15489 9.2 a 9.4        |
| Tesorería e inversiones financieras | 9.7                  | COSO 8 y 10; ISO 37001 8.3            | BAS_Bank_Account, AP_Payments_Made, AR_Cash_Received | Secciones 11, 12, 25 y 27 | ISO 20022; A.8.5           |
| Registro a reporte                  | 9.3, 9.8             | COSO 13, 16 y 17                      | 4.5 GL, cláusulas 5 y 6                              | Secciones 2 y 10          | ISO 9001 8.5.2; A.5.33     |

Cuatro requisitos son transversales a todos los ciclos:

- **Matriz de delegación de autoridad:** COSO 3; ISO 37001 5.3.3; ISO 31000 5.4.3 y 6.3.4; DMN 1.5.

- **Segregación de funciones:** COSO 10; ISO 37001 8.3; ISO/IEC 27001 A.5.3.

- **Identificador único de la cadena de evidencia:** ISO 9001 8.5.2; ISO 21378 3.9 y 3.10; ISO 15489 5.2.3.

- **Bitácora inalterable:** COSO 11; ISO/IEC 27001 A.8.15 a A.8.17; ISO 15489 5.2.2.

## Límites y verificaciones pendientes

El compendio se construyó con índices y resúmenes públicos; ningún texto normativo completo fue consultado. Seis puntos deben cerrarse antes de usarlo como base contractual.

- Adquirir o consultar el texto completo de ISO 37001:2025, ISO 21378:2019 e ISO 5405:2024, que son las tres normas cuyo detalle condiciona el diseño.

- Cotejar la numeración de APQC contra el Excel oficial del PCF 8.0; la tabla usa la serie anterior.

- Confirmar la numeración de ISO 9001:2026 contra el texto publicado; la tabla usa la base 2015 con los cambios reportados por terceros.

- Confirmar los códigos de mensajes ISO 20022, los documentos UBL y los elementos BPMN, citados de conocimiento general.

- Definir la jurisdicción. Determina el marco contable aplicable, los plazos de conservación (ISO 15489 8.5) y las obligaciones de cumplimiento (ISO 37301 4.5).

- Resolver una diferencia de fecha: el documento de referencia indica el 28 de febrero de 2025 para ISO 37001:2025 y el catálogo de iTeh indica el 27 de febrero de 2025.

No se pudo abrir el artículo de ANSI sobre ISO 9001:2026 ni la ficha de APQC de la categoría 9 en versión 8.0. Tampoco se consultó una copia no oficial de ISO 9001:2015 que apareció en la búsqueda.

## Fuentes

Páginas efectivamente abiertas el 10 de noviembre de 2026.

- [Estándares de referencia para el sistema de Gobernanza contable](https://claude.ai/artifact/Ez7t9bJAVwbFaf9vB1gu1b) — documento base

- [ISO 37001:2025 — índice (iTeh)](https://standards.iteh.ai/catalog/standards/iso/413ceee7-f66a-4eae-8806-752e96cdccdb/iso-37001-2025)

- [ISO 21378:2019 — índice (iTeh)](https://standards.iteh.ai/catalog/standards/iso/95c09a16-863a-4b26-8495-0c52a2e9b8d3/iso-21378-2019)

- [ISO 5405:2024 — índice (iTeh)](https://standards.iteh.ai/catalog/standards/iso/6ceb0c22-f84b-4c23-8998-3d6e40476fa6/iso-5405-2024)

- [COSO — componentes y principios (American Accounting Association)](https://aaahq.org/node/35151)

- [APQC PCF intersectorial v8.0](https://www.apqc.org/pcf-pdf)

- [Categoría 9 Manage Financial Resources — listado (Cape Chamber)](https://capechamber.co.za/enterprise/improve-your-business-processes/9-manage-financial-resources)

- [Revisión de ISO 9001 (DNV)](https://www.dnv.com/assurance/Management-Systems/new-iso/transition/iso-9001-revision/)

- [Cambios clave de ISO 9001:2026 (Advisera)](https://advisera.com/articles/iso-9001-2026-revision-key-changes/)

- [NIIF para PYMES, tercera edición — texto HTML (IFRS Foundation)](https://www.ifrs.org/content/dam/ifrs/publications/html-standards/english/2025/issued/html-ifrs-for-smes.html)

- [NIIF para PYMES, tercera edición — resumen (KPMG)](https://kpmg.com/xx/en/our-insights/ifrg/2024/ifrs-sme.html)

- [ISO 15489-1:2016 — muestra (iTeh)](https://cdn.standards.iteh.ai/samples/62542/fe383f4fe10448d5b22ce628b1542ed6/ISO-15489-1-2016.pdf)

- [ISO 30301:2019 — muestra (iTeh)](https://cdn.standards.iteh.ai/samples/74292/2038648c4bf74ed3811b0e1c7207975b/ISO-30301-2019.pdf)

- [ISO 37301:2021 — muestra (iTeh)](https://cdn.standards.iteh.ai/samples/75080/98db41625e0445a193a12f005dd5f30b/ISO-37301-2021.pdf)

- [ISO 31000:2018 — muestra (iTeh)](https://cdn.standards.iteh.ai/samples/65694/7ced163880234659809e5202d306b3a4/ISO-31000-2018.pdf)

- [ISO/IEC 27001:2022 — guía del Anexo A (High Table)](https://hightable.io/iso-27001-annex-a-controls-reference-guide/)

- [DMN 1.5 (Object Management Group)](https://www.omg.org/spec/DMN/1.5/About-DMN)
