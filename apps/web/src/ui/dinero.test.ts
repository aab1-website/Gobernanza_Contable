// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { bsACentavos, bsTextoANumero, centavosABs, centavosABsTexto } from './dinero';

describe('dinero', () => {
  it('convierte Bs a centavos sin coma flotante', () => {
    expect(bsACentavos(0)).toBe(0);
    expect(bsACentavos(18.5)).toBe(1850);
    expect(bsACentavos(2000)).toBe(200000);
    expect(bsACentavos('0.07')).toBe(7);
    expect(bsACentavos(1.15)).toBe(115);
    expect(bsACentavos(4.35)).toBe(435);
  });

  it('rechaza más de 2 decimales, negativos, notación científica y no numéricos', () => {
    for (const malo of [0.001, 0.1 + 0.2, -1, 1e21, 1e-7, 'abc', '', '1,5', Number.NaN]) {
      expect(() => bsACentavos(malo)).toThrow(RangeError);
    }
  });

  it('la parte entera admite 13 dígitos como máximo', () => {
    expect(bsACentavos('9999999999999.99')).toBe(999999999999999);
    expect(() => bsACentavos('10000000000000')).toThrow(RangeError);
    expect(() => bsACentavos('9999999999999999')).toThrow(RangeError);
  });

  it('convierte centavos a texto y a Bs', () => {
    expect(centavosABsTexto(1850)).toBe('18.50');
    expect(centavosABsTexto(5)).toBe('0.05');
    expect(centavosABs(200000)).toBe(2000);
    expect(() => centavosABsTexto(1.5)).toThrow(RangeError);
    expect(() => centavosABsTexto(-1)).toThrow(RangeError);
  });

  it('bsTextoANumero acepta importes válidos y devuelve null en los demás', () => {
    expect(bsTextoANumero(' 18.5 ')).toBe(18.5);
    expect(bsTextoANumero('2000')).toBe(2000);
    expect(bsTextoANumero('1,5')).toBeNull();
    expect(bsTextoANumero('')).toBeNull();
  });
});
