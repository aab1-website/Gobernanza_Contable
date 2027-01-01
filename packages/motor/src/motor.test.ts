import { describe, expect, it } from 'vitest';
import {
  FORMATO_NORMA,
  SIN_AGENTE,
  aplicar,
  pendienteDe,
  validarFlujo,
  type AccionNueva,
  type AccionPrevia,
  type Actor,
  type CodigoControl,
  type CodigoRegla,
  type DatosInstancia,
  type Entorno,
  type EvaluadorAgente,
  type Evento,
  type FlujoDef,
  type Instancia,
  type PasoDef,
  type Pendiente,
  type PuertoReglas,
  type ReglaAutoridad,
  type ResultadoMotor,
  type ResultadoRegla,
} from './index.js';

/* ---------- los 7 flujos del prototipo como datos de prueba (importes en centavos) ---------- */

const N = {
  iso9001: 'ISO 9001:2026, 8.4',
  apqc91: 'APQC PCF:8.0, 9.1',
  apqc97: 'APQC PCF:8.0, 9.7',
  iso37001_532: 'ISO 37001:2025, 5.3.3',
  iso37001_82: 'ISO 37001:2025, 8.2',
  iso37001_83: 'ISO 37001:2025, 8.3',
  iso37001_87: 'ISO 37001:2025, 8.7',
  pur: 'ISO 21378:2019, 4.9',
  ap: 'ISO 21378:2019, 4.8',
  gl: 'ISO 21378:2019, 4.5',
  sal: 'ISO 21378:2019, 4.7',
  ar: 'ISO 21378:2019, 4.6',
  ppe: 'ISO 21378:2019, 4.11',
  pay: 'ISO 5405:2024, 4.4',
  reg: 'ISO 15489-1:2016, 5.2.2',
  coso3: 'COSO:2013, principio 3',
  coso10: 'COSO:2013, principio 10',
  coso12: 'COSO:2013, principio 12',
  coso13: 'COSO:2013, principio 13',
  coso16: 'COSO:2013, principio 16',
  rnd: 'RND 102100000011:por confirmar, por confirmar',
  ds: 'DS 27874:por confirmar, por confirmar',
  ley843: 'Ley 843:por confirmar, por confirmar',
};

type Extra = Partial<PasoDef>;
const base = (nombre: string, tipo: PasoDef['tipo'], norma: string, extra: Extra): PasoDef => ({
  orden: 0,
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
  ...extra,
});
const manual = (
  n: string,
  rol: string,
  norma: string,
  evid: string,
  config: PasoDef['configuracion'] = {},
) => base(n, 'manual', norma, { rol, evidenciaExigida: evid, configuracion: config });
const auto = (regla: CodigoRegla, nombre: string, norma: string) =>
  base(nombre, 'automatico', norma, { regla });
const decision = (n: string, norma: string, extra: Extra) =>
  base(n, 'decision', norma, { criterios: 'Criterios de la decisión', ...extra });
const registro = (concepto: string, debe: string, haber: string) =>
  base('Registro en tabla unificada', 'registro', N.gl, {
    configuracion: { concepto, debe, haber },
  });

const numerar = (pasos: PasoDef[]): PasoDef[] => pasos.map((p, i) => ({ ...p, orden: i + 1 }));
const flujo = (
  nombre: string,
  familia: FlujoDef['familia'],
  tratamientoFiscal: FlujoDef['tratamientoFiscal'],
  pasos: PasoDef[],
): FlujoDef => ({ nombre, version: 1, familia, tratamientoFiscal, pasos: numerar(pasos) });

const comprasAPago = flujo('Compras a pago', 'costo', 'iva', [
  manual('Solicitud de compra', 'Solicitante', N.iso9001, 'Solicitud de compra'),
  auto('presupuesto', 'Control presupuestario', N.apqc91),
  auto('contraparte', 'Verificar proveedor en el maestro', N.iso37001_82),
  decision('Aprobación de la compra', N.iso37001_532, { modo: 'matriz' }),
  manual('Orden de compra', 'Compras', N.pur, 'Orden de compra'),
  manual('Recepción conforme', 'Almacén', N.pur, 'Nota de recepción'),
  manual('Registro de factura', 'Contabilidad', N.pur, 'Factura del proveedor'),
  auto('documento', 'Validar documento fiscal', N.rnd),
  auto('expediente', 'Conciliación a tres vías', N.coso10),
  auto('bancarizacion', 'Regla de bancarización', N.ds),
  auto('impuestos', 'Calcular impuestos y retenciones', N.ley843),
  decision('Autorización de pago', N.iso37001_83, {
    modo: 'agente',
    rol: 'Gerente financiero',
    autonomia: 'recomienda',
    autonomiaLimite: 0,
  }),
  manual('Pago al proveedor', 'Tesorería', N.ap, 'Comprobante de pago', { pago: true }),
  registro('Compra de bienes o servicios', 'Gastos / Inventarios', 'Bancos'),
]);

const gastos = flujo('Gastos y rendiciones', 'costo', 'iva', [
  manual('Solicitud de fondo', 'Solicitante', N.coso12, 'Solicitud de fondo'),
  decision('Aprobación del jefe de área', N.coso10, { modo: 'humano', rol: 'Jefe de área' }),
  manual('Entrega del fondo', 'Tesorería', N.apqc97, 'Comprobante de entrega'),
  manual('Rendición con respaldos', 'Solicitante', N.reg, 'Facturas y recibos'),
  auto('documento', 'Validar documento fiscal', N.rnd),
  auto('impuestos', 'Calcular impuestos y retenciones', N.ley843),
  decision('Revisión de la rendición', N.iso37001_83, {
    modo: 'agente',
    rol: 'Contabilidad',
    autonomia: 'decide',
    autonomiaLimite: 200000,
  }),
  registro('Gasto operativo rendido', 'Gastos operativos', 'Fondos a rendir'),
]);

const planillas = flujo('Planillas', 'costo', 'sin_iva', [
  manual('Novedades del mes', 'RRHH', N.pay, 'Reporte de novedades'),
  manual('Planilla de sueldos', 'RRHH', N.pay, 'Planilla de sueldos'),
  auto('documento', 'Validar número de planilla', N.coso13),
  auto('expediente', 'Verificar expediente completo', N.coso10),
  decision('Aprobación de la planilla', N.coso3, { modo: 'matriz' }),
  auto('bancarizacion', 'Regla de bancarización', N.ds),
  manual('Pago de sueldos', 'Tesorería', N.ap, 'Comprobante de pago', { pago: true }),
  registro('Sueldos y cargas sociales', 'Sueldos y cargas sociales', 'Bancos'),
]);

const donativos = flujo('Donativos', 'costo', 'sin_iva', [
  manual('Solicitud de donativo', 'Solicitante', N.iso37001_87, 'Solicitud del beneficiario'),
  auto('contraparte', 'Verificar beneficiario y su exención', N.iso37001_82),
  manual(
    'Declaración de conflicto de interés',
    'Jefe de área',
    N.iso37001_532,
    'Declaración firmada',
  ),
  decision('Aprobación de gerencia general', N.iso37001_87, {
    modo: 'humano',
    rol: 'Gerente general',
  }),
  auto('bancarizacion', 'Regla de bancarización', N.ds),
  manual('Pago del donativo', 'Tesorería', N.iso37001_83, 'Comprobante de pago', { pago: true }),
  manual('Recibo del beneficiario', 'Contabilidad', N.reg, 'Recibo de donación'),
  auto('documento', 'Validar recibo de donación', N.ley843),
  registro('Donación otorgada', 'Donaciones', 'Bancos'),
]);

const inversion = flujo('Inversión en activos', 'costo', 'iva', [
  manual('Solicitud de inversión', 'Solicitante', N.apqc91, 'Justificación de la inversión'),
  auto('presupuesto', 'Control del presupuesto de capital', N.apqc91),
  auto('contraparte', 'Verificar proveedor en el maestro', N.iso37001_82),
  decision('Aprobación de la inversión', N.coso3, { modo: 'matriz' }),
  manual('Orden de compra', 'Compras', N.pur, 'Orden de compra'),
  manual('Recepción y alta del activo', 'Contabilidad', N.ppe, 'Acta de recepción'),
  manual('Registro de factura', 'Contabilidad', N.pur, 'Factura del proveedor'),
  auto('documento', 'Validar documento fiscal', N.rnd),
  auto('bancarizacion', 'Regla de bancarización', N.ds),
  auto('impuestos', 'Calcular impuestos y retenciones', N.ley843),
  manual('Pago al proveedor', 'Tesorería', N.ap, 'Comprobante de pago', { pago: true }),
  registro('Alta de activo fijo', 'Activo fijo', 'Bancos'),
]);

