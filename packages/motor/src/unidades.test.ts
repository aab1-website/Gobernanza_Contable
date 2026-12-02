import { describe, expect, it } from 'vitest';
import {
  SIN_AGENTE,
  centavosATexto,
  esCentavos,
  exigirCentavos,
  limiteEfectivoAgente,
  rolPorMatriz,
  type PasoDef,
  type ReglaAutoridad,
} from './index.js';

const paso = (autonomiaLimite: number | null): PasoDef => ({
  orden: 1,
  nombre: 'Decisión',
  tipo: 'decision',
  rol: 'Gerente',
  norma: 'COSO:2013, principio 10',
  evidenciaExigida: null,
  regla: null,
  modo: 'agente',
  autonomia: 'decide',
  autonomiaLimite,
  criterios: 'Criterios',
  configuracion: {},
});

describe('dinero', () => {
  it('acepta solo enteros seguros', () => {
    expect(esCentavos(0)).toBe(true);
    expect(esCentavos(1850000)).toBe(true);
    expect(esCentavos(1.5)).toBe(false);
    expect(esCentavos(Number.MAX_SAFE_INTEGER + 1)).toBe(false);
    expect(esCentavos(Number.NaN)).toBe(false);
    expect(esCentavos('10')).toBe(false);
    expect(() => exigirCentavos(10.5)).toThrow(RangeError);
    expect(() => exigirCentavos(10, 'importe')).not.toThrow();
  });

  it('da formato de bolivianos', () => {
    expect(centavosATexto(1850000)).toBe('18.500,00');
    expect(centavosATexto(5)).toBe('0,05');
    expect(centavosATexto(123456789)).toBe('1.234.567,89');
    expect(centavosATexto(-250)).toBe('-2,50');
    expect(() => centavosATexto(0.5)).toThrow(RangeError);
  });
});

describe('rolPorMatriz', () => {
  const m: ReglaAutoridad[] = [
    { familia: 'costo', desde: 0, hasta: 500000, rol: 'Jefe de área' },
    { familia: 'costo', desde: 500000, hasta: 5000000, rol: 'Gerente financiero' },
    { familia: 'costo', desde: 5000000, hasta: null, rol: 'Gerente general' },
    { familia: 'ingreso', desde: 0, hasta: null, rol: 'Gerente financiero' },
  ];

  it('cubre [desde, hasta): el borde superior pertenece al tramo siguiente', () => {
    expect(rolPorMatriz(m, 'costo', 499999)).toEqual({ ok: true, rol: 'Jefe de área' });
    expect(rolPorMatriz(m, 'costo', 500000)).toEqual({ ok: true, rol: 'Gerente financiero' });
    expect(rolPorMatriz(m, 'costo', 4999999)).toEqual({ ok: true, rol: 'Gerente financiero' });
    expect(rolPorMatriz(m, 'costo', 5000000)).toEqual({ ok: true, rol: 'Gerente general' });
    expect(rolPorMatriz(m, 'ingreso', 99999999)).toEqual({ ok: true, rol: 'Gerente financiero' });
  });

  it('sin regla', () => {
    expect(rolPorMatriz([], 'costo', 100)).toEqual({ ok: false, motivo: 'sin_regla' });
    expect(rolPorMatriz(m.slice(0, 1), 'costo', 500000)).toEqual({
      ok: false,
      motivo: 'sin_regla',
    });
    expect(rolPorMatriz(m.slice(0, 3), 'ingreso', 1)).toEqual({ ok: false, motivo: 'sin_regla' });
  });

  it('matriz ambigua', () => {
    const solapada: ReglaAutoridad[] = [
      { familia: 'costo', desde: 0, hasta: null, rol: 'A' },
      { familia: 'costo', desde: 100, hasta: 200, rol: 'B' },
    ];
    expect(rolPorMatriz(solapada, 'costo', 150)).toEqual({
      ok: false,
      motivo: 'matriz_ambigua',
    });
  });

  it('rechaza un importe que no es entero seguro', () => {
    expect(() => rolPorMatriz(m, 'costo', 10.5)).toThrow(RangeError);
  });
});

describe('limiteEfectivoAgente', () => {
  it('es el mínimo de los tres valores', () => {
    expect(limiteEfectivoAgente(paso(200000), 500000, 1000000)).toBe(200000);
    expect(limiteEfectivoAgente(paso(900000), 500000, 1000000)).toBe(500000);
    expect(limiteEfectivoAgente(paso(900000), 800000, 600000)).toBe(600000);
  });

  it('un límite nulo en el paso vale 0', () => {
    expect(limiteEfectivoAgente(paso(null), 500000, 1000000)).toBe(0);
  });

  it('rechaza valores que no son enteros seguros', () => {
    expect(() => limiteEfectivoAgente(paso(1.5), 1, 1)).toThrow(RangeError);
    expect(() => limiteEfectivoAgente(paso(1), 1.5, 1)).toThrow(RangeError);
    expect(() => limiteEfectivoAgente(paso(1), 1, 1.5)).toThrow(RangeError);
  });
});

describe('SIN_AGENTE', () => {
  it('siempre escala, con el texto del plan', () => {
    const ctx = {} as Parameters<typeof SIN_AGENTE.evaluar>[1];
    expect(SIN_AGENTE.evaluar(paso(100), ctx, 100)).toEqual({
      tipo: 'escalar',
      motivo: 'Agente de IA no habilitado hasta la fase 6; decide una persona.',
    });
  });
});
