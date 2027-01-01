import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FORMATO_NORMA, validarFlujo } from '@gobernanza/motor';
import type {
  AccionPrevia,
  CodigoRegla,
  ContextoRegla,
  DatosInstancia,
  FlujoDef,
} from '@gobernanza/motor';
import {
  CONTROLES_BO,
  PLANTILLAS_BO,
  SEVERIDADES_BO,
  aPuntosBasicos,
  bsACentavos,
  calcularImpuestos,
  crearReglasBolivia,
  flujoDePlantilla,
  formatearBs,
  generarSemillasSql,
  parametrosBoPorDefecto,
  pasoAContrato,
  porPuntosBasicos,
} from './index.js';
import type { EntradaImpuestos, ParametrosBo } from './index.js';

const P = parametrosBoPorDefecto();
const entrada = (o: Partial<EntradaImpuestos>): EntradaImpuestos => ({
  familia: 'costo',
  tratamientoFiscal: 'iva',
  importe: 1850000,
  conFactura: true,
  tipoCompra: 'bien',
  regimenIva: 'incluido',
  pb: P.pb,
  ...o,
});

describe('parámetros por defecto', () => {
  it('convierte a puntos básicos y centavos', () => {
    expect(P.pb).toEqual({
      iva: 1300,
      it: 300,
      retIueBienes: 500,
      retIueServicios: 1250,
      retIt: 300,
    });
    expect(P.umbralBancarizacion).toBe(5000000);
    expect(P.regimenIva).toBe('incluido');
    expect(P.verificados.iva_alicuota).toBe(true);
    expect(P.verificados.ret_it).toBe(false);
    expect(aPuntosBasicos(12.5)).toBe(1250);
    expect(bsACentavos(18500.5)).toBe(1850050);
  });
});

describe('impuestos', () => {
  it('costo con factura, IVA incluido', () => {
    expect(calcularImpuestos(entrada({}))).toEqual({
      neto: 1609500,
      iva: 240500,
      total: 1850000,
      retencionIue: 0,
      retencionIt: 0,
      it: 0,
      liquido: 1850000,
    });
  });
  it('costo con factura, IVA separado', () => {
    const r = calcularImpuestos(entrada({ regimenIva: 'separado' }));
    expect(r.neto).toBe(Math.round(1850000 / 1.13));
    expect(r.neto).toBe(1637168);
    expect(r.iva).toBe(1850000 - 1637168);
    expect(r.liquido).toBe(1850000);
  });
  it('costo sin factura: retención de bienes y de servicios', () => {
    const bienes = calcularImpuestos(entrada({ conFactura: false }));
    expect(bienes).toMatchObject({
      neto: 1850000,
      iva: 0,
      retencionIue: 92500,
      retencionIt: 55500,
      liquido: 1850000 - 92500 - 55500,
    });
    const servicios = calcularImpuestos(entrada({ conFactura: false, tipoCompra: 'servicio' }));
    expect(servicios.retencionIue).toBe(231250);
    const sinTipo = calcularImpuestos(entrada({ conFactura: false, tipoCompra: null }));
    expect(sinTipo.retencionIue).toBe(92500);
  });
  it('ingreso con IVA lleva IT y el líquido es el total', () => {
    const r = calcularImpuestos(entrada({ familia: 'ingreso', conFactura: false }));
    expect(r).toMatchObject({ iva: 240500, neto: 1609500, it: 55500, liquido: 1850000 });
    const sep = calcularImpuestos(entrada({ familia: 'ingreso', regimenIva: 'separado' }));
    expect(sep.neto).toBe(1637168);
  });
  it('planilla, donativo e intereses no llevan impuestos', () => {
    expect(calcularImpuestos(entrada({ tratamientoFiscal: 'sin_iva' }))).toEqual({
      neto: 1850000,
      iva: 0,
      total: 1850000,
      retencionIue: 0,
      retencionIt: 0,
      it: 0,
      liquido: 1850000,
    });
  });
  it('redondea mitad hacia arriba', () => {
    expect(porPuntosBasicos(5, 1300)).toBe(1); // 0,65 -> 1
    expect(porPuntosBasicos(3, 1300)).toBe(0); // 0,39 -> 0
    expect(porPuntosBasicos(1, 5000)).toBe(1); // 0,5 -> 1
    expect(porPuntosBasicos(0, 1300)).toBe(0);
  });
  it('rechaza importes y alícuotas inválidos', () => {
    expect(() => calcularImpuestos(entrada({ importe: 10.5 }))).toThrow(RangeError);
    expect(() => calcularImpuestos(entrada({ importe: -1 }))).toThrow(RangeError);
    expect(() => calcularImpuestos(entrada({ pb: { ...P.pb, iva: -1 } }))).toThrow(RangeError);
    expect(() => porPuntosBasicos(100, 1.5)).toThrow(RangeError);
  });
});