const venta = flujo('Venta a cobro', 'ingreso', 'iva', [
  manual('Pedido del cliente', 'Ventas', N.sal, 'Pedido'),
  auto('contraparte', 'Verificar cliente en el maestro', N.iso37001_82),
  decision('Aprobación de crédito', N.coso10, {
    modo: 'agente',
    rol: 'Gerente financiero',
    autonomia: 'decide',
    autonomiaLimite: 1000000,
  }),
  manual('Entrega', 'Almacén', N.sal, 'Nota de entrega'),
  manual('Emisión de factura', 'Contabilidad', N.sal, 'Factura emitida'),
  auto('documento', 'Validar documento fiscal', N.rnd),
  auto('impuestos', 'Calcular impuestos y retenciones', N.ley843),
  manual('Cobro', 'Tesorería', N.ar, 'Comprobante de cobro'),
  registro('Venta de bienes o servicios', 'Bancos', 'Ingresos por ventas'),
]);

const intereses = flujo('Intereses e inversiones financieras', 'ingreso', 'sin_iva', [
  manual('Registro del rendimiento', 'Tesorería', N.apqc97, 'Extracto o liquidación'),
  auto('documento', 'Validar número de extracto', N.coso13),
  auto('expediente', 'Verificar expediente completo', N.coso10),
  decision('Aprobación del gerente financiero', N.coso16, {
    modo: 'humano',
    rol: 'Gerente financiero',
  }),
  registro('Intereses ganados', 'Bancos', 'Ingresos financieros'),
]);

const datos = (importeBs: number, extra: Partial<DatosInstancia> = {}): DatosInstancia => ({
  descripcion: 'Operación de prueba',
  contraparte: 'Contraparte de prueba',
  importe: importeBs * 100,
  documentoNumero: '4521',
  fechaDocumento: '2026-11-03',
  medioPago: 'transferencia',
  conFactura: true,
  tipoCompra: 'bien',
  contraparteVerificada: true,
  dentroPresupuesto: true,
  ...extra,
});

const SIETE: [string, FlujoDef, DatosInstancia][] = [
  ['Compras a pago', comprasAPago, datos(18500)],
  ['Gastos y rendiciones', gastos, datos(1450)],
  ['Planillas', planillas, datos(96300)],
  ['Donativos', donativos, datos(8000)],
  ['Inversión en activos', inversion, datos(120000)],
  ['Venta a cobro', venta, datos(42000)],
  ['Intereses e inversiones financieras', intereses, datos(2140)],
];

/* ---------- apoyos ---------- */

const matriz: ReglaAutoridad[] = [
  { familia: 'costo', desde: 0, hasta: 500000, rol: 'Jefe de área' },
  { familia: 'costo', desde: 500000, hasta: 5000000, rol: 'Gerente financiero' },
  { familia: 'costo', desde: 5000000, hasta: null, rol: 'Gerente general' },
  { familia: 'ingreso', desde: 0, hasta: 2000000, rol: 'Jefe de área' },
  { familia: 'ingreso', desde: 2000000, hasta: null, rol: 'Gerente financiero' },
];

function reglasFalsas(sobre: Partial<Record<CodigoRegla, ResultadoRegla>> = {}): PuertoReglas {
  return {
    evaluar: (regla, ctx) => {
      const fija = sobre[regla];
      if (fija) return fija;
      if (regla === 'bancarizacion' && ctx.instancia.datos.medioPago === 'efectivo') {
        return { conforme: false, fundamento: 'Pago en efectivo sobre el umbral.' };
      }
      return { conforme: true, fundamento: `Regla ${regla} conforme.`, datos: { regla } };
    },
  };
}

const entorno = (extra: Partial<Entorno> = {}): Entorno => ({
  matriz,
  topeAgenteEmpresa: 100000000,
  topeAgenteGlobal: 100000000,
  reglas: reglasFalsas(),
  agente: SIN_AGENTE,
  ...extra,
});

const actor = (usuarioId: string, roles: string[]): Actor => ({
  usuarioId,
  nombre: usuarioId,
  roles,
});
const SOLICITANTE = actor('u-sol', ['Solicitante']);
const EVIDENCIA = { tipo: 'documento', nombre: 'respaldo.pdf', sha256: 'a'.repeat(64) };
const FUNDAMENTO = 'Cumple los criterios definidos para el paso.';

const aPrevia = (a: AccionNueva): AccionPrevia => {
  const ev = a.datos['evidencias'];
  return {
    pasoOrden: a.pasoOrden,
    resultado: a.resultado,
    usuarioId: a.usuarioId,
    evidencias: Array.isArray(ev) ? (ev as AccionPrevia['evidencias']) : [],
  };
};

interface Estado {
  f: FlujoDef;
  instancia: Instancia;
  previas: AccionPrevia[];
  acciones: AccionNueva[];
  pendiente: Pendiente | null;
  cierre: { pasoOrden: number } | null;
}

function exitoso(r: ResultadoMotor): Extract<ResultadoMotor, { ok: true }> {
  if (!r.ok) throw new Error(`Se esperaba éxito y falló: ${r.error} (${r.mensaje})`);
  return r;
}

function paso(e: Estado, previas = e.previas, ev: Evento, en: Entorno): Estado {
  const r = exitoso(aplicar(e.f, e.instancia, previas, ev, en));
  return {
    f: e.f,
    instancia: r.instancia,
    previas: [...previas, ...r.acciones.map(aPrevia)],
    acciones: [...e.acciones, ...r.acciones],
    pendiente: r.pendiente,
    cierre: r.cierre,
  };
}

function iniciar(f: FlujoDef, d: DatosInstancia, en: Entorno = entorno()): Estado {
  const primero = f.pasos[0];
  const instancia: Instancia = {
    estado: 'en_curso',
    pasoActual: primero ? primero.orden : 0,
    solicitanteId: 'u-sol',
    datos: d,
  };
  const vacio: Estado = { f, instancia, previas: [], acciones: [], pendiente: null, cierre: null };
  return paso(vacio, [], { tipo: 'iniciar', actor: SOLICITANTE }, en);
}

/** Actúa sobre lo pendiente: ejecuta el paso manual o aprueba la decisión, con una persona del rol exigido. */
function actuar(e: Estado, en: Entorno): Estado {
  const p = e.pendiente;
  if (!p) throw new Error('nada pendiente');
  if (p.rolExigido === null) throw new Error('pendiente sin rol');
  const quien = actor(`u-${p.rolExigido}`, [p.rolExigido]);
  const def = e.f.pasos.find((x) => x.orden === p.pasoOrden);
  if (p.tipo === 'manual') {
    return paso(
      e,
      e.previas,
      {
        tipo: 'ejecutar_manual',
        actor: quien,
        nota: 'Ejecutado según procedimiento.',
        evidencias: def?.evidenciaExigida ? [EVIDENCIA] : [],
      },
      en,
    );
  }
  return paso(
    e,
    e.previas,
    { tipo: 'decidir', actor: quien, aprobar: true, fundamento: FUNDAMENTO },
    en,
  );
}

function correr(
  f: FlujoDef,
  d: DatosInstancia,
  en: Entorno = entorno(),
  parar: (p: Pendiente) => boolean = () => false,
): Estado {
  let e = iniciar(f, d, en);
  for (let i = 0; i < 100; i++) {
    if (e.instancia.estado !== 'en_curso' || e.pendiente === null || parar(e.pendiente)) return e;
    e = actuar(e, en);
  }
  throw new Error('el flujo no termina');
}

const rechazo = (r: ResultadoMotor): string => (r.ok ? 'ok' : r.error);
const enDecision = (p: Pendiente): boolean => p.tipo === 'decision';

/* ---------- los 7 flujos hasta completada ---------- */

