import type { CodigoRegla, FlujoDef, ModoDecision, PasoDef } from '@gobernanza/motor';

export interface PlantillaBo {
  nombre: string;
  familia: 'costo' | 'ingreso';
  tratamientoFiscal: 'iva' | 'sin_iva';
  codigoApqc: string | null;
  version: number;
  descripcion: string;
  pasos: readonly PasoDef[];
}

/** Paso de la plantilla con la forma `Paso` del contrato (importes en Bs, sin `orden`). */
export type PasoContrato = Record<string, unknown>;

// Normas legales sin edición ni cláusula en Referencia/: se citan «por confirmar» (D12).
const RND_FACTURACION = 'RND 102100000011:por confirmar, por confirmar';
const DS_BANCARIZACION = 'DS 27874:por confirmar, por confirmar';
const LEY_843 = 'Ley 843:por confirmar, por confirmar';
const LEY_843_DONATIVOS = 'Ley 843:por confirmar, art. 18';

const iso = (n: string, ed: string, cl: string): string => `ISO ${n}:${ed}, ${cl}`;
const ISO9001 = (cl: string): string => iso('9001', '2026', cl);
const ISO37001 = (cl: string): string => iso('37001', '2025', cl);
const ISO21378 = (cl: string): string => iso('21378', '2019', cl);
const ISO5405 = (cl: string): string => iso('5405', '2024', cl);
const ISO15489 = (cl: string): string => iso('15489-1', '2016', cl);
const COSO = (n: number): string => `COSO:2013, principio ${n}`;
const APQC = (cl: string): string => `APQC PCF:8.0, ${cl}`;

const NOMBRES_REGLA: Record<CodigoRegla, string> = {
  presupuesto: 'Control presupuestario',
  contraparte: 'Verificar contraparte en el maestro',
  documento: 'Validar documento fiscal',
  expediente: 'Verificar expediente completo',
  bancarizacion: 'Regla de bancarización',
  impuestos: 'Calcular impuestos y retenciones',
};

type SinOrden = Omit<PasoDef, 'orden'>;

const base = (nombre: string, tipo: PasoDef['tipo'], norma: string): SinOrden => ({
  nombre,
  tipo,
  rol: null,
  norma,
  evidenciaExigida: null,
  regla: null,
  modo: null,
  autonomia: null,
  autonomiaLimite: null,
  criterios: null,
  configuracion: {},
});

const manual = (
  nombre: string,
  rol: string,
  norma: string,
  evidencia: string,
  pago = false,
): SinOrden => ({
  ...base(nombre, 'manual', norma),
  rol,
  evidenciaExigida: evidencia,
  configuracion: pago ? { pago: true } : {},
});

const auto = (regla: CodigoRegla, norma: string, nombre?: string): SinOrden => ({
  ...base(nombre ?? NOMBRES_REGLA[regla], 'automatico', norma),
  regla,
});

const decision = (
  nombre: string,
  rol: string | null,
  norma: string,
  modo: ModoDecision,
  criterios: string,
  agente?: { autonomia: 'recomienda' | 'decide'; limiteCentavos: number },
): SinOrden => ({
  ...base(nombre, 'decision', norma),
  rol,
  modo,
  criterios,
  autonomia: agente?.autonomia ?? null,
  autonomiaLimite: agente?.limiteCentavos ?? null,
});

const registro = (concepto: string, debe: string, haber: string): SinOrden => ({
  ...base('Registro en tabla unificada', 'registro', ISO21378('4.5')),
  configuracion: { concepto, debe, haber },
});

const numerar = (pasos: readonly SinOrden[]): PasoDef[] =>
  pasos.map((p, i) => ({ ...p, orden: i + 1 }));