describe('formatearBs', () => {
  it('da el formato boliviano', () => {
    expect(formatearBs(1850000)).toBe('18.500,00');
    expect(formatearBs(5)).toBe('0,05');
  });
});

const datos = (o: Partial<DatosInstancia> = {}): DatosInstancia => ({
  descripcion: 'x',
  contraparte: 'Proveedor',
  importe: 1850000,
  documentoNumero: '1234',
  fechaDocumento: '2026-12-01',
  medioPago: 'transferencia',
  conFactura: true,
  tipoCompra: 'bien',
  contraparteVerificada: true,
  dentroPresupuesto: true,
  ...o,
});
const flujoDe = (o: Partial<FlujoDef> = {}): FlujoDef => ({
  nombre: 'F',
  version: 1,
  familia: 'costo',
  tratamientoFiscal: 'iva',
  pasos: [],
  ...o,
});
const ctx = (
  d: Partial<DatosInstancia> = {},
  f: Partial<FlujoDef> = {},
  acciones: AccionPrevia[] = [],
): ContextoRegla => ({
  flujo: flujoDe(f),
  instancia: { estado: 'en_curso', pasoActual: 1, solicitanteId: 'u', datos: datos(d) },
  acciones,
});
const REGLAS = crearReglasBolivia(P, { exigirVerificados: false });
const evalua = (r: CodigoRegla, c: ContextoRegla) => REGLAS.evaluar(r, c);