describe('los 7 flujos del prototipo, hasta completada', () => {
  it.each(SIETE)('%s', (_nombre, f, d) => {
    const e = correr(f, d);
    expect(e.instancia.estado).toBe('completada');
    const registro = f.pasos.find((p) => p.tipo === 'registro');
    expect(e.cierre).toEqual({ pasoOrden: registro?.orden });
    expect(e.pendiente).toBeNull();
    expect(e.acciones[0]).toMatchObject({
      pasoOrden: null,
      pasoNombre: 'Inicio de la instancia',
      actorTipo: 'persona',
      usuarioId: 'u-sol',
      resultado: 'Iniciada',
      fundamento: `Flujo «${f.nombre}» versión 1. Operación de prueba`,
    });
    // Cada paso no final deja al menos una acción, con su norma.
    for (const p of f.pasos.filter((x) => x.tipo !== 'registro')) {
      expect(e.acciones.some((a) => a.pasoOrden === p.orden && a.norma === p.norma)).toBe(true);
    }
    expect(e.acciones.every((a) => a.pasoOrden !== registro?.orden)).toBe(true);
  });

  it('los pasos automáticos dejan acción de sistema con los datos de la regla', () => {
    const e = correr(comprasAPago, datos(18500));
    const a = e.acciones.find((x) => x.pasoNombre === 'Control presupuestario');
    expect(a).toMatchObject({
      actorTipo: 'sistema',
      usuarioId: null,
      resultado: 'Conforme',
      datos: { regla: 'presupuesto' },
    });
  });

  it('las acciones manuales llevan sus evidencias y el rol del paso', () => {
    const e = correr(comprasAPago, datos(18500));
    const a = e.acciones.find((x) => x.pasoNombre === 'Orden de compra');
    expect(a).toMatchObject({
      actorTipo: 'persona',
      rolNombre: 'Compras',
      resultado: 'Ejecutado',
      fundamento: 'Ejecutado según procedimiento.',
      datos: { evidencias: [EVIDENCIA] },
    });
  });

  it('las reglas ven las evidencias de los pasos previos', () => {
    const reglas: PuertoReglas = {
      evaluar: (regla, ctx) => {
        const n = ctx.acciones.reduce((s, a) => s + a.evidencias.length, 0);
        return regla === 'expediente'
          ? { conforme: n > 0, fundamento: `${n} evidencias` }
          : { conforme: true, fundamento: 'ok' };
      },
    };
    const e = correr(intereses, datos(2140), entorno({ reglas }));
    expect(e.instancia.estado).toBe('completada');
    expect(
      e.acciones.find((a) => a.pasoNombre === 'Verificar expediente completo')?.fundamento,
    ).toBe('1 evidencias');
  });

  it('un flujo sin pasos termina al iniciar, sin cierre', () => {
    const e = correr({ ...intereses, pasos: [] }, datos(100));
    expect(e.instancia.estado).toBe('completada');
    expect(e.cierre).toBeNull();
  });

  it('un flujo sin paso de registro termina al agotar los pasos, sin cierre', () => {
    const f = {
      ...intereses,
      pasos: numerar(intereses.pasos.filter((p) => p.tipo !== 'registro')),
    };
    const e = correr(f, datos(2140));
    expect(e.instancia.estado).toBe('completada');
    expect(e.cierre).toBeNull();
  });

  it('el orden de los pasos manda sobre el de la lista', () => {
    const desordenado = { ...intereses, pasos: [...intereses.pasos].reverse() };
    const e = correr(desordenado, datos(2140));
    expect(e.instancia.estado).toBe('completada');
    expect(e.cierre).toEqual({ pasoOrden: 5 });
  });
});

/* ---------- errores del motor ---------- */

