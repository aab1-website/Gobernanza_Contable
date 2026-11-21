# Particularización por país — Gobernanza contable en Latinoamérica

Nov 10, 2026 · @Andres

## Conclusión y modelo de particularización

La plataforma general no cambia entre países: los flujos, la matriz de autoridad, la cadena de evidencia y el contrato de datos ISO 21378 son comunes. Lo que cambia es un conjunto acotado de parámetros que se agrupan en un **paquete de país** configurable, sin código específico por jurisdicción.

Este documento complementa el [Compendio normativo de referencia](https://claude.ai/artifact/4AurnU8vMK7ZgjCf8D9y6Q). El alcance sigue siendo la empresa privada sin especialización sectorial; quedan fuera los regímenes de banca, seguros, minería, zonas francas y sector público.

Cada país se describe con los mismos diez parámetros:

| N.º | Parámetro | Qué condiciona en la plataforma |
| --- | --- | --- |
| 1 | Marco contable y emisor | Hechos que cada flujo debe evidenciar para el reconocimiento |
| 2 | Libros obligatorios y plazo de conservación | Calendario de disposición de registros (ISO 15489, 8.5) |
| 3 | Autoridad tributaria y comprobante electrónico | Documento fuente válido y su validación automática |
| 4 | Impuestos y retenciones en la transacción | Cálculos y comprobantes que acompañan cada pago |
| 5 | Bancarización y medios de pago | Regla que bloquea pagos en efectivo sobre un umbral |
| 6 | Planilla y seguridad social | Conceptos, entidades y declaraciones del flujo de planillas |
| 7 | Anticorrupción y lavado de activos | Controles ISO 37001 exigibles y debida diligencia |
| 8 | Donativos | Requisitos del beneficiario y límite deducible |
| 9 | Datos personales y firma electrónica | Tratamiento de datos de planilla y validez de la aprobación digital |
| 10 | Moneda e indexación | Monedas de la transacción y unidades de ajuste |

Cada dato lleva su nivel de verificación. **V** indica que se confirmó en una fuente enlazada consultada el 10 de noviembre de 2026. **CG** indica conocimiento general: es la mejor referencia disponible, pero debe confirmarse con un profesional local antes de configurar el país. Este documento no es asesoría legal ni tributaria.

## Comparativo de los once países

Los once países exigen comprobante fiscal electrónico, pero difieren en formato, plazo de conservación y régimen de responsabilidad de la empresa. El detalle y el nivel de verificación de cada dato están en la sección de cada país.

| País | Marco contable | Autoridad y comprobante | Formato | Conservación a configurar | IVA general | Responsabilidad de la persona jurídica | Moneda |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Bolivia | Normas locales del CTNAC; NIIF supletoria | SIN; factura en línea | XML | 8 años | 13 % | Penal, sin atenuante por modelo de prevención (Ley 1390) | Boliviano; UFV |
| Perú | NIIF plenas o PYMES | SUNAT; CPE y SIRE | XML UBL 2.1 | 5 años o más | 18 % | Administrativa, con modelo de prevención (Ley 30424) | Sol |
| Argentina | NUA (RT 54); NIIF para emisores | ARCA; factura con CAE | XML y servicios web | 10 años | 21 % | Penal, con programa de integridad (Ley 27.401) | Peso; ajuste por inflación |
| Paraguay | Normas locales convergentes con NIIF | DNIT; SIFEN | XML | 5 años | 10 % | Sin régimen general identificado | Guaraní |
| Ecuador | NIIF plenas o PYMES | SRI; comprobantes en tiempo real | XML | 7 años | 15 % | Penal, con sistema de integridad (COIP) | Dólar |
| Chile | NIIF plenas o PYMES | SII; DTE | XML | 6 años | 19 % | Penal amplia, con modelo de prevención (Leyes 20.393 y 21.595) | Peso; UF |
| Colombia | NIIF en tres grupos | DIAN; factura, nómina y documento soporte | XML UBL 2.1 | 10 años | 19 % | Administrativa, con PTEE y SAGRILAFT | Peso; UVT |
| Panamá | NIIF plenas o PYMES | DGI; SFEP | XML | 5 años | 7 % (ITBMS) | Penal limitada (Código Penal) | Balboa y dólar |
| El Salvador | NIIF plenas o PYMES | DGII; DTE | **JSON** | 10 años | 13 % | Por confirmar | Dólar |
| Uruguay | NIIF para PYMES; plenas para emisores | DGI; CFE | XML | 20 años | 22 % | Sin responsabilidad penal identificada | Peso; UI |
| Costa Rica | NIIF plenas o PYMES | Hacienda; comprobantes 4.4 | XML | 5 años, por confirmar | 13 % | Penal, con modelo de organización (Ley 9699) | Colón |

Tres lecturas del cuadro:

- **Marco contable.** Nueve países aplican NIIF plenas o para PYMES. Bolivia y Argentina mantienen norma local propia, lo que confirma que el sistema debe evidenciar hechos y no proponer tratamientos contables.
- **Conservación.** El rango va de 5 a 20 años. La plataforma debe conservar por país y por tipo de registro, nunca con un plazo único.
- **Incentivo legal al control.** En Perú, Argentina, Ecuador, Chile, Colombia y Costa Rica, un modelo de prevención documentado reduce o elimina la responsabilidad de la empresa. Allí la evidencia del sistema tiene valor de defensa legal.

## Bolivia — jurisdicción inicial

Bolivia es el país con más cambios recientes: la [Ley 1733 de 27 de mayo de 2026](https://regfollower.com/bolivia-enacts-tax-amnesty-and-structural-reforms-under-new-legislation/) redujo la prescripción tributaria y cambia el cálculo del IVA, y el sistema de facturación está en transición. El paquete de Bolivia debe nacer con reglas versionadas por fecha.

| Parámetro | Regla local | Base normativa | Ajuste en la plataforma | Verif. |
| --- | --- | --- | --- | --- |
| 1. Marco contable | Normas de Contabilidad (NC) del CTNAC, del Colegio de Auditores o Contadores Públicos de Bolivia. Las NIIF se aplican en ausencia de norma local | Resoluciones del CTNAC; supervisión de la AEMP; registro en SEPREC | Marco contable configurable como «NC Bolivia con NIIF supletoria» | CG |
| 2. Libros y conservación | Diario, Mayor, Inventarios y Balances; conservación comercial de 5 años. Prescripción tributaria de 4 años, ampliable a 6 por falta de inscripción o régimen incorrecto; antes era de 8 | Código de Comercio, arts. 36 a 65; Ley 2492, arts. 59 y 60, modificados por la Ley 1733 | Conservar 8 años los períodos anteriores a la Ley 1733 mientras se resuelve la discusión sobre su retroactividad; mínimo de 6 años para los nuevos | V (prescripción); CG (comercial) |
| 3. Comprobante electrónico | Servicio de Impuestos Nacionales (SIN). Sistema de Facturación en línea con modalidades electrónica, computarizada y portal web. El cronograma por grupos 9 a 12 fue derogado; el SIN asignará la modalidad | RND 102100000011, vigente; [RND 102600000038 de 30-sep-2026](https://lookuptax.com/tax-changes/bolivia/rnd-102600000038-online-invoicing-deadlines-abrogated) | Validar la factura contra el SIN por su código de autorización; admitir las tres modalidades | V |
| 4. Impuestos y retenciones | IVA del 13 %. La Ley 1733 lo calcula sobre el precio neto y lo muestra separado en la factura, desde el mes siguiente al decreto reglamentario. IT 3 %, IUE 25 %, RC-IVA 13 %. Retenciones de IUE e IT en compras sin factura | Ley 843; Ley 1733; [RND 102600000034 de 1-sep-2026](https://boliviaimpuestos.com/rnd-102600000034-ajustes-facturacion-iva-transparente/), con anexo técnico en construcción y pruebas piloto del 1-oct al 16-nov-2026 | Guardar monto neto e impuesto por separado; regla de cálculo con fecha de vigencia | V (IVA); CG (resto) |
| 5. Bancarización | Pagos desde Bs 50.000 deben respaldarse con documento de pago bancario | DS 27874 y normativa del SIN | Bloqueo de pago en efectivo sobre el umbral; adjunto bancario obligatorio | CG |
| 6. Planilla | Aportes de largo plazo a la Gestora Pública de la Seguridad Social; seguro de salud en una caja; aguinaldo; planillas ante el Ministerio de Trabajo; RC-IVA de dependientes | Ley General del Trabajo; Ley 065 de Pensiones | Conceptos y entidades como catálogo; tasas por confirmar | CG |
| 7. Anticorrupción y lavado | Responsabilidad penal de la persona jurídica por cohecho activo, legitimación de ganancias ilícitas, contratos lesivos y sociedades ficticias. No hay atenuante por modelo de prevención; los mecanismos de prevención aparecen como sanción reparadora | Ley 004 de 31-mar-2010; [Ley 1390 de 27-ago-2021](https://www.lexivox.org/norms/BO-L-N1390.html), arts. 5 Bis, 23 Bis, 23 Ter y 26 Bis a 26 Octies del Código Penal; UIF | Controles ISO 37001 8.3 y 8.4 por buena práctica, no por incentivo legal | V |
| 8. Donativos | Deducibles hasta el 10 % de la utilidad imponible, a entidades sin fines de lucro exentas del IUE | Ley 843, art. 18 | Verificar exención del beneficiario; alerta al acercarse al límite | CG |
| 9. Datos y firma | No hay ley general de datos personales; rige la protección constitucional. Firma digital con validez legal | Constitución, arts. 21 y 130; Ley 164 y DS 1793; ADSIB | Aplicar ISO/IEC 27001 A.5.34 como estándar mínimo | CG |
| 10. Moneda | Boliviano; UFV como unidad de actualización. Hay normativa de 2026 sobre tipo de cambio y diferencia de cambio | RND 102600000026 | Registrar moneda, tipo de cambio y fuente en cada transacción | CG |

Tres decisiones propias de Bolivia:

- **Doble vigencia del IVA.** El sistema debe procesar facturas con IVA incluido y con IVA separado durante la transición, según la fecha de emisión.
- **Compras sin factura.** El flujo de compras necesita una variante con retención y sin crédito fiscal.
- **Bancarización como control de pago.** Es un control legal, no solo de buena práctica; debe ejecutarse antes de autorizar el pago.

## Perú

Perú tiene el esquema más completo de registro electrónico: comprobante, registros de compras y ventas y planilla se reportan a SUNAT. La plataforma debe poder conciliar su evidencia con esos registros.

| Parámetro | Regla local | Base normativa | Ajuste en la plataforma | Verif. |
| --- | --- | --- | --- | --- |
| 1. Marco contable | NIIF oficializadas por el Consejo Normativo de Contabilidad; NIIF plenas o NIIF para PYMES según tamaño | Ley General de Sociedades, art. 223; resoluciones del CNC | Selector de marco por empresa | CG |
| 2. Libros y conservación | Libros y registros electrónicos; conservar 5 años o el plazo de prescripción, el que sea mayor | Código Tributario, art. 87 | Conservación mínima de 5 años, ampliable | CG |
| 3. Comprobante electrónico | Comprobante de pago electrónico (CPE) en el Sistema de Emisión Electrónica, en XML basado en UBL 2.1. Desde el 1-jun-2026 los nuevos inscritos emiten electrónicamente desde su alta. Registros de ventas y compras en el SIRE | [RS 000075-2026/SUNAT, publicada el 30-abr-2026](https://www.vatupdate.com/2026/06/07/peru-expands-e-invoicing-and-sire-requirements-from-june-2026/); RS 155-2017, 279-2019 y 000112-2021 | Validar CPE contra SUNAT; conciliar con el SIRE | V (resolución); CG (formato) |
| 4. Impuestos y retenciones | IGV del 18 %. Detracciones (SPOT), retenciones y percepciones del IGV | Ley del IGV; DL 940 | Paso de detracción en el flujo de pago, con constancia de depósito como evidencia | CG |
| 5. Bancarización | Medios de pago obligatorios desde S/ 2.000 o US$ 500 | Ley 28194 | Bloqueo de efectivo sobre el umbral | CG |
| 6. Planilla | Planilla Electrónica (T-Registro y PLAME); EsSalud; ONP o AFP; CTS; gratificaciones de julio y diciembre | Normas laborales; SUNAFIL | Conceptos y declaraciones como catálogo | CG |
| 7. Anticorrupción y lavado | Responsabilidad administrativa de la persona jurídica; el modelo de prevención exime o atenúa | Ley 30424, modificada por la Ley 31740; UIF-Perú | Los controles ISO 37001 son parte del modelo de prevención: evidencia exportable | CG |
| 8. Donativos | Deducibles hasta el 10 % de la renta neta, a entidades perceptoras de donaciones calificadas por SUNAT | Ley del Impuesto a la Renta, art. 37 | Verificar calificación del beneficiario | CG |
| 9. Datos y firma | Ley de protección de datos con reglamento renovado; firma digital con validez legal | Ley 29733; Ley 27269 | Consentimiento y registro de tratamiento para datos de planilla | CG |
| 10. Moneda | Sol; uso frecuente del dólar | — | Bimoneda con tipo de cambio SBS | CG |

La particularidad de diseño es la **detracción**: parte del pago al proveedor se deposita en su cuenta del Banco de la Nación. El pago se divide en dos movimientos con evidencia distinta.

## Argentina

Argentina combina una norma contable propia nueva, inflación con ajuste contable y el régimen de retenciones más denso de la región. Es el paquete de país más costoso de configurar.

| Parámetro | Regla local | Base normativa | Ajuste en la plataforma | Verif. |
| --- | --- | --- | --- | --- |
| 1. Marco contable | Norma Unificada Argentina de Contabilidad (NUA), obligatoria para ejercicios iniciados desde el 1-ene-2025. NIIF para entidades en oferta pública | [RT 54 de la FACPCE](https://www.cpcesfe2.org.ar/wp-content/uploads/2026/01/2-entrada-en-vigencia.pdf), según adopción de cada consejo profesional; RT 26 | Marco «NUA» o «NIIF» por empresa | V (vigencia en Santa Fe); CG (resto) |
| 2. Libros y conservación | Diario e Inventarios y Balances; conservación de 10 años | Código Civil y Comercial, arts. 320 a 331 | Conservación de 10 años | CG |
| 3. Comprobante electrónico | ARCA, antes AFIP. Factura electrónica con código de autorización (CAE). En 2026 se ampliaron los obligados y se creó la liquidación electrónica mensual, con vigencia escalonada desde el 1-jul-2026 hasta el 1-mar-2027 | RG 1415 y RG 4291; [RG 5866/2026](https://tributum.news/res-gral-5866-2026-arca-emision-de-comprobantes-regimen-informacion-excepciones-eliminaciones-punto-de-venta-y-actividad-vigencia-escalonada/), que sustituye a la RG 5824/2026 | Validar CAE; admitir comprobante mensual por cliente | V |
| 4. Impuestos y retenciones | IVA del 21 %. Retenciones y percepciones de IVA y Ganancias; Ingresos Brutos provincial; impuesto a débitos y créditos bancarios | Ley de IVA; regímenes de retención de ARCA; códigos fiscales provinciales | Motor de retenciones por jurisdicción provincial; certificado de retención como evidencia | CG |
| 5. Bancarización | Pagos sobre un umbral legal deben hacerse por medios bancarios para ser deducibles | Ley 25.345 | Umbral configurable; monto por confirmar | CG |
| 6. Planilla | Libro de Sueldos Digital; declaración de aportes y contribuciones; aguinaldo en dos cuotas | Ley 20.744; normas de ARCA | Conceptos alineados al Libro de Sueldos Digital | CG |
| 7. Anticorrupción y lavado | Responsabilidad penal de la persona jurídica; el programa de integridad adecuado atenúa o exime y es requisito para contratar con el Estado | Ley 27.401, arts. 22 y 23; Ley 25.246; UIF | Evidencia del programa de integridad exportable | CG |
| 8. Donativos | Deducibles hasta el 5 % de la ganancia neta, a entidades exentas reconocidas | Ley de Impuesto a las Ganancias | Verificar reconocimiento de exención | CG |
| 9. Datos y firma | Ley de datos personales con autoridad de control; firma digital con validez legal | Ley 25.326; Ley 25.506 | Registro de bases de datos de personal | CG |
| 10. Moneda | Peso con alta inflación; ajuste por inflación contable; operaciones en dólares | RT 6 y NUA | Registrar moneda y tipo de cambio aplicable; índices como dato maestro | CG |

La particularidad de diseño es que un mismo pago puede llevar **varias retenciones simultáneas** de distinto nivel de gobierno. Cada una genera su propio certificado, que integra el expediente.

## Paraguay

Paraguay está cerrando la obligatoriedad de la factura electrónica en diciembre de 2026 y estrena ley de datos personales. Su carga tributaria y de retenciones es de las más simples del grupo.

| Parámetro | Regla local | Base normativa | Ajuste en la plataforma | Verif. |
| --- | --- | --- | --- | --- |
| 1. Marco contable | Normas de Información Financiera del Consejo de Contadores Públicos del Paraguay, convergentes con NIIF | Resoluciones del Consejo; exigencias de la DNIT | Marco por empresa; confirmar norma aplicable | CG |
| 2. Libros y conservación | Diario e Inventario; conservación de 5 años; prescripción tributaria de 5 años | Ley 1034/83 del Comerciante; Ley 125/91 | Conservación mínima de 5 años | CG |
| 3. Comprobante electrónico | DNIT, antes SET. Documento tributario electrónico en XML dentro del SIFEN, con timbrado y firma digital. Proveedores del Estado obligados desde el 2-ene-2026; grupos designados entre marzo de 2025 y diciembre de 2026. La representación gráfica (KuDE) se conserva al menos 6 meses | [RG 105/2021; RG DNIT 01/2024; RG DNIT 21/2025](https://edicomgroup.com/es/blog/como-es-la-factura-electronica-en-paraguay) | Validar el documento contra el SIFEN; guardar el XML, no solo el KuDE | V |
| 4. Impuestos y retenciones | IVA del 10 %, con tasa reducida del 5 %; IRE del 10 %; retenciones de IVA y renta por agentes designados | Ley 6380/2019 | Retención según condición de agente de la empresa | CG |
| 5. Bancarización | Sin umbral general identificado | — | Umbral interno por política | CG |
| 6. Planilla | Aporte al Instituto de Previsión Social; planillas laborales ante el Ministerio de Trabajo; aguinaldo | Código del Trabajo; carta orgánica del IPS | Conceptos y entidades como catálogo | CG |
| 7. Anticorrupción y lavado | Prevención de lavado supervisada por la SEPRELAD. No se identificó un régimen general de responsabilidad penal de la persona jurídica | Ley 1015/97 y modificatorias | Controles ISO 37001 por buena práctica; punto por confirmar | CG |
| 8. Donativos | Deducibles del IRE con límite reglamentario, a entidades reconocidas | Ley 6380/2019 | Verificar reconocimiento del beneficiario; límite por confirmar | CG |
| 9. Datos y firma | Primera ley integral de datos personales, con agencia de control. Servicios de confianza y firma electrónica | [Ley 7593/2025](https://www.bacn.gov.py/leyes-paraguayas/12924/ley-n-75932025--de-proteccin-de-datos-personales-en-la-repblica-del-paraguay); Ley 6822/2021 | Revisar plazos de adecuación de la nueva ley para datos de planilla | V (existencia de la ley); CG (resto) |
| 10. Moneda | Guaraní; uso frecuente del dólar | — | Bimoneda | CG |

## Ecuador

Ecuador exige NIIF sin norma local intermedia y, desde el 1 de enero de 2026, la transmisión de comprobantes al SRI en tiempo real. La retención en la fuente acompaña casi todo pago.

| Parámetro | Regla local | Base normativa | Ajuste en la plataforma | Verif. |
| --- | --- | --- | --- | --- |
| 1. Marco contable | NIIF plenas o NIIF para PYMES, obligatorias para las compañías bajo control de la Superintendencia de Compañías, Valores y Seguros | Resoluciones de la Superintendencia | Selector NIIF plenas o PYMES | CG |
| 2. Libros y conservación | Conservación de 7 años de documentos y registros | Normativa tributaria del SRI | Conservación de 7 años | CG |
| 3. Comprobante electrónico | SRI. Factura, comprobante de retención y documentos complementarios electrónicos en XML con clave de acceso. Desde el 1-ene-2026 se transmiten al momento de la emisión; antes había hasta cuatro días hábiles | [Resolución del SRI de 27-jun-2025, reformada el 29-jul-2025](https://www.primicias.ec/economia/transmision-facturas-electronicas-sri-obligatoria-enero2026-112780/) | Validar autorización en línea al recibir la factura | V |
| 4. Impuestos y retenciones | IVA del 15 %. Retenciones en la fuente de renta y de IVA en la mayoría de pagos; anexo transaccional | Ley de Régimen Tributario Interno | Comprobante de retención electrónico como parte del expediente de pago | V (tarifa); CG (resto) |
| 5. Bancarización | Pagos sobre US$ 500 deben usar el sistema financiero para ser deducibles | Ley de Régimen Tributario Interno | Bloqueo de efectivo sobre el umbral | CG |
| 6. Planilla | Aportes al IESS; décimo tercero y décimo cuarto; fondos de reserva; participación del 15 % en utilidades | Código del Trabajo; Ley de Seguridad Social | Flujo adicional para el pago de utilidades | CG |
| 7. Anticorrupción y lavado | Responsabilidad penal de la persona jurídica; los sistemas de integridad actúan como atenuante. UAFE como unidad de análisis | Código Orgánico Integral Penal, art. 49 y reformas de 2021 | Evidencia del sistema de integridad exportable | CG |
| 8. Donativos | Por regla general no deducibles, salvo regímenes de incentivo específicos | Ley de Régimen Tributario Interno | Marcar el donativo como gasto no deducible por defecto | CG |
| 9. Datos y firma | Ley orgánica de datos personales con superintendencia propia; firma electrónica con validez legal | Ley Orgánica de Protección de Datos Personales de 2021; Ley de Comercio Electrónico de 2002 | Registro de actividades de tratamiento de planilla | CG |
| 10. Moneda | Dólar estadounidense | — | Moneda única | CG |

## Chile

Chile tiene el régimen de responsabilidad penal empresarial más exigente del grupo y una nueva ley de datos cuya vigencia está en discusión. Aquí los controles de ISO 37001 son defensa legal directa.

| Parámetro | Regla local | Base normativa | Ajuste en la plataforma | Verif. |
| --- | --- | --- | --- | --- |
| 1. Marco contable | NIIF plenas o NIIF para PYMES, adoptadas por el Colegio de Contadores de Chile; la CMF las exige a los regulados | Boletines técnicos y normas de la CMF | Selector NIIF plenas o PYMES | CG |
| 2. Libros y conservación | Conservación de 6 años, que es el plazo ampliado de prescripción | Código Tributario, arts. 17 y 200 | Conservación de 6 años | CG |
| 3. Comprobante electrónico | SII. Documentos tributarios electrónicos (DTE) en XML con timbre electrónico, obligatorios para todos; boleta electrónica; Registro de Compras y Ventas mantenido por el SII | Ley 20.727 y resoluciones del SII | Validar el DTE en el SII; conciliar con el Registro de Compras y Ventas; registrar el acuse de recibo | CG |
| 4. Impuestos y retenciones | IVA del 19 %; retención en boletas de honorarios | Ley sobre Impuesto a las Ventas y Servicios | Variante de flujo para honorarios | CG |
| 5. Bancarización | Sin umbral general para deducibilidad | — | Umbral interno por política | CG |
| 6. Planilla | Cotizaciones declaradas por Previred; Libro de Remuneraciones Electrónico ante la Dirección del Trabajo; cotización del empleador en aumento gradual por la reforma previsional | Código del Trabajo; Ley 21.735 | Conceptos alineados al Libro de Remuneraciones Electrónico | CG |
| 7. Anticorrupción y lavado | Responsabilidad penal de la persona jurídica por un catálogo amplio de delitos económicos; el modelo de prevención de delitos implementado exime. UAF como unidad de análisis | Ley 20.393, reformada por la Ley 21.595; Ley 19.913 | Cada control mapeado al modelo de prevención; evidencia periódica de su eficacia | CG |
| 8. Donativos | Varios regímenes con beneficios y topes distintos | Ley 21.440 y leyes especiales | Selector de régimen de donación con certificado del donatario | CG |
| 9. Datos y firma | Nueva ley de datos con agencia de control, vigente desde el 1-dic-2026. El Ejecutivo presentó el 1-sep-2026 un [proyecto para postergarla al 1-dic-2027](https://www.diarioconstitucional.cl/estudios-juridicos/alerta-legal-proyecto-posterga-entrada-en-vigencia-de-ley-de-proteccion-de-datos-personales-por-carla-illanes/), aún en trámite a mediados de septiembre | Ley 19.628; Ley 21.719; Ley 19.799 de firma electrónica | Diseñar para la Ley 21.719 desde el inicio | V |
| 10. Moneda | Peso; UF y UTM como unidades de indexación | — | UF y UTM como monedas de contrato, con valor diario | CG |

## Colombia

Colombia es el único país del grupo donde la nómina y las compras a no obligados también generan documento electrónico ante la autoridad. Además exige programas formales de ética y de prevención de lavado a las sociedades que superan ciertos umbrales.

| Parámetro | Regla local | Base normativa | Ajuste en la plataforma | Verif. |
| --- | --- | --- | --- | --- |
| 1. Marco contable | Tres grupos: NIIF plenas, NIIF para PYMES y contabilidad simplificada para microempresas | Ley 1314 de 2009; Decreto 2420 de 2015; Consejo Técnico de la Contaduría Pública | Selector de grupo 1, 2 o 3 | CG |
| 2. Libros y conservación | Libros y papeles del comerciante por 10 años. El XML de la factura electrónica se conserva al menos 5 años | Ley 962 de 2005, art. 28; Estatuto Tributario, art. 632 | Conservación de 10 años para el expediente completo | V (XML); CG (libros) |
| 3. Comprobante electrónico | DIAN. Factura electrónica de venta con validación previa y código CUFE; documento equivalente POS electrónico; documento soporte en compras a no obligados (CUDS); registro de eventos RADIAN | [Resolución 000165 de 2023, anexo técnico 1.9 vigente desde el 1-may-2024](https://siemprealdia.co/colombia/impuestos/sistema-de-facturacion-electronica-en-colombia/), y modificatorias; Resolución 000167 de 2021 | Validar CUFE; generar o exigir documento soporte en compras a no obligados; registrar eventos de recepción y aceptación | V |
| 4. Impuestos y retenciones | IVA del 19 %; retención en la fuente de renta, de IVA y de ICA municipal | Estatuto Tributario | Motor de retenciones con dimensión municipal | CG |
| 5. Bancarización | Límites a la deducción de pagos en efectivo | Estatuto Tributario, art. 771-5 | Alerta y límite acumulado de efectivo | CG |
| 6. Planilla | Documento soporte de pago de nómina electrónica (CUNE); aportes por la planilla PILA; parafiscales; prima y cesantías | Resolución 000013 de 2021; normas laborales | El flujo de planilla produce el documento de nómina electrónica como evidencia | V (nómina electrónica); CG (resto) |
| 7. Anticorrupción y lavado | Responsabilidad administrativa de la persona jurídica; Programa de Transparencia y Ética Empresarial (PTEE) y sistema SAGRILAFT obligatorios según umbrales | Ley 1778 de 2016; Ley 2195 de 2022; circulares de la Superintendencia de Sociedades; UIAF | Debida diligencia de contrapartes como paso obligatorio; reportes para el oficial de cumplimiento | CG |
| 8. Donativos | Dan derecho a un descuento tributario, no a deducción, con certificado de la entidad del régimen especial | Estatuto Tributario, art. 257 | Exigir certificado de donación; porcentaje por confirmar | CG |
| 9. Datos y firma | Ley de datos con autoridad en la Superintendencia de Industria y Comercio; mensajes de datos y firma electrónica con validez legal | Ley 1581 de 2012; Ley 527 de 1999 | Autorización de tratamiento para datos de planilla y proveedores | CG |
| 10. Moneda | Peso; UVT como unidad de valor tributario para umbrales | — | Umbrales expresados en UVT, con valor anual | CG |

## Panamá

Panamá opera en dólares, con impuesto territorial y una factura electrónica que desde 2026 obliga a usar proveedor autorizado sobre umbrales bajos. Es un paquete de país sencillo.

| Parámetro | Regla local | Base normativa | Ajuste en la plataforma | Verif. |
| --- | --- | --- | --- | --- |
| 1. Marco contable | NIIF plenas y NIIF para PYMES, adoptadas por la Junta Técnica de Contabilidad | Ley 280 de 2021; resoluciones de la Junta | Selector NIIF plenas o PYMES | CG |
| 2. Libros y conservación | Registros contables conservados 5 años | Código de Comercio; Ley 52 de 2016 | Conservación mínima de 5 años | CG |
| 3. Comprobante electrónico | DGI. Sistema de Facturación Electrónica de Panamá (SFEP), en XML con firma electrónica calificada y código CUFE. Desde el 1-ene-2026, quien emita más de 100 facturas al mes o supere B/. 36.000 anuales debe usar un proveedor autorizado calificado (PAC) | [Ley 256 de 2021; Decreto Ejecutivo 766 de 2020; Resolución 201-6299 de 2025](https://edicomgroup.com/es/blog/estado-factura-electronica-panama) | Validar CUFE; convivir con facturas de equipos fiscales | V |
| 4. Impuestos y retenciones | ITBMS del 7 %; retención de ITBMS por agentes designados; renta territorial | Código Fiscal | Marcar si el gasto es de fuente panameña | CG |
| 5. Bancarización | Sin umbral general de deducibilidad identificado | — | Umbral interno por política | CG |
| 6. Planilla | Cuotas a la Caja de Seguro Social, reformadas en 2025; seguro educativo; riesgos profesionales; décimo tercer mes en tres partidas | Ley 462 de 2025; Código de Trabajo | Conceptos como catálogo; tasas vigentes por confirmar | CG |
| 7. Anticorrupción y lavado | Sanciones penales a la persona jurídica usada para delinquir; régimen de prevención de blanqueo con sujetos obligados no financieros. UAF como unidad de análisis | Código Penal, art. 51; Ley 23 de 2015 | Debida diligencia y registro de beneficiario final de contrapartes | CG |
| 8. Donativos | Deducibles con tope sobre el ingreso gravable, a entidades autorizadas por la DGI | Código Fiscal, art. 697 | Verificar autorización del beneficiario; tope por confirmar | CG |
| 9. Datos y firma | Ley de datos personales con autoridad en la ANTAI; firma electrónica con validez legal | Ley 81 de 2019; Ley 51 de 2008 | Consentimiento y derechos ARCO para datos de planilla | CG |
| 10. Moneda | Balboa a la par del dólar estadounidense | — | Moneda única | CG |

## El Salvador

El Salvador es el único país del grupo cuyo documento tributario electrónico usa JSON en lugar de XML, y el único con un comprobante electrónico específico para donaciones. Exige conservar los documentos 10 años.

| Parámetro | Regla local | Base normativa | Ajuste en la plataforma | Verif. |
| --- | --- | --- | --- | --- |
| 1. Marco contable | NIIF plenas para emisores y NIIF para PYMES para el resto, por acuerdo del Consejo de Vigilancia de la Profesión de Contaduría Pública y Auditoría | Acuerdos del Consejo; Código de Comercio | Selector NIIF plenas o PYMES | CG |
| 2. Libros y conservación | Los documentos electrónicos se conservan al menos 10 años | Código Tributario; Código de Comercio | Conservación de 10 años | V |
| 3. Comprobante electrónico | Ministerio de Hacienda, DGII. Documento tributario electrónico (DTE) en JSON, firmado y con sello de recepción; sin sello no tiene validez. Incorporación por etapas desde 2023, con fecha asignada a cada contribuyente. La versión 2.0 rige desde el 1-dic-2026 | [Decreto Legislativo 487 de 30-ago-2022; Decreto Legislativo 960 de 29-feb-2024](https://edicomgroup.com/es/blog/como-es-la-factura-electronica-en-el-salvador) | Analizador de JSON además de XML; validar sello de recepción; preparar la versión 2.0 | V |
| 4. Impuestos y retenciones | IVA del 13 %; retención y percepción de IVA; pago a cuenta de renta. Datos del receptor obligatorios en facturas desde US$ 25.000 | Código Tributario, arts. 114 y 119-G; Ley de IVA | Comprobante de retención electrónico en el expediente | V (umbral de identificación); CG (resto) |
| 5. Bancarización | Sin umbral general de deducibilidad identificado | — | Umbral interno por política | CG |
| 6. Planilla | ISSS; AFP bajo la ley integral de pensiones; aguinaldo | Ley Integral del Sistema de Pensiones; Código de Trabajo | Conceptos como catálogo | CG |
| 7. Anticorrupción y lavado | Prevención de lavado con sujetos obligados y unidad de investigación financiera en la Fiscalía | Ley Contra el Lavado de Dinero y de Activos | Debida diligencia de contrapartes; alcance penal de la persona jurídica por confirmar | CG |
| 8. Donativos | Deducibles con tope sobre la renta neta. Existe un comprobante de donación electrónico que identifica al donatario | Ley de Impuesto sobre la Renta, art. 32 | Exigir el comprobante de donación electrónico como documento fuente | V (comprobante); CG (tope) |
| 9. Datos y firma | Ley de protección de datos personales de 2024; ley de firma electrónica | Ley para la Protección de Datos Personales; Ley de Firma Electrónica | Revisar obligaciones de la ley de 2024 para datos de planilla | CG |
| 10. Moneda | Dólar estadounidense | — | Moneda única | CG |

## Uruguay

Uruguay tiene el plazo de conservación comercial más largo del grupo y un régimen maduro de comprobantes electrónicos. No se identificó responsabilidad penal de la persona jurídica, pero sí un régimen antilavado amplio.

| Parámetro | Regla local | Base normativa | Ajuste en la plataforma | Verif. |
| --- | --- | --- | --- | --- |
| 1. Marco contable | NIIF para PYMES como norma general; NIIF plenas para emisores de oferta pública y como opción | [Decreto 291/014](https://impo.com.uy/bases/decretos-originales/291-2014); Decreto 124/011; Ley 16.060 | Selector NIIF plenas o PYMES | V (existencia del decreto); CG (alcance) |
| 2. Libros y conservación | Libros de comercio conservados 20 años | Código de Comercio | Conservación de 20 años: el máximo de la plataforma | CG |
| 3. Comprobante electrónico | DGI. Comprobantes fiscales electrónicos (CFE) en XML con constancia de autorización de emisión (CAE): e-Factura, e-Ticket, e-Remito y e-Resguardo. Cobertura casi total desde 2022; nuevos contribuyentes de IVA desde su inscripción a partir de 2025. Formato 25 vigente desde el 3-mar-2026 | [Resolución DGI 798/2012](https://edicomgroup.com/es/blog/como-es-la-factura-electronica-en-uruguay) | Validar CFE; tratar el e-Resguardo como evidencia de retención | V |
| 4. Impuestos y retenciones | IVA del 22 %, con tasa mínima del 10 %; retenciones documentadas con e-Resguardo | Título 10 del Texto Ordenado | Tasas como catálogo | CG |
| 5. Bancarización | Restricciones al uso de efectivo en operaciones de alto monto y pago de remuneraciones por medios electrónicos | Ley 19.210 de inclusión financiera y modificatorias | Umbral en unidades indexadas; monto por confirmar | CG |
| 6. Planilla | Aportes al BPS; Planilla de Trabajo Unificada; aguinaldo en dos pagos; salario vacacional; seguro de accidentes | Normas laborales y del BPS | Conceptos como catálogo | CG |
| 7. Anticorrupción y lavado | Régimen antilavado con sujetos obligados no financieros, supervisados por la SENACLAFT | Ley 19.574; Ley 17.060 | Debida diligencia de contrapartes; ISO 37001 por buena práctica | CG |
| 8. Donativos | Régimen de donaciones especiales con beneficio fiscal para entidades listadas | Texto Ordenado, Título 4 | Verificar que el beneficiario integre la lista | CG |
| 9. Datos y firma | Ley de datos con unidad reguladora; país con nivel adecuado ante la Unión Europea; firma electrónica avanzada | Ley 18.331; Ley 18.600 | Registro de bases de datos | CG |
| 10. Moneda | Peso; unidad indexada (UI) y unidad reajustable (UR) | — | UI y UR como unidades de contrato | CG |

## Costa Rica

Costa Rica renovó su plataforma tributaria y su formato de comprobantes entre septiembre y octubre de 2025. La autoridad ya cruza facturas con declaraciones, así que la conciliación de evidencia tiene valor inmediato.

| Parámetro | Regla local | Base normativa | Ajuste en la plataforma | Verif. |
| --- | --- | --- | --- | --- |
| 1. Marco contable | NIIF plenas y NIIF para PYMES, adoptadas por el Colegio de Contadores Públicos de Costa Rica | Acuerdos del Colegio | Selector NIIF plenas o PYMES | CG |
| 2. Libros y conservación | Conservación del XML, las respuestas de validación y los registros contables; plazo en años por confirmar | Código de Normas y Procedimientos Tributarios; Código de Comercio | Conservación provisional de 5 años | CG |
| 3. Comprobante electrónico | Ministerio de Hacienda, Dirección General de Tributación. Comprobantes en XML versión 4.4, obligatoria desde el 1-sep-2025: factura, factura de compra, notas y recibo electrónico de pago. Nuevos códigos de referencia desde el 1-nov-2026. Plataforma TRIBU-CR en operación desde el 6-oct-2025 | [Resolución MH-DGT-RES-0027-2024; MH-DGT-RES-0001-2025; Decreto Ejecutivo 44739-H](https://siemprealdia.co/costa-rica/impuestos/novedades-en-facturacion-electronica/) | Validar el comprobante y guardar la respuesta de Hacienda; el recibo electrónico de pago es evidencia del cobro | V |
| 4. Impuestos y retenciones | IVA del 13 %, con tarifas reducidas; retenciones de renta en pagos específicos | Ley 9635 | Tasas como catálogo | CG |
| 5. Bancarización | Sin umbral general de deducibilidad identificado | — | Umbral interno por política | CG |
| 6. Planilla | Cargas sociales a la CCSS; póliza de riesgos del trabajo; aguinaldo | Ley Constitutiva de la CCSS; Código de Trabajo | Conceptos como catálogo; tasas por confirmar | CG |
| 7. Anticorrupción y lavado | Responsabilidad penal de la persona jurídica por cohecho y soborno transnacional; el modelo de organización y prevención atenúa. Registro de beneficiarios finales | Ley 9699; Ley 7786 | Evidencia del modelo exportable | CG |
| 8. Donativos | Deducibles con tope sobre la renta neta, a entidades autorizadas | Ley del Impuesto sobre la Renta, art. 8 | Verificar autorización del beneficiario; tope por confirmar | CG |
| 9. Datos y firma | Ley de datos con agencia PRODHAB; firma digital certificada | Ley 8968; Ley 8454 | Consentimiento informado para datos de planilla | CG |
| 10. Moneda | Colón; uso frecuente del dólar | — | Bimoneda | CG |

## Implicaciones de diseño

El paquete de país se compone de siete elementos configurables; ninguno requiere código específico por jurisdicción si se modelan como datos y reglas.

| Elemento del paquete | Contenido | Países que lo tensionan | Norma general que lo respalda |
| --- | --- | --- | --- |
| Catálogo de documentos fuente | Tipos de comprobante válidos, esquema y validador ante la autoridad | El Salvador (JSON); Colombia (documento soporte y nómina); Perú (constancia de detracción) | ISO 15489, 8.2; ISO 21378, 4.9 |
| Motor de impuestos y retenciones | Tasas, bases, retenciones y percepciones con fecha de vigencia | Argentina (multinivel); Ecuador; Colombia (municipal); Bolivia (IVA en transición) | Reglas en DMN 1.5 |
| Regla de medios de pago | Umbral de bancarización y evidencia bancaria exigida | Bolivia; Perú; Ecuador; Uruguay | ISO 37001, 8.3 |
| Catálogo de planilla | Conceptos, entidades de seguridad social y declaraciones | Colombia (nómina electrónica); Chile; Argentina | ISO 5405, 4.4 |
| Calendario de conservación | Plazo por tipo de registro | Uruguay (20 años); Bolivia (cambio de 8 a 4) | ISO 15489, 8.5 |
| Perfil de cumplimiento | Controles anticorrupción exigibles, debida diligencia y reportes | Chile; Colombia; Perú | ISO 37001, 8.2 a 8.7; ISO 37301, 4.5 |
| Monedas y unidades | Moneda funcional, segunda moneda, unidades indexadas y fuente de tipo de cambio | Argentina; Chile (UF); Uruguay (UI); Bolivia (UFV); Colombia (UVT) | ISO 21378, BAS\_Currency |

Cuatro requisitos de arquitectura se derivan del comparativo:

1. **Reglas versionadas por fecha de vigencia.** Bolivia, Argentina, El Salvador y Costa Rica tienen cambios con fecha en los próximos meses. Cada regla lleva vigencia desde y hasta, y la transacción se evalúa con la regla de su fecha.
2. **Validador de comprobantes desacoplado.** Un conector por autoridad tributaria detrás de una interfaz común. El núcleo solo conoce el resultado: válido, rechazado o pendiente.
3. **Expediente con evidencias de terceros.** Certificados de retención, constancias de detracción y comprobantes de donación son documentos fuente de primera clase.
4. **Conservación por el plazo mayor aplicable.** Cuando difieren el plazo comercial y el tributario, se configura el mayor.

Orden de despliegue sugerido, de menor a mayor esfuerzo de configuración después de Bolivia:

1. **Bolivia.** Jurisdicción inicial; obliga a construir el versionado de reglas desde el primer día.
2. **Paraguay, Panamá y Uruguay.** Pocas retenciones y comprobante XML maduro.
3. **Ecuador, Costa Rica y El Salvador.** Agregan retención generalizada, plataforma nueva y formato JSON.
4. **Perú y Chile.** Agregan detracciones, registros electrónicos y modelo de prevención exigente.
5. **Colombia y Argentina.** Nómina electrónica, retenciones multinivel e inflación.

## Límites y verificaciones pendientes

La mayor parte de los datos distintos del comprobante electrónico está marcada CG: son la mejor referencia disponible, no una confirmación. Antes de configurar cada país, un profesional local debe validar su tabla completa.

Pendientes generales:

- [ ] Validar con un contador y un abogado de cada país los parámetros 1, 2, 6, 7 y 8, que en su mayoría son CG.
- [ ] Confirmar tasas de seguridad social y de planilla; se omitieron a propósito porque cambian con frecuencia.
- [ ] Confirmar los umbrales de bancarización de Bolivia, Perú, Ecuador, Argentina y Uruguay.
- [ ] Confirmar topes de deducción de donativos en los once países.

Pendientes por país:

- [ ] **Bolivia:** fecha del decreto reglamentario de la Ley 1733, que activa el IVA sobre precio neto; versión final del anexo técnico de facturación; criterio sobre la retroactividad de la prescripción de 4 años, que el SIN disputa; resoluciones vigentes del CTNAC sobre NIIF y ajuste por inflación; alcance de la RND 102600000026 sobre tipo de cambio.
- [ ] **Perú:** umbrales de tamaño para NIIF plenas; reglamento vigente de la Ley 29733.
- [ ] **Argentina:** adopción de la RT 54 por el consejo profesional de la jurisdicción de cada empresa; umbral vigente de la Ley 25.345.
- [ ] **Paraguay:** existencia de responsabilidad penal de la persona jurídica; plazos de adecuación de la Ley 7593/2025; norma contable exigible.
- [ ] **Ecuador:** número de las resoluciones del SRI sobre transmisión en tiempo real; plazo exacto de conservación.
- [ ] **Chile:** resultado del proyecto que posterga la Ley 21.719 al 1-dic-2027.
- [ ] **Colombia:** porcentaje vigente del descuento por donaciones; umbrales de obligatoriedad de PTEE y SAGRILAFT.
- [ ] **Panamá:** tasas de la Caja de Seguro Social tras la Ley 462 de 2025; plazo de conservación de la factura electrónica.
- [ ] **El Salvador:** fecha asignada de incorporación al DTE para cada empresa; responsabilidad de la persona jurídica.
- [ ] **Uruguay:** umbrales vigentes de la Ley 19.210; plazo tributario de conservación de los CFE.
- [ ] **Costa Rica:** plazo de conservación en años; tipos de comprobante completos de la versión 4.4.

Dos páginas no pudieron abrirse: los análisis de Ferrere sobre la Ley 1733 de Bolivia y sobre la Ley 7593/2025 de Paraguay. Varias fuentes de facturación electrónica son de proveedores comerciales del servicio; se usaron para fechas y números de norma, que deben confirmarse en la publicación oficial.

## Fuentes

Páginas efectivamente abiertas el 10 de noviembre de 2026.

| País | Fuente |
| --- | --- |
| Bolivia | [Ley 1733: amnistía y reformas estructurales (RegFollower)](https://regfollower.com/bolivia-enacts-tax-amnesty-and-structural-reforms-under-new-legislation/) |
| Bolivia | [Prescripción según la Ley 1733 (Bolivia Impuestos)](https://boliviaimpuestos.com/prescripcion-segun-ley-1733/) |
| Bolivia | [RND 102600000034: ajustes al sistema de facturación (Bolivia Impuestos)](https://boliviaimpuestos.com/rnd-102600000034-ajustes-facturacion-iva-transparente/) |
| Bolivia | [RND 102600000038: plazos de facturación en línea derogados (Lookuptax)](https://lookuptax.com/tax-changes/bolivia/rnd-102600000038-online-invoicing-deadlines-abrogated) |
| Bolivia | [Reformas tributarias del gobierno de Rodrigo Paz (eju.tv)](https://eju.tv/2026/02/bolivia-reformas-tributarias-del-gobierno-de-rodrigo-paz/) |
| Bolivia | [Ley 1390 de 27 de agosto de 2021 (Lexivox)](https://www.lexivox.org/norms/BO-L-N1390.html) |
| Perú | [Ampliación de la factura electrónica y del SIRE desde junio de 2026 (VATupdate)](https://www.vatupdate.com/2026/06/07/peru-expands-e-invoicing-and-sire-requirements-from-june-2026/) |
| Argentina | [Entrada en vigencia de la RT 54 (CPCE Santa Fe)](https://www.cpcesfe2.org.ar/wp-content/uploads/2026/01/2-entrada-en-vigencia.pdf) |
| Argentina | [RG 5866/2026 de ARCA (Tributum)](https://tributum.news/res-gral-5866-2026-arca-emision-de-comprobantes-regimen-informacion-excepciones-eliminaciones-punto-de-venta-y-actividad-vigencia-escalonada/) |
| Paraguay | [Factura electrónica en Paraguay (EDICOM)](https://edicomgroup.com/es/blog/como-es-la-factura-electronica-en-paraguay) |
| Paraguay | [Ley 7593/2025 de protección de datos personales (Biblioteca del Congreso)](https://www.bacn.gov.py/leyes-paraguayas/12924/ley-n-75932025--de-proteccin-de-datos-personales-en-la-repblica-del-paraguay) — solo título en resultados de búsqueda |
| Ecuador | [Transmisión de facturas en tiempo real desde enero de 2026 (Primicias)](https://www.primicias.ec/economia/transmision-facturas-electronicas-sri-obligatoria-enero2026-112780/) |
| Chile | [Proyecto que posterga la Ley 21.719 (Diario Constitucional)](https://www.diarioconstitucional.cl/estudios-juridicos/alerta-legal-proyecto-posterga-entrada-en-vigencia-de-ley-de-proteccion-de-datos-personales-por-carla-illanes/) |
| Colombia | [Sistema de facturación electrónica 2026 (Siempre al Día)](https://siemprealdia.co/colombia/impuestos/sistema-de-facturacion-electronica-en-colombia/) |
| Panamá | [Factura electrónica en Panamá (EDICOM)](https://edicomgroup.com/es/blog/estado-factura-electronica-panama) |
| El Salvador | [Factura electrónica en El Salvador (EDICOM)](https://edicomgroup.com/es/blog/como-es-la-factura-electronica-en-el-salvador) |
| Uruguay | [Factura electrónica en Uruguay (EDICOM)](https://edicomgroup.com/es/blog/como-es-la-factura-electronica-en-uruguay) |
| Uruguay | [Decreto 291/014 (IMPO)](https://impo.com.uy/bases/decretos-originales/291-2014) — solo título en resultados de búsqueda |
| Costa Rica | [Facturación electrónica 4.4 (Siempre al Día)](https://siemprealdia.co/costa-rica/impuestos/novedades-en-facturacion-electronica/) |
| General | [Compendio normativo de referencia — Gobernanza contable](https://claude.ai/artifact/4AurnU8vMK7ZgjCf8D9y6Q) |