export const PLANTILLAS_BO: readonly PlantillaBo[] = [
  {
    nombre: 'Compras a pago',
    familia: 'costo',
    tratamientoFiscal: 'iva',
    codigoApqc: '9.6.1',
    version: 1,
    descripcion: 'Solicitud, orden, recepción, factura y pago a proveedores.',
    pasos: numerar([
      manual('Solicitud de compra', 'Solicitante', ISO9001('8.4'), 'Solicitud de compra'),
      auto('presupuesto', APQC('9.1')),
      auto('contraparte', ISO37001('8.2'), 'Verificar proveedor en el maestro'),
      decision(
        'Aprobación de la compra',
        null,
        ISO37001('5.3.3'),
        'matriz',
        'Necesidad justificada, presupuesto y proveedor verificado',
      ),
      manual('Orden de compra', 'Compras', ISO21378('4.9'), 'Orden de compra'),
      manual('Recepción conforme', 'Almacén', ISO21378('4.9'), 'Nota de recepción'),
      manual('Registro de factura', 'Contabilidad', ISO21378('4.9'), 'Factura del proveedor'),
      auto('documento', RND_FACTURACION),
      auto('expediente', COSO(10), 'Conciliación a tres vías'),
      auto('bancarizacion', DS_BANCARIZACION),
      auto('impuestos', LEY_843),
      decision(
        'Autorización de pago',
        'Gerente financiero',
        ISO37001('8.3'),
        'agente',
        'Expediente completo, medio de pago bancario y proveedor verificado',
        { autonomia: 'recomienda', limiteCentavos: 0 },
      ),
      manual('Pago al proveedor', 'Tesorería', ISO21378('4.8'), 'Comprobante de pago', true),
      registro('Compra de bienes o servicios', 'Gastos / Inventarios', 'Bancos'),
    ]),
  },
  {
    nombre: 'Gastos y rendiciones',
    familia: 'costo',
    tratamientoFiscal: 'iva',
    codigoApqc: '9.6.2',
    version: 1,
    descripcion: 'Fondos a rendir, gastos menores y su rendición documentada.',
    pasos: numerar([
      manual('Solicitud de fondo', 'Solicitante', COSO(12), 'Solicitud de fondo'),
      decision(
        'Aprobación del jefe de área',
        'Jefe de área',
        COSO(10),
        'humano',
        'Gasto propio de la actividad y dentro del presupuesto del área',
      ),
      // D14: la entrega del fondo no se marca como pago; queda anotada para el profesional.
      manual('Entrega del fondo', 'Tesorería', APQC('9.7'), 'Comprobante de entrega'),
      manual('Rendición con respaldos', 'Solicitante', ISO15489('5.2.2'), 'Facturas y recibos'),
      auto('documento', RND_FACTURACION),
      auto('impuestos', LEY_843),
      decision(
        'Revisión de la rendición',
        'Contabilidad',
        ISO37001('8.3'),
        'agente',
        'Respaldos completos y gasto coherente con la solicitud',
        { autonomia: 'decide', limiteCentavos: 200000 },
      ),
      registro('Gasto operativo rendido', 'Gastos operativos', 'Fondos a rendir'),
    ]),
  },
  {
    nombre: 'Planillas',
    familia: 'costo',
    tratamientoFiscal: 'sin_iva',
    codigoApqc: '9.5',
    version: 1,
    descripcion: 'Novedades, planilla de sueldos, aprobación y pago.',
    pasos: numerar([
      manual('Novedades del mes', 'RRHH', ISO5405('4.4'), 'Reporte de novedades'),
      manual('Planilla de sueldos', 'RRHH', ISO5405('4.4'), 'Planilla de sueldos'),
      auto('documento', COSO(13), 'Validar número de planilla'),
      auto('expediente', COSO(10)),
      decision(
        'Aprobación de la planilla',
        null,
        COSO(3),
        'matriz',
        'Planilla conciliada con novedades y contratos vigentes',
      ),
      auto('bancarizacion', DS_BANCARIZACION),
      manual('Pago de sueldos', 'Tesorería', ISO21378('4.8'), 'Comprobante de pago', true),
      registro('Sueldos y cargas sociales', 'Sueldos y cargas sociales', 'Bancos'),
    ]),
  },
  {
    nombre: 'Donativos',
    familia: 'costo',
    tratamientoFiscal: 'sin_iva',
    codigoApqc: null,
    version: 1,
    descripcion: 'Autorización elevada y registro de donaciones.',
    pasos: numerar([
      manual('Solicitud de donativo', 'Solicitante', ISO37001('8.7'), 'Solicitud del beneficiario'),
      auto('contraparte', ISO37001('8.2'), 'Verificar beneficiario y su exención'),
      manual(
        'Declaración de conflicto de interés',
        'Jefe de área',
        ISO37001('5.3.3'),
        'Declaración firmada',
      ),
      decision(
        'Aprobación de gerencia general',
        'Gerente general',
        ISO37001('8.7'),
        'humano',
        'Beneficiario verificado, sin conflicto de interés y dentro del límite deducible',
      ),
      auto('bancarizacion', DS_BANCARIZACION),
      manual('Pago del donativo', 'Tesorería', ISO37001('8.3'), 'Comprobante de pago', true),
      manual('Recibo del beneficiario', 'Contabilidad', ISO15489('5.2.2'), 'Recibo de donación'),
      auto('documento', LEY_843_DONATIVOS, 'Validar recibo de donación'),
      registro('Donación otorgada', 'Donaciones', 'Bancos'),
    ]),
  },
  {
    nombre: 'Inversión en activos',
    familia: 'costo',
    tratamientoFiscal: 'iva',
    codigoApqc: '9.4',
    version: 1,
    descripcion: 'Aprobación de capital, adquisición y alta del activo.',
    pasos: numerar([
      manual('Solicitud de inversión', 'Solicitante', APQC('9.1'), 'Justificación de la inversión'),
      auto('presupuesto', APQC('9.1'), 'Control del presupuesto de capital'),
      auto('contraparte', ISO37001('8.2'), 'Verificar proveedor en el maestro'),
      decision(
        'Aprobación de la inversión',
        null,
        COSO(3),
        'matriz',
        'Retorno esperado y disponibilidad de presupuesto de capital',
      ),
      manual('Orden de compra', 'Compras', ISO21378('4.9'), 'Orden de compra'),
      manual('Recepción y alta del activo', 'Contabilidad', ISO21378('4.11'), 'Acta de recepción'),
      manual('Registro de factura', 'Contabilidad', ISO21378('4.9'), 'Factura del proveedor'),
      auto('documento', RND_FACTURACION),
      auto('bancarizacion', DS_BANCARIZACION),
      auto('impuestos', LEY_843),
      manual('Pago al proveedor', 'Tesorería', ISO21378('4.8'), 'Comprobante de pago', true),
      registro('Alta de activo fijo', 'Activo fijo', 'Bancos'),
    ]),
  },
  {
    nombre: 'Venta a cobro',
    familia: 'ingreso',
    tratamientoFiscal: 'iva',
    codigoApqc: '9.2',
    version: 1,
    descripcion: 'Pedido, crédito, entrega, facturación y cobranza.',
    pasos: numerar([
      manual('Pedido del cliente', 'Ventas', ISO21378('4.7'), 'Pedido'),
      auto('contraparte', ISO37001('8.2'), 'Verificar cliente en el maestro'),
      decision(
        'Aprobación de crédito',
        'Gerente financiero',
        COSO(10),
        'agente',
        'Cliente verificado y sin observaciones',
        { autonomia: 'decide', limiteCentavos: 1000000 },
      ),
      manual('Entrega', 'Almacén', ISO21378('4.7'), 'Nota de entrega'),
      manual('Emisión de factura', 'Contabilidad', ISO21378('4.7'), 'Factura emitida'),
      auto('documento', RND_FACTURACION),
      auto('impuestos', LEY_843),
      manual('Cobro', 'Tesorería', ISO21378('4.6'), 'Comprobante de cobro'),
      registro('Venta de bienes o servicios', 'Bancos', 'Ingresos por ventas'),
    ]),
  },
  {
    nombre: 'Intereses e inversiones financieras',
    familia: 'ingreso',
    tratamientoFiscal: 'sin_iva',
    codigoApqc: '9.7',
    version: 1,
    descripcion: 'Rendimientos de tesorería con respaldo del instrumento.',
    pasos: numerar([
      manual('Registro del rendimiento', 'Tesorería', APQC('9.7'), 'Extracto o liquidación'),
      auto('documento', COSO(13), 'Validar número de extracto'),
      auto('expediente', COSO(10)),
      decision(
        'Aprobación del gerente financiero',
        'Gerente financiero',
        COSO(16),
        'humano',
        'Importe conciliado con el extracto del instrumento',
      ),
      registro('Intereses ganados', 'Bancos', 'Ingresos financieros'),
    ]),
  },
];

export function flujoDePlantilla(p: PlantillaBo): FlujoDef {
  return {
    nombre: p.nombre,
    version: p.version,
    familia: p.familia,
    tratamientoFiscal: p.tratamientoFiscal,
    pasos: p.pasos,
  };
}

/** Paso con la forma del contrato: sin `orden`, sin nulos, importes en Bs y `autonomia` en `configuracion`. */
export function pasoAContrato(p: PasoDef): PasoContrato {
  const configuracion: Record<string, unknown> = { ...p.configuracion };
  if (p.autonomia !== null) configuracion.autonomia = p.autonomia;
  const salida: PasoContrato = { nombre: p.nombre, tipo: p.tipo };
  if (p.rol !== null) salida.rol = p.rol;
  salida.norma = p.norma;
  if (p.evidenciaExigida !== null) salida.evidenciaExigida = p.evidenciaExigida;
  if (p.regla !== null) salida.regla = p.regla;
  if (p.modo !== null) salida.modo = p.modo;
  if (p.autonomiaLimite !== null) salida.autonomiaLimite = p.autonomiaLimite / 100;
  if (p.criterios !== null) salida.criterios = p.criterios;
  salida.configuracion = configuracion;
  return salida;
}