describe('errores del motor', () => {
  const en = entorno();

  it('estado_terminal: completada y rechazada no admiten más eventos', () => {
    const fin = correr(intereses, datos(2140));
    const ev: Evento = { tipo: 'ejecutar_manual', actor: SOLICITANTE, nota: null, evidencias: [] };
    expect(rechazo(aplicar(intereses, fin.instancia, fin.previas, ev, en))).toBe('estado_terminal');

    const dec = correr(intereses, datos(2140), en, enDecision);
    const rech = paso(
      dec,
      dec.previas,
      {
        tipo: 'decidir',
        actor: actor('g', ['Gerente financiero']),
        aprobar: false,
        fundamento: 'No cumple los criterios exigidos.',
      },
      en,
    );
    expect(rech.instancia.estado).toBe('rechazada');
    expect(rech.cierre).toBeNull();
    expect(rech.pendiente).toBeNull();
    expect(rech.acciones.at(-1)).toMatchObject({ resultado: 'Rechazado' });
    for (const e of [
      {
        tipo: 'decidir',
        actor: actor('g', ['Gerente financiero']),
        aprobar: true,
        fundamento: FUNDAMENTO,
      },
      { tipo: 'corregir', actor: SOLICITANTE, cambios: {}, fundamento: FUNDAMENTO },
      { tipo: 'iniciar', actor: SOLICITANTE },
      ev,
    ] satisfies Evento[]) {
      expect(rechazo(aplicar(intereses, rech.instancia, rech.previas, e, en))).toBe(
        'estado_terminal',
      );
    }
  });

  it('instancia_no_bloqueada: corregir una instancia en curso', () => {
    const e = iniciar(comprasAPago, datos(18500));
    const r = aplicar(
      comprasAPago,
      e.instancia,
      e.previas,
      {
        tipo: 'corregir',
        actor: SOLICITANTE,
        cambios: {},
        fundamento: FUNDAMENTO,
      },
      en,
    );
    expect(rechazo(r)).toBe('instancia_no_bloqueada');
  });

  it('paso_no_esperado', () => {
    const e = iniciar(comprasAPago, datos(18500));
    const operario = actor('x', ['Compras', 'Solicitante']);
    // Decidir cuando el paso pendiente es manual.
    expect(
      rechazo(
        aplicar(
          comprasAPago,
          e.instancia,
          e.previas,
          {
            tipo: 'decidir',
            actor: operario,
            aprobar: true,
            fundamento: FUNDAMENTO,
          },
          en,
        ),
      ),
    ).toBe('paso_no_esperado');
    // Iniciar dos veces.
    expect(
      rechazo(
        aplicar(comprasAPago, e.instancia, e.previas, { tipo: 'iniciar', actor: SOLICITANTE }, en),
      ),
    ).toBe('paso_no_esperado');
    // Ejecutar un paso manual cuando toca una decisión.
    const dec = correr(comprasAPago, datos(18500), en, enDecision);
    expect(
      rechazo(
        aplicar(
          comprasAPago,
          dec.instancia,
          dec.previas,
          {
            tipo: 'ejecutar_manual',
            actor: operario,
            nota: null,
            evidencias: [EVIDENCIA],
          },
          en,
        ),
      ),
    ).toBe('paso_no_esperado');
    // Ejecutar o decidir con la instancia bloqueada.
    const bloq = correr(comprasAPago, datos(18500, { medioPago: 'efectivo' }));
    expect(bloq.instancia.estado).toBe('bloqueada');
    for (const ev of [
      { tipo: 'ejecutar_manual', actor: operario, nota: null, evidencias: [EVIDENCIA] },
      { tipo: 'decidir', actor: operario, aprobar: true, fundamento: FUNDAMENTO },
    ] satisfies Evento[]) {
      expect(rechazo(aplicar(comprasAPago, bloq.instancia, bloq.previas, ev, en))).toBe(
        'paso_no_esperado',
      );
    }
    // Un paso actual que no existe en el flujo.
    const raro: Instancia = { ...e.instancia, pasoActual: 99 };
    expect(
      rechazo(
        aplicar(
          comprasAPago,
          raro,
          e.previas,
          {
            tipo: 'ejecutar_manual',
            actor: operario,
            nota: null,
            evidencias: [EVIDENCIA],
          },
          en,
        ),
      ),
    ).toBe('paso_no_esperado');
    expect(
      rechazo(
        aplicar(
          comprasAPago,
          raro,
          e.previas,
          {
            tipo: 'decidir',
            actor: operario,
            aprobar: true,
            fundamento: FUNDAMENTO,
          },
          en,
        ),
      ),
    ).toBe('paso_no_esperado');
  });

  it('rol_no_autorizado: en una acción manual y en una decisión', () => {
    const e = iniciar(comprasAPago, datos(18500));
    expect(
      rechazo(
        aplicar(
          comprasAPago,
          e.instancia,
          e.previas,
          {
            tipo: 'ejecutar_manual',
            actor: actor('x', ['Tesorería']),
            nota: null,
            evidencias: [EVIDENCIA],
          },
          en,
        ),
      ),
    ).toBe('rol_no_autorizado');
    // Un paso manual sin rol nadie lo puede ejecutar.
    const sinRol = {
      ...comprasAPago,
      pasos: comprasAPago.pasos.map((p) => (p.orden === 1 ? { ...p, rol: null } : p)),
    };
    expect(
      rechazo(
        aplicar(
          sinRol,
          e.instancia,
          e.previas,
          {
            tipo: 'ejecutar_manual',
            actor: actor('x', ['Solicitante']),
            nota: null,
            evidencias: [EVIDENCIA],
          },
          en,
        ),
      ),
    ).toBe('rol_no_autorizado');
    const dec = correr(comprasAPago, datos(18500), en, enDecision);
    expect(dec.pendiente?.rolExigido).toBe('Gerente financiero');
    expect(
      rechazo(
        aplicar(
          comprasAPago,
          dec.instancia,
          dec.previas,
          {
            tipo: 'decidir',
            actor: actor('x', ['Jefe de área']),
            aprobar: true,
            fundamento: FUNDAMENTO,
          },
          en,
        ),
      ),
    ).toBe('rol_no_autorizado');
  });

  it('segregacion_funciones: el solicitante no decide, aunque tenga el rol', () => {
    const dec = correr(comprasAPago, datos(18500), en, enDecision);
    const r = aplicar(
      comprasAPago,
      dec.instancia,
      dec.previas,
      {
        tipo: 'decidir',
        actor: actor('u-sol', ['Gerente financiero']),
        aprobar: true,
        fundamento: FUNDAMENTO,
      },
      en,
    );
    expect(rechazo(r)).toBe('segregacion_funciones');
  });

  describe('segregación del pago (bloque 18)', () => {
    const enPago = (p: Pendiente): boolean => p.tipo === 'manual' && p.rolExigido === 'Tesorería';
    const pagar = (e: Estado, quien: Actor, previas = e.previas): ResultadoMotor =>
      aplicar(
        comprasAPago,
        e.instancia,
        previas,
        { tipo: 'ejecutar_manual', actor: quien, nota: null, evidencias: [EVIDENCIA] },
        en,
      );
    const aprueba: EvaluadorAgente = {
      evaluar: () => ({
        tipo: 'aprobar',
        fundamento: 'Sin factores de riesgo.',
        modelo: 'modelo-x',
      }),
    };
    const alPago = (): Estado => correr(comprasAPago, datos(18500), en, enPago);

    it('el solicitante no ejecuta el pago, aunque tenga el rol', () => {
      const e = alPago();
      expect(e.pendiente?.pasoOrden).toBe(
        comprasAPago.pasos.find((x) => x.configuracion.pago === true)?.orden,
      );
      const r = pagar(e, actor('u-sol', ['Tesorería']));
      expect(rechazo(r)).toBe('segregacion_funciones');
      expect(r.ok ? '' : r.mensaje).toContain('quien solicita no ejecuta el pago');
    });

    it('quien aprobó una decisión de la instancia no ejecuta el pago', () => {
      const e = alPago();
      const aprobador = e.previas.find((a) => a.resultado === 'Aprobado');
      expect(aprobador?.usuarioId).toBeTruthy();
      const r = pagar(e, actor(aprobador?.usuarioId ?? '', ['Tesorería']));
      expect(rechazo(r)).toBe('segregacion_funciones');
      expect(r.ok ? '' : r.mensaje).toContain('quien aprobó una decisión');
    });

    it('un tercero con el rol paga y la instancia avanza', () => {
      const e = alPago();
      const r = pagar(e, actor('u-tercero', ['Tesorería']));
      expect(r.ok).toBe(true);
    });

    it('un rechazo previo, o una aprobación en un paso que no es decisión, no impide pagar', () => {
      const e = alPago();
      const decisionOrden = comprasAPago.pasos.find((x) => x.tipo === 'decision')?.orden ?? 0;
      const previas: AccionPrevia[] = [
        ...e.previas,
        { pasoOrden: decisionOrden, resultado: 'Rechazado', usuarioId: 'u-pag', evidencias: [] },
        { pasoOrden: null, resultado: 'Aprobado', usuarioId: 'u-pag', evidencias: [] },
        { pasoOrden: 1, resultado: 'Aprobado', usuarioId: 'u-pag', evidencias: [] },
      ];
      expect(pagar(e, actor('u-pag', ['Tesorería']), previas).ok).toBe(true);
    });

    it('la aprobación autónoma del agente (usuarioId null) no impide que un tercero pague', () => {
      const conAgente: FlujoDef = {
        ...comprasAPago,
        pasos: comprasAPago.pasos.map((x) =>
          x.tipo === 'decision' ? { ...x, autonomia: 'decide', autonomiaLimite: 100000000 } : x,
        ),
      };
      const enA = entorno({ agente: aprueba });
      const e = correr(conAgente, datos(18500), enA, enPago);
      const delAgente = e.acciones.find((x) => x.actorTipo === 'agente');
      expect(delAgente).toMatchObject({ resultado: 'Aprobado', usuarioId: null });
      const r = aplicar(
        conAgente,
        e.instancia,
        e.previas,
        {
          tipo: 'ejecutar_manual',
          actor: actor('u-tercero', ['Tesorería']),
          nota: null,
          evidencias: [EVIDENCIA],
        },
        enA,
      );
      expect(r.ok).toBe(true);
    });

    it('un paso manual sin pago (Entrega del fondo de Gastos) no se ve afectado', () => {
      const e = correr(
        gastos,
        datos(18500),
        en,
        (p) => p.tipo === 'manual' && p.rolExigido === 'Tesorería',
      );
      const r = aplicar(
        gastos,
        e.instancia,
        e.previas,
        {
          tipo: 'ejecutar_manual',
          actor: actor('u-sol', ['Tesorería']),
          nota: null,
          evidencias: [EVIDENCIA],
        },
        en,
      );
      expect(r.ok).toBe(true);
    });
  });

  it('evidencia_faltante', () => {
    const e = iniciar(comprasAPago, datos(18500));
    const r = aplicar(
      comprasAPago,
      e.instancia,
      e.previas,
      {
        tipo: 'ejecutar_manual',
        actor: SOLICITANTE,
        nota: null,
        evidencias: [],
      },
      en,
    );
    expect(rechazo(r)).toBe('evidencia_faltante');
  });

  it('un paso manual sin evidencia exigida no la pide', () => {
    const f = {
      ...comprasAPago,
      pasos: comprasAPago.pasos.map((p) => (p.orden === 1 ? { ...p, evidenciaExigida: null } : p)),
    };
    const e = iniciar(f, datos(18500));
    const r = aplicar(
      f,
      e.instancia,
      e.previas,
      {
        tipo: 'ejecutar_manual',
        actor: SOLICITANTE,
        nota: null,
        evidencias: [],
      },
      en,
    );
    expect(r.ok).toBe(true);
  });

  it('fundamento_insuficiente: decidir y corregir exigen 10 caracteres recortados', () => {
    const dec = correr(comprasAPago, datos(18500), en, enDecision);
    const gerente = actor('g', ['Gerente financiero']);
    for (const fundamento of ['corto', '   123456789   ', '']) {
      expect(
        rechazo(
          aplicar(
            comprasAPago,
            dec.instancia,
            dec.previas,
            {
              tipo: 'decidir',
              actor: gerente,
              aprobar: true,
              fundamento,
            },
            en,
          ),
        ),
      ).toBe('fundamento_insuficiente');
    }
    expect(
      aplicar(
        comprasAPago,
        dec.instancia,
        dec.previas,
        {
          tipo: 'decidir',
          actor: gerente,
          aprobar: true,
          fundamento: '  1234567890  ',
        },
        en,
      ).ok,
    ).toBe(true);
    const bloq = correr(comprasAPago, datos(18500, { medioPago: 'efectivo' }));
    expect(
      rechazo(
        aplicar(
          comprasAPago,
          bloq.instancia,
          bloq.previas,
          {
            tipo: 'corregir',
            actor: SOLICITANTE,
            cambios: { medioPago: 'transferencia' },
            fundamento: 'corto',
          },
          en,
        ),
      ),
    ).toBe('fundamento_insuficiente');
  });

  it('correccion_no_permitida: otra persona, o un dato que no se corrige', () => {
    const bloq = correr(comprasAPago, datos(18500, { medioPago: 'efectivo' }));
    expect(
      rechazo(
        aplicar(
          comprasAPago,
          bloq.instancia,
          bloq.previas,
          {
            tipo: 'corregir',
            actor: actor('otro', ['Solicitante']),
            cambios: { medioPago: 'transferencia' },
            fundamento: FUNDAMENTO,
          },
          en,
        ),
      ),
    ).toBe('correccion_no_permitida');
    for (const cambios of [{ importe: 1 }, { contraparte: 'Otra' }]) {
      expect(
        rechazo(
          aplicar(
            comprasAPago,
            bloq.instancia,
            bloq.previas,
            {
              tipo: 'corregir',
              actor: SOLICITANTE,
              cambios: cambios as never,
              fundamento: FUNDAMENTO,
            },
            en,
          ),
        ),
      ).toBe('correccion_no_permitida');
    }
  });

  it('un importe que no es entero seguro se rechaza', () => {
    const d = datos(100, { importe: 1850000.5 });
    expect(() => iniciar(comprasAPago, d)).toThrow(RangeError);
    expect(() =>
      iniciar(comprasAPago, datos(100, { importe: Number.MAX_SAFE_INTEGER + 2 })),
    ).toThrow(RangeError);
  });
});