describe('reglas de Bolivia', () => {
  it('presupuesto', () => {
    expect(evalua('presupuesto', ctx())).toEqual({
      conforme: true,
      fundamento: 'Importe dentro del presupuesto disponible (declarado por el solicitante).',
    });
    const r = evalua('presupuesto', ctx({ dentroPresupuesto: false }));
    expect(r.conforme).toBe(false);
    expect(r.fundamento).toContain('(declarado por el solicitante)');
  });
  it('contraparte', () => {
    expect(evalua('contraparte', ctx()).conforme).toBe(true);
    expect(evalua('contraparte', ctx()).fundamento).toContain('(declarado por el solicitante)');
    const r = evalua('contraparte', ctx({ contraparteVerificada: false }));
    expect(r.conforme).toBe(false);
    expect(r.fundamento).toContain('(declarado por el solicitante)');
  });
  it('documento', () => {
    expect(evalua('documento', ctx())).toEqual({
      conforme: true,
      fundamento: 'Documento N.º 1234 registrado. La validación ante el SIN llega en la fase 5.',
    });
    expect(evalua('documento', ctx({ documentoNumero: null })).conforme).toBe(false);
    const sin = evalua('documento', ctx({ conFactura: false, documentoNumero: null }));
    expect(sin).toEqual({
      conforme: true,
      fundamento: 'Operación sin factura: se aplicarán retenciones de IUE e IT.',
    });
    // Un ingreso sin factura sigue exigiendo el documento.
    expect(
      evalua('documento', ctx({ conFactura: false, documentoNumero: null }, { familia: 'ingreso' }))
        .conforme,
    ).toBe(false);
  });
  it('expediente', () => {
    const ev = { tipo: 't', nombre: 'n', sha256: 'a'.repeat(64) };
    const acciones: AccionPrevia[] = [
      { pasoOrden: 1, resultado: 'Ejecutado', usuarioId: null, evidencias: [ev] },
      { pasoOrden: 2, resultado: 'Conforme', usuarioId: null, evidencias: [] },
    ];
    expect(evalua('expediente', ctx({}, {}, acciones)).fundamento).toBe(
      '1 evidencias registradas en los pasos previos; expediente completo.',
    );
    expect(evalua('expediente', ctx()).fundamento).toBe('El expediente no tiene evidencias.');
    expect(evalua('expediente', ctx()).conforme).toBe(false);
  });
  it('bancarización', () => {
    expect(evalua('bancarizacion', ctx({ importe: 4999999, medioPago: 'efectivo' })).conforme).toBe(
      true,
    );
    const ef = evalua('bancarizacion', ctx({ importe: 5000000, medioPago: 'efectivo' }));
    expect(ef).toEqual({
      conforme: false,
      fundamento:
        'Pago de Bs 50.000,00 en efectivo. Desde Bs 50.000,00 se exige un medio bancario.',
    });
    expect(evalua('bancarizacion', ctx({ importe: 5000000, medioPago: null }))).toEqual({
      conforme: false,
      fundamento: 'Falta el medio de pago; desde Bs 50.000,00 se exige un medio bancario.',
    });
    expect(evalua('bancarizacion', ctx({ importe: 5000000, medioPago: 'cheque' })).conforme).toBe(
      true,
    );
    expect(evalua('bancarizacion', ctx({ importe: 100, medioPago: null })).conforme).toBe(true);
  });
  it('impuestos', () => {
    const r = evalua('impuestos', ctx());
    expect(r.conforme).toBe(true);
    expect(r.fundamento).toBe(
      'Neto Bs 16.095,00; IVA Bs 2.405,00; retenciones Bs 0,00. Régimen de IVA: incluido en el precio.',
    );
    expect(r.datos).toMatchObject({ iva: 240500 });
    const ing = evalua('impuestos', ctx({}, { familia: 'ingreso' }));
    expect(ing.fundamento).toContain('; IT Bs 555,00.');
    const sep = crearReglasBolivia({ ...P, regimenIva: 'separado' }, { exigirVerificados: false });
    expect(sep.evaluar('impuestos', ctx()).fundamento).toContain('separado sobre precio neto');
  });
  it('exigirVerificados deja no conforme la regla con parámetros sin validar', () => {
    const estricto = crearReglasBolivia(P, { exigirVerificados: true });
    const ban = estricto.evaluar('bancarizacion', ctx());
    expect(ban).toMatchObject({
      conforme: false,
      fundamento:
        'El parámetro umbral_bancarizacion no tiene validación profesional; no se usa en producción.',
    });
    const sinFact = estricto.evaluar(
      'impuestos',
      ctx({ conFactura: false, tipoCompra: 'servicio' }),
    );
    expect(sinFact.fundamento).toContain('El parámetro ret_it no tiene validación profesional');
    expect(sinFact.fundamento).toContain('ret_iue_servicios');
    expect(estricto.evaluar('impuestos', ctx({ conFactura: false })).fundamento).toContain(
      'ret_iue_bienes',
    );
    expect(estricto.evaluar('impuestos', ctx({}, { familia: 'ingreso' })).fundamento).toContain(
      'it_alicuota',
    );
    // Con IVA y factura solo intervienen parámetros verificados: conforme.
    expect(estricto.evaluar('impuestos', ctx()).conforme).toBe(true);
    // Sin IVA y reglas sin parámetros: no se exige nada.
    expect(estricto.evaluar('impuestos', ctx({}, { tratamientoFiscal: 'sin_iva' })).conforme).toBe(
      true,
    );
    expect(estricto.evaluar('presupuesto', ctx()).conforme).toBe(true);
    // Con todo validado, la bancarización deja de bloquear.
    const todo: ParametrosBo = {
      ...P,
      verificados: Object.fromEntries(
        Object.keys(P.verificados).map((k) => [k, true]),
      ) as ParametrosBo['verificados'],
    };
    expect(
      crearReglasBolivia(todo, { exigirVerificados: true }).evaluar('bancarizacion', ctx())
        .conforme,
    ).toBe(true);
  });
});