/* ---------- corrección ---------- */

describe('corrección', () => {
  it('61.200 Bs en efectivo se bloquea; corregido a transferencia, sigue', () => {
    const en = entorno();
    const bloq = correr(comprasAPago, datos(61200, { medioPago: 'efectivo' }), en);
    expect(bloq.instancia.estado).toBe('bloqueada');
    expect(bloq.pendiente).toBeNull();
    expect(bloq.acciones.at(-1)).toMatchObject({
      pasoNombre: 'Regla de bancarización',
      resultado: 'Bloqueado',
      actorTipo: 'sistema',
    });
    const corr = paso(
      bloq,
      bloq.previas,
      {
        tipo: 'corregir',
        actor: SOLICITANTE,
        cambios: { medioPago: 'transferencia' },
        fundamento: 'Se pagó por transferencia.',
      },
      en,
    );
    expect(corr.instancia.datos.medioPago).toBe('transferencia');
    expect(bloq.instancia.datos.medioPago).toBe('efectivo');
    const correccion = corr.acciones.find((a) => a.pasoNombre === 'Corrección de datos');
    expect(correccion).toMatchObject({
      pasoOrden: null,
      resultado: 'Datos corregidos',
      fundamento: 'Se pagó por transferencia.',
      actorTipo: 'persona',
      datos: { antes: { medioPago: 'efectivo' }, despues: { medioPago: 'transferencia' } },
    });
    // Sigue desde el mismo paso: bancarización conforme, impuestos y luego la autorización de pago.
    expect(corr.instancia.estado).toBe('en_curso');
    expect(corr.pendiente).toMatchObject({ tipo: 'decision', rolExigido: 'Gerente financiero' });
    const fin = correr(comprasAPago, datos(61200, { medioPago: 'transferencia' }), en);
    expect(fin.instancia.estado).toBe('completada');
  });

  it('sin cambios, vuelve a intentar y deja constancia', () => {
    const en = entorno();
    const bloq = correr(comprasAPago, datos(18500, { medioPago: 'efectivo' }), en);
    const otra = paso(
      bloq,
      bloq.previas,
      {
        tipo: 'corregir',
        actor: SOLICITANTE,
        cambios: {},
        fundamento: 'Se reintenta la validación.',
      },
      en,
    );
    expect(otra.instancia.estado).toBe('bloqueada');
    const accion = otra.acciones.filter((a) => a.pasoNombre === 'Corrección de datos').at(0);
    expect(accion?.datos).toEqual({ antes: {}, despues: {} });
    expect(otra.acciones.filter((a) => a.resultado === 'Bloqueado')).toHaveLength(2);
    // Un valor igual al actual no cuenta como cambio.
    const igual = paso(
      bloq,
      bloq.previas,
      {
        tipo: 'corregir',
        actor: SOLICITANTE,
        cambios: { medioPago: 'efectivo' },
        fundamento: 'Se confirma el dato.',
      },
      en,
    );
    expect(igual.acciones.find((a) => a.pasoNombre === 'Corrección de datos')?.datos).toEqual({
      antes: {},
      despues: {},
    });
  });

  it('corrige el dato que usa la regla del paso bloqueado', () => {
    const en = entorno({
      reglas: reglasFalsas({ documento: { conforme: false, fundamento: 'Falta el número.' } }),
    });
    const bloq = correr(comprasAPago, datos(18500, { documentoNumero: null }), en);
    expect(bloq.instancia.estado).toBe('bloqueada');
    const corr = paso(
      bloq,
      bloq.previas,
      {
        tipo: 'corregir',
        actor: SOLICITANTE,
        cambios: { documentoNumero: '777' },
        fundamento: 'Datos del documento recibido.',
      },
      entorno(),
    );
    expect(corr.instancia.datos.documentoNumero).toBe('777');
  });

  it('solo se corrige el dato de la regla bloqueada: otro dato da correccion_no_permitida', () => {
    const en = entorno({
      reglas: reglasFalsas({ documento: { conforme: false, fundamento: 'Falta el número.' } }),
    });
    const bloq = correr(comprasAPago, datos(18500, { documentoNumero: null }), en);
    for (const cambios of [
      { contraparteVerificada: false },
      { dentroPresupuesto: false },
      { medioPago: 'efectivo' as const },
      { documentoNumero: '777', medioPago: 'cheque' as const },
    ]) {
      const r = aplicar(
        comprasAPago,
        bloq.instancia,
        bloq.previas,
        { tipo: 'corregir', actor: SOLICITANTE, cambios, fundamento: FUNDAMENTO },
        entorno(),
      );
      expect(rechazo(r)).toBe('correccion_no_permitida');
    }
  });

  it('no se puede eludir un control ya validado: bloqueada en bancarización, no se borra el documento', () => {
    const bloq = correr(comprasAPago, datos(61200, { medioPago: 'efectivo' }), entorno());
    expect(bloq.instancia.estado).toBe('bloqueada');
    expect(bloq.instancia.datos.documentoNumero).not.toBeNull();
    const r = aplicar(
      comprasAPago,
      bloq.instancia,
      bloq.previas,
      {
        tipo: 'corregir',
        actor: SOLICITANTE,
        cambios: { documentoNumero: null },
        fundamento: FUNDAMENTO,
      },
      entorno(),
    );
    expect(rechazo(r)).toBe('correccion_no_permitida');
  });

  it('con factura, el número de documento no puede quedar vacío; sin factura sí', () => {
    const en = entorno({
      reglas: reglasFalsas({ documento: { conforme: false, fundamento: 'Falta el número.' } }),
    });
    const bloq = correr(comprasAPago, datos(18500, { documentoNumero: null }), en);
    for (const vacio of [null, '  ']) {
      const r = aplicar(
        comprasAPago,
        bloq.instancia,
        bloq.previas,
        {
          tipo: 'corregir',
          actor: SOLICITANTE,
          cambios: { documentoNumero: vacio },
          fundamento: FUNDAMENTO,
        },
        entorno(),
      );
      expect(rechazo(r)).toBe('correccion_no_permitida');
    }
    const sinFactura = correr(
      comprasAPago,
      datos(18500, { documentoNumero: null, conFactura: false }),
      en,
    );
    const r = aplicar(
      comprasAPago,
      sinFactura.instancia,
      sinFactura.previas,
      {
        tipo: 'corregir',
        actor: SOLICITANTE,
        cambios: { documentoNumero: null },
        fundamento: FUNDAMENTO,
      },
      entorno(),
    );
    expect(r.ok).toBe(true);
  });

  it('un bloqueo de matriz no admite cambios de datos; se reintenta sin ellos', () => {
    const bloq = correr(comprasAPago, datos(18500), entorno({ matriz: [] }));
    expect(bloq.instancia.estado).toBe('bloqueada');
    const r = aplicar(
      comprasAPago,
      bloq.instancia,
      bloq.previas,
      {
        tipo: 'corregir',
        actor: SOLICITANTE,
        cambios: { medioPago: 'cheque' },
        fundamento: FUNDAMENTO,
      },
      entorno(),
    );
    expect(rechazo(r)).toBe('correccion_no_permitida');
  });

  it('la acción de inicio guarda la instantánea y cada decisión, el importe, la contraparte y la fecha', () => {
    const e = correr(comprasAPago, datos(18500));
    const inicio = e.acciones[0];
    expect(inicio?.datos).toEqual({ instantanea: expect.objectContaining({ importe: 1850000 }) });
    const decision = e.acciones.find((a) => a.resultado === 'Aprobado');
    expect(decision?.datos).toMatchObject({
      importe: 1850000,
      contraparte: expect.any(String),
      fechaDocumento: expect.any(String),
    });
  });
});

/* ---------- matriz de autoridad ---------- */

describe('matriz de autoridad', () => {
  it('borde exacto en hasta: 5.000 Bs ya es del tramo siguiente', () => {
    const abajo = correr(comprasAPago, datos(4999.99), entorno(), enDecision);
    expect(abajo.pendiente).toMatchObject({ origen: 'matriz', rolExigido: 'Jefe de área' });
    const justo = correr(comprasAPago, datos(5000), entorno(), enDecision);
    expect(justo.pendiente).toMatchObject({ origen: 'matriz', rolExigido: 'Gerente financiero' });
  });

  it('sin regla: se bloquea con el texto del plan, y al agregar la regla y corregir, sigue', () => {
    const sin = entorno({ matriz: [] });
    const bloq = correr(comprasAPago, datos(18500), sin);
    expect(bloq.instancia.estado).toBe('bloqueada');
    expect(bloq.acciones.at(-1)).toMatchObject({
      pasoNombre: 'Aprobación de la compra',
      resultado: 'Bloqueado',
      fundamento: 'No hay una regla de autoridad vigente para Bs 18.500,00 en la familia costo.',
    });
    expect(pendienteDe(comprasAPago, bloq.instancia, bloq.previas, sin)).toBeNull();
    const corr = paso(
      bloq,
      bloq.previas,
      {
        tipo: 'corregir',
        actor: SOLICITANTE,
        cambios: {},
        fundamento: 'Ya existe la regla de autoridad.',
      },
      entorno(),
    );
    expect(corr.instancia.estado).toBe('en_curso');
    expect(corr.pendiente).toMatchObject({
      tipo: 'decision',
      rolExigido: 'Gerente financiero',
      origen: 'matriz',
    });
  });

  it('matriz ambigua: se bloquea', () => {
    const ambigua = entorno({
      matriz: [...matriz, { familia: 'costo', desde: 0, hasta: null, rol: 'Otro' }],
    });
    const bloq = correr(comprasAPago, datos(18500), ambigua);
    expect(bloq.instancia.estado).toBe('bloqueada');
    expect(bloq.acciones.at(-1)?.fundamento).toContain('No hay una regla de autoridad vigente');
  });

  it('el rol exigido es el de la matriz, no otro', () => {
    const dec = correr(comprasAPago, datos(61200), entorno(), enDecision);
    expect(dec.pendiente?.rolExigido).toBe('Gerente general');
    expect(
      rechazo(
        aplicar(
          comprasAPago,
          dec.instancia,
          dec.previas,
          {
            tipo: 'decidir',
            actor: actor('g', ['Gerente financiero']),
            aprobar: true,
            fundamento: FUNDAMENTO,
          },
          entorno(),
        ),
      ),
    ).toBe('rol_no_autorizado');
    const fin = paso(
      dec,
      dec.previas,
      {
        tipo: 'decidir',
        actor: actor('g', ['Gerente general']),
        aprobar: true,
        fundamento: FUNDAMENTO,
      },
      entorno(),
    );
    expect(fin.acciones.at(-1)).toMatchObject({
      resultado: 'Aprobado',
      rolNombre: 'Gerente general',
      datos: { rolExigido: 'Gerente general', origen: 'matriz', agente: null },
    });
  });
});

/* ---------- agente ---------- */

describe('agente de IA', () => {
  const aprueba: EvaluadorAgente = {
    evaluar: () => ({ tipo: 'aprobar', fundamento: 'Sin factores de riesgo.', modelo: 'modelo-x' }),
  };

  it('SIN_AGENTE escala siempre a quien tiene el rol del paso', () => {
    const e = correr(venta, datos(42000), entorno(), enDecision);
    expect(e.pendiente).toMatchObject({
      tipo: 'decision',
      origen: 'agente',
      rolExigido: 'Gerente financiero',
      recomendacionAgente: 'Agente de IA no habilitado hasta la fase 6; decide una persona.',
    });
    expect(e.acciones.at(-1)).toMatchObject({
      actorTipo: 'sistema',
      resultado: 'Escalada a revisión humana',
    });
    // Aun dentro del límite del paso, SIN_AGENTE no decide.
    const chico = correr(venta, datos(500), entorno(), enDecision);
    expect(chico.pendiente?.origen).toBe('agente');
    // La decisión de la persona deja el rastro de la recomendación.
    const fin = paso(
      chico,
      chico.previas,
      {
        tipo: 'decidir',
        actor: actor('g', ['Gerente financiero']),
        aprobar: true,
        fundamento: FUNDAMENTO,
      },
      entorno(),
    );
    expect(fin.acciones.at(-1)?.datos).toMatchObject({
      origen: 'agente',
      agente: 'Agente de IA no habilitado hasta la fase 6; decide una persona.',
    });
  });

  it('con autonomía y dentro del menor de los tres límites, el agente decide', () => {
    const e = correr(
      venta,
      datos(8000),
      entorno({ agente: aprueba }),
      (p) => p.tipo === 'manual' && p.pasoOrden === 4,
    );
    expect(e.pendiente?.pasoOrden).toBe(4);
    expect(e.acciones.find((a) => a.actorTipo === 'agente')).toMatchObject({
      pasoNombre: 'Aprobación de crédito',
      resultado: 'Aprobado',
      agenteModelo: 'modelo-x',
      usuarioId: null,
      datos: { limite: 1000000, modelo: 'modelo-x' },
    });
  });

  it('fuera del límite del paso, de la empresa o del global, escala con la recomendación', () => {
    for (const [d, extra] of [
      [datos(10001), {}],
      [datos(8000), { topeAgenteEmpresa: 500000 }],
      [datos(8000), { topeAgenteGlobal: 500000 }],
      [datos(8000), { topeAgenteEmpresa: 0 }],
    ] as [DatosInstancia, Partial<Entorno>][]) {
      const e = correr(venta, d, entorno({ agente: aprueba, ...extra }), enDecision);
      expect(e.pendiente).toMatchObject({
        origen: 'agente',
        recomendacionAgente: 'Aprobar: Sin factores de riesgo.',
      });
      expect(e.acciones.at(-1)).toMatchObject({
        actorTipo: 'agente',
        resultado: 'Recomendación: Aprobar',
        agenteModelo: 'modelo-x',
      });
    }
  });

  it('con autonomía solo para recomendar, nunca decide', () => {
    const e = correr(
      comprasAPago,
      datos(100),
      entorno({ agente: aprueba }),
      (p) => p.pasoOrden === 12,
    );
    expect(e.pendiente).toMatchObject({ tipo: 'decision', pasoOrden: 12, origen: 'agente' });
  });

  it('pendienteDe de una decisión que el agente resuelve solo es nulo', () => {
    const en = entorno({ agente: aprueba });
    const e = iniciar(venta, datos(8000), en);
    const sobre: Instancia = { ...e.instancia, pasoActual: 3 };
    expect(pendienteDe(venta, sobre, [], en)).toBeNull();
  });
});

/* ---------- pendienteDe y bloqueos de estructura ---------- */

describe('pendienteDe', () => {
  it('es nulo si la instancia no está en curso o el paso no existe', () => {
    const en = entorno();
    const fin = correr(intereses, datos(2140), en);
    expect(pendienteDe(intereses, fin.instancia, fin.previas, en)).toBeNull();
    const e = iniciar(intereses, datos(2140), en);
    expect(pendienteDe(intereses, { ...e.instancia, pasoActual: 99 }, [], en)).toBeNull();
    expect(pendienteDe(intereses, { ...e.instancia, pasoActual: 5 }, [], en)).toBeNull();
  });

  it('describe lo manual y lo de decisión, y coincide con lo que devuelve aplicar', () => {
    const en = entorno();
    const e = iniciar(intereses, datos(2140), en);
    expect(pendienteDe(intereses, e.instancia, e.previas, en)).toEqual(e.pendiente);
    expect(e.pendiente).toEqual({
      tipo: 'manual',
      pasoOrden: 1,
      rolExigido: 'Tesorería',
      origen: 'rol',
      recomendacionAgente: null,
      bloqueo: null,
    });
    const dec = correr(intereses, datos(2140), en, enDecision);
    expect(pendienteDe(intereses, dec.instancia, dec.previas, en)).toEqual(dec.pendiente);
    expect(dec.pendiente).toMatchObject({
      tipo: 'decision',
      origen: 'rol',
      rolExigido: 'Gerente financiero',
    });
  });
});