describe('plantillas', () => {
  it('son las 7 esperadas, con su APQC', () => {
    expect(PLANTILLAS_BO.map((p) => p.codigoApqc)).toEqual([
      '9.6.1',
      '9.6.2',
      '9.5',
      null,
      '9.4',
      '9.2',
      '9.7',
    ]);
  });
  it.each(PLANTILLAS_BO.map((p) => [p.nombre, p] as const))(
    '%s pasa validarFlujo sin errores',
    (_n, p) => {
      const h = validarFlujo(flujoDePlantilla(p), SEVERIDADES_BO);
      expect(h.filter((x) => x.severidad === 'error')).toEqual([]);
      expect(p.pasos.every((x) => FORMATO_NORMA.test(x.norma))).toBe(true);
    },
  );
  it('marca el pago solo donde corresponde y no en la entrega del fondo (D14)', () => {
    const pagos = PLANTILLAS_BO.flatMap((p) =>
      p.pasos.filter((x) => x.configuracion.pago === true).map((x) => `${p.nombre}/${x.nombre}`),
    );
    expect(pagos).toEqual([
      'Compras a pago/Pago al proveedor',
      'Planillas/Pago de sueldos',
      'Donativos/Pago del donativo',
      'Inversión en activos/Pago al proveedor',
    ]);
  });
  it('fija la autonomía de los agentes', () => {
    const agente = (n: string) =>
      PLANTILLAS_BO.find((p) => p.nombre === n)?.pasos.find((x) => x.modo === 'agente');
    expect(agente('Compras a pago')).toMatchObject({ autonomia: 'recomienda', autonomiaLimite: 0 });
    expect(agente('Gastos y rendiciones')).toMatchObject({
      autonomia: 'decide',
      autonomiaLimite: 200000,
    });
    expect(agente('Venta a cobro')).toMatchObject({
      autonomia: 'decide',
      autonomiaLimite: 1000000,
    });
  });
  it('convierte un paso a la forma del contrato, con importes en Bs', () => {
    const venta = PLANTILLAS_BO.find((p) => p.nombre === 'Venta a cobro');
    const paso = venta?.pasos.find((x) => x.modo === 'agente');
    expect(paso && pasoAContrato(paso)).toEqual({
      nombre: 'Aprobación de crédito',
      tipo: 'decision',
      rol: 'Gerente financiero',
      norma: 'COSO:2013, principio 10',
      modo: 'agente',
      autonomiaLimite: 10000,
      criterios: 'Cliente verificado y sin observaciones',
      configuracion: { autonomia: 'decide' },
    });
    const auto = venta?.pasos.find((x) => x.regla === 'documento');
    expect(auto && pasoAContrato(auto)).toEqual({
      nombre: 'Validar documento fiscal',
      tipo: 'automatico',
      norma: 'RND 102100000011:por confirmar, por confirmar',
      regla: 'documento',
      configuracion: {},
    });
    const manual = venta?.pasos[0];
    expect(manual && pasoAContrato(manual)).toMatchObject({ evidenciaExigida: 'Pedido' });
  });
});

describe('controles', () => {
  it('son los 13 códigos, con bancarización y evidencia como error (D7)', () => {
    expect(CONTROLES_BO).toHaveLength(13);
    expect(new Set(CONTROLES_BO.map((c) => c.codigo)).size).toBe(13);
    expect(SEVERIDADES_BO.get('bancarizacion_en_pagos')).toBe('error');
    expect(SEVERIDADES_BO.get('evidencia_documental')).toBe('error');
    expect(SEVERIDADES_BO.get('cuentas_registro')).toBe('aviso');
    expect(CONTROLES_BO.every((c) => FORMATO_NORMA.test(c.norma))).toBe(true);
  });
});

describe('semillas', () => {
  it('el archivo versionado es idéntico a lo generado', () => {
    const ruta = fileURLToPath(new URL('../../../db/semillas/0001_bolivia.sql', import.meta.url));
    expect(readFileSync(ruta, 'utf8')).toBe(generarSemillasSql());
  });
  it('es idempotente, escapa comillas y no lleva importes en centavos en la definición', () => {
    const sql = generarSemillasSql();
    expect(sql.match(/INSERT INTO/g)).toHaveLength(7 + 7 + 13 + 7);
    expect(sql.match(/ON CONFLICT DO NOTHING/g)).toHaveLength(34);
    expect(sql).toContain('"autonomiaLimite":2000');
    expect(sql).toContain("'DS 27874 (por confirmar)'");
    expect(sql).toContain('{"v":12.5}');
  });
});