describe('estructura inválida del flujo', () => {
  const sustituir = (f: FlujoDef, orden: number, extra: Partial<PasoDef>): FlujoDef => ({
    ...f,
    pasos: f.pasos.map((p) => (p.orden === orden ? { ...p, ...extra } : p)),
  });

  it('una decisión sin modo bloquea', () => {
    const f = sustituir(intereses, 4, { modo: null });
    const e = correr(f, datos(2140));
    expect(e.instancia.estado).toBe('bloqueada');
    expect(e.acciones.at(-1)?.fundamento).toBe(
      'El paso «Aprobación del gerente financiero» no define el modo de decisión.',
    );
  });

  it('una decisión humana o de agente sin rol bloquea', () => {
    for (const modo of ['humano', 'agente'] as const) {
      const f = sustituir(intereses, 4, { modo, rol: null });
      const e = correr(f, datos(2140));
      expect(e.instancia.estado).toBe('bloqueada');
      expect(e.acciones.at(-1)?.fundamento).toContain('no tiene un rol que decida');
    }
  });

  it('un paso automático sin regla bloquea', () => {
    const f = sustituir(intereses, 2, { regla: null });
    const e = correr(f, datos(2140));
    expect(e.instancia.estado).toBe('bloqueada');
    expect(e.acciones.at(-1)).toMatchObject({ resultado: 'Bloqueado', actorTipo: 'sistema' });
  });

  it('una regla no conforme bloquea con su fundamento y sus datos', () => {
    const reglas = reglasFalsas({
      documento: { conforme: false, fundamento: 'Falta el documento.', datos: { x: 1 } },
    });
    const e = correr(intereses, datos(2140), entorno({ reglas }));
    expect(e.instancia.estado).toBe('bloqueada');
    expect(e.acciones.at(-1)).toMatchObject({
      resultado: 'Bloqueado',
      fundamento: 'Falta el documento.',
      datos: { x: 1 },
    });
  });
});

/* ---------- validarFlujo ---------- */

describe('validarFlujo', () => {
  const todosAviso = new Map<CodigoControl, 'error' | 'aviso'>(
    (
      [
        'estructura',
        'registro_final',
        'registro_ultimo',
        'decision_previa_registro',
        'segregacion_funciones',
        'criterios_decision',
        'limite_agente',
        'rol_en_pasos',
        'bancarizacion_en_pagos',
        'impuestos_con_iva',
        'evidencia_documental',
        'norma_citada',
        'cuentas_registro',
      ] as CodigoControl[]
    ).map((c) => [c, 'aviso']),
  );
  const codigos = (f: FlujoDef, m = todosAviso): CodigoControl[] =>
    validarFlujo(f, m).map((h) => h.codigo);
  const con = (f: FlujoDef, cambio: (ps: PasoDef[]) => PasoDef[]): FlujoDef => ({
    ...f,
    pasos: numerar(cambio([...f.pasos])),
  });

  it.each(SIETE)(
    '%s no tiene hallazgos de nivel error con los controles obligatorios en error',
    (_n, f) => {
      const severidades = new Map<CodigoControl, 'error' | 'aviso'>(
        [...todosAviso.keys()].map((c) => [c, 'error']),
      );
      expect(validarFlujo(f, severidades).filter((h) => h.severidad === 'error')).toEqual([]);
    },
  );

  it('los 7 flujos no tienen ningún hallazgo', () => {
    for (const [, f] of SIETE) expect(codigos(f)).toEqual([]);
  });

  it('estructura: automático sin regla y decisión sin modo, siempre error', () => {
    const f = con(intereses, (ps) =>
      ps.map((p) =>
        p.tipo === 'automatico'
          ? { ...p, regla: null }
          : p.tipo === 'decision'
            ? { ...p, modo: null }
            : p,
      ),
    );
    const h = validarFlujo(f, todosAviso).filter((x) => x.codigo === 'estructura');
    expect(h).toHaveLength(3);
    expect(h.every((x) => x.severidad === 'error')).toBe(true);
    expect(h.map((x) => x.pasoOrden)).toEqual([2, 3, 4]);
  });

  it('registro_final y decision_previa_registro', () => {
    const f = con(intereses, (ps) =>
      ps.filter((p) => p.tipo !== 'registro' && p.tipo !== 'decision'),
    );
    expect(codigos(f)).toEqual(['registro_final', 'decision_previa_registro']);
    const soloDespues = con(intereses, (ps) => [
      ...ps.filter((p) => p.tipo !== 'decision'),
      ...ps.filter((p) => p.tipo === 'decision'),
    ]);
    expect(codigos(soloDespues)).toContain('decision_previa_registro');
  });

  it('registro_ultimo', () => {
    const f = con(intereses, (ps) => [...ps, manual('Archivo', 'Tesorería', N.reg, 'Acta')]);
    const h = validarFlujo(f, todosAviso);
    expect(h.map((x) => x.codigo)).toEqual(['registro_ultimo']);
    expect(h[0]).toMatchObject({ pasoOrden: 5, severidad: 'aviso' });
  });

  it('segregacion_funciones: decide el mismo rol que solicita (solo si no es por matriz)', () => {
    const f = con(intereses, (ps) =>
      ps.map((p) => (p.tipo === 'decision' ? { ...p, rol: 'Tesorería' } : p)),
    );
    expect(codigos(f)).toEqual(['segregacion_funciones']);
    const porMatriz = con(intereses, (ps) =>
      ps.map((p) =>
        p.tipo === 'decision' ? { ...p, modo: 'matriz' as const, rol: 'Tesorería' } : p,
      ),
    );
    expect(codigos(porMatriz)).toEqual([]);
  });

  it('criterios_decision', () => {
    const f = con(intereses, (ps) =>
      ps.map((p) => (p.tipo === 'decision' ? { ...p, criterios: null } : p)),
    );
    expect(codigos(f)).toEqual(['criterios_decision']);
  });

  it('limite_agente: autonomía sin límite mayor a cero', () => {
    for (const lim of [null, 0]) {
      const f = con(venta, (ps) =>
        ps.map((p) => (p.tipo === 'decision' ? { ...p, autonomiaLimite: lim } : p)),
      );
      expect(codigos(f)).toEqual(['limite_agente']);
    }
  });

  it('rol_en_pasos: manual sin rol y decisión no matricial sin rol', () => {
    const f = con(intereses, (ps) =>
      ps.map((p) => (p.tipo === 'manual' || p.tipo === 'decision' ? { ...p, rol: null } : p)),
    );
    const h = validarFlujo(f, todosAviso).filter((x) => x.codigo === 'rol_en_pasos');
    expect(h.map((x) => x.pasoOrden)).toEqual([1, 4]);
  });

  it('bancarizacion_en_pagos: el pago se reconoce por configuracion.pago, no por el nombre', () => {
    const sin = con(comprasAPago, (ps) => ps.filter((p) => p.regla !== 'bancarizacion'));
    expect(codigos(sin)).toEqual(['bancarizacion_en_pagos']);
    const soloNombre = con(sin, (ps) =>
      ps.map((p) => (p.nombre === 'Pago al proveedor' ? { ...p, configuracion: {} } : p)),
    );
    expect(codigos(soloNombre)).toEqual([]);
    const ingreso = { ...sin, familia: 'ingreso' as const };
    expect(codigos(ingreso)).toEqual([]);
    // La bancarización posterior al pago no sirve.
    const tarde = con(comprasAPago, (ps) => [
      ...ps.filter((p) => p.regla !== 'bancarizacion'),
      auto('bancarizacion', 'Tarde', N.ds),
    ]);
    expect(codigos(tarde)).toContain('bancarizacion_en_pagos');
  });

  it('impuestos_con_iva', () => {
    const f = con(venta, (ps) => ps.filter((p) => p.regla !== 'impuestos'));
    expect(codigos(f)).toEqual(['impuestos_con_iva']);
    expect(codigos({ ...f, tratamientoFiscal: 'sin_iva' })).toEqual([]);
  });

  it('cuentas_registro: el Registro sin alguna de las cuentas avisa; con las dos, no', () => {
    expect(codigos(intereses)).not.toContain('cuentas_registro');
    for (const configuracion of [
      {},
      { concepto: 'x' },
      { debe: 'Bancos' },
      { haber: 'Bancos' },
      { debe: '   ', haber: 'Bancos' },
      { debe: 'Bancos', haber: '' },
    ]) {
      const f = con(intereses, (ps) =>
        ps.map((p) => (p.tipo === 'registro' ? { ...p, configuracion } : p)),
      );
      expect(validarFlujo(f, todosAviso)).toEqual([
        {
          codigo: 'cuentas_registro',
          severidad: 'aviso',
          mensaje:
            '«Registro en tabla unificada»: indique la cuenta sugerida al debe y al haber; sin ellas, el asiento propuesto usará «Cuenta por asignar».',
          pasoOrden: 5,
        },
      ]);
    }
  });

  it('evidencia_documental', () => {
    const f = con(intereses, (ps) => ps.map((p) => ({ ...p, evidenciaExigida: null })));
    expect(codigos(f)).toEqual(['evidencia_documental']);
  });

  it('norma_citada exige el formato Norma:edición, cláusula', () => {
    expect(FORMATO_NORMA.test('ISO 9001:2026, 8.4')).toBe(true);
    for (const mala of [
      'ISO 9001 8.4',
      'ISO 9001:2026',
      ':2026, 8.4',
      ' ISO:2026, 8.4',
      'ISO:2026,8.4',
      '',
    ]) {
      expect(FORMATO_NORMA.test(mala)).toBe(false);
    }
    const f = con(intereses, (ps) =>
      ps.map((p) => (p.orden === 2 ? { ...p, norma: 'COSO 13' } : p)),
    );
    const h = validarFlujo(f, todosAviso);
    expect(h).toHaveLength(1);
    expect(h[0]).toMatchObject({ codigo: 'norma_citada', pasoOrden: 2, severidad: 'aviso' });
  });

  it('un control que falta en el mapa vale error (falla cerrada); los que están, su severidad', () => {
    const f = con(intereses, (ps) => ps.map((p) => ({ ...p, evidenciaExigida: null, norma: 'x' })));
    const vacio = validarFlujo(f, new Map());
    expect(vacio.length).toBeGreaterThan(0);
    expect(vacio.every((h) => h.severidad === 'error')).toBe(true);
    const mixto = validarFlujo(
      f,
      new Map<CodigoControl, 'error' | 'aviso'>([['evidencia_documental', 'aviso']]),
    );
    expect(mixto.find((h) => h.codigo === 'evidencia_documental')?.severidad).toBe('aviso');
    expect(mixto.find((h) => h.codigo === 'norma_citada')?.severidad).toBe('error');
  });
});

/* ---------- correcciones de la revisión ---------- */

describe('revisión del bloque 8', () => {
  const gerente = actor('g', ['Gerente financiero']);
  const sustituir = (f: FlujoDef, orden: number, extra: Partial<PasoDef>): FlujoDef => ({
    ...f,
    pasos: f.pasos.map((p) => (p.orden === orden ? { ...p, ...extra } : p)),
  });
  const corregirSinCambios: Evento = {
    tipo: 'corregir',
    actor: SOLICITANTE,
    cambios: {},
    fundamento: FUNDAMENTO,
  };
  const decidirSi: Evento = {
    tipo: 'decidir',
    actor: gerente,
    aprobar: true,
    fundamento: FUNDAMENTO,
  };

  it('un paso manual sin rol bloquea con acción de sistema y `corregir` lo retoma', () => {
    const f = sustituir(intereses, 1, { rol: null });
    const e = correr(f, datos(2140));
    expect(e.instancia.estado).toBe('bloqueada');
    expect(e.pendiente).toBeNull();
    expect(e.acciones.at(-1)).toMatchObject({
      actorTipo: 'sistema',
      resultado: 'Bloqueado',
      pasoOrden: 1,
      fundamento: 'El paso «Registro del rendimiento» no tiene un rol responsable.',
    });
    // Con el diseño ya corregido, `corregir` sin cambios retoma desde el mismo paso.
    const r = exitoso(aplicar(intereses, e.instancia, e.previas, corregirSinCambios, entorno()));
    expect(r.instancia.estado).toBe('en_curso');
    expect(r.pendiente).toMatchObject({
      tipo: 'manual',
      rolExigido: 'Tesorería',
      bloqueo: null,
    });
  });

  it('pendienteDe de un paso manual sin rol describe el bloqueo', () => {
    const f = sustituir(intereses, 1, { rol: null });
    const e = iniciar(intereses, datos(2140));
    expect(pendienteDe(f, e.instancia, e.previas, entorno())).toEqual({
      tipo: 'manual',
      pasoOrden: 1,
      rolExigido: null,
      origen: 'rol',
      recomendacionAgente: null,
      bloqueo: {
        motivo: 'sin_rol',
        mensaje: 'El paso «Registro del rendimiento» no tiene un rol responsable.',
      },
    });
  });

  it('pendienteDe describe cada motivo de bloqueo de una decisión', () => {
    const dec = correr(intereses, datos(2140), entorno(), enDecision);
    const ver = (f: FlujoDef, en: Entorno) =>
      pendienteDe(f, dec.instancia, dec.previas, en)?.bloqueo?.motivo;
    expect(ver(sustituir(intereses, 4, { modo: null }), entorno())).toBe('sin_modo');
    expect(ver(sustituir(intereses, 4, { rol: null }), entorno())).toBe('sin_rol');
    expect(
      pendienteDe(sustituir(intereses, 4, { modo: null }), dec.instancia, dec.previas, entorno())
        ?.rolExigido,
    ).toBe('Gerente financiero');
    const ambigua = entorno({
      matriz: [...matriz, { familia: 'ingreso', desde: 0, hasta: null, rol: 'Otro' }],
    });
    const m = sustituir(intereses, 4, { modo: 'matriz' });
    expect(ver(m, ambigua)).toBe('matriz_ambigua');
    expect(ver(m, entorno())).toBeUndefined();
  });

  it('decidir con la matriz cambiada bloquea; al agregar la regla, `corregir` reanuda', () => {
    const dec = correr(comprasAPago, datos(18500), entorno(), enDecision);
    const sin = entorno({ matriz: [] });
    const p = pendienteDe(comprasAPago, dec.instancia, dec.previas, sin);
    expect(p).toMatchObject({
      tipo: 'decision',
      origen: 'matriz',
      rolExigido: null,
      bloqueo: {
        motivo: 'sin_regla',
        mensaje: 'No hay una regla de autoridad vigente para Bs 18.500,00 en la familia costo.',
      },
    });
    const r = exitoso(aplicar(comprasAPago, dec.instancia, dec.previas, decidirSi, sin));
    expect(r.instancia.estado).toBe('bloqueada');
    expect(r.cierre).toBeNull();
    expect(r.acciones).toHaveLength(1);
    expect(r.acciones[0]).toMatchObject({
      actorTipo: 'sistema',
      resultado: 'Bloqueado',
      pasoNombre: 'Aprobación de la compra',
      fundamento: 'No hay una regla de autoridad vigente para Bs 18.500,00 en la familia costo.',
      datos: { motivo: 'sin_regla' },
    });
    const previas = [...dec.previas, ...r.acciones.map(aPrevia)];
    const sigue = exitoso(
      aplicar(comprasAPago, r.instancia, previas, corregirSinCambios, entorno()),
    );
    expect(sigue.instancia.estado).toBe('en_curso');
    expect(sigue.pendiente).toMatchObject({ tipo: 'decision', rolExigido: 'Gerente financiero' });
  });

  it('el bloqueo por matriz ambigua deja datos.motivo; el texto no cambia', () => {
    const ambigua = entorno({
      matriz: [...matriz, { familia: 'costo', desde: 0, hasta: null, rol: 'Otro' }],
    });
    const bloq = correr(comprasAPago, datos(18500), ambigua);
    expect(bloq.acciones.at(-1)).toMatchObject({
      fundamento: 'No hay una regla de autoridad vigente para Bs 18.500,00 en la familia costo.',
      datos: { motivo: 'matriz_ambigua' },
    });
  });

  it('decidir bloquea también si la decisión quedó sin modo o sin rol', () => {
    for (const cambio of [{ modo: null }, { rol: null }] as Partial<PasoDef>[]) {
      const dec = correr(intereses, datos(2140), entorno(), enDecision);
      const f = sustituir(intereses, 4, cambio);
      const r = exitoso(aplicar(f, dec.instancia, dec.previas, decidirSi, entorno()));
      expect(r.instancia.estado).toBe('bloqueada');
      expect(r.acciones[0]).toMatchObject({ actorTipo: 'sistema', resultado: 'Bloqueado' });
    }
  });

  it('iniciar exige un importe mayor que cero', () => {
    expect(() => iniciar(intereses, datos(0))).toThrow(RangeError);
    expect(() => iniciar(intereses, datos(-5))).toThrow(RangeError);
  });

  it('aplicar y pendienteDe rechazan un importe que no es número', () => {
    const e = iniciar(intereses, datos(2140));
    const texto = { ...e.instancia, datos: { ...e.instancia.datos, importe: '900' as never } };
    const ev: Evento = {
      tipo: 'ejecutar_manual',
      actor: SOLICITANTE,
      nota: null,
      evidencias: [EVIDENCIA],
    };
    expect(() => aplicar(intereses, texto, e.previas, ev, entorno())).toThrow(RangeError);
    expect(() => pendienteDe(intereses, texto, e.previas, entorno())).toThrow(RangeError);
  });

  it('corregir con un paso actual inexistente responde paso_no_esperado', () => {
    const bloq = correr(comprasAPago, datos(18500, { medioPago: 'efectivo' }));
    const raro: Instancia = { ...bloq.instancia, pasoActual: 99 };
    expect(rechazo(aplicar(comprasAPago, raro, bloq.previas, corregirSinCambios, entorno()))).toBe(
      'paso_no_esperado',
    );
  });
});
