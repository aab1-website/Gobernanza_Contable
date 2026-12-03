import type { FastifyRequest } from 'fastify';
import { describe, expect, it } from 'vitest';
import { ErrorHttp } from './errores-bd.js';
import { jsonCanonico, leerIdempotencia } from './idempotencia.js';

const solicitud = (cabecera?: string | string[]) =>
  ({
    headers: cabecera === undefined ? {} : { 'idempotency-key': cabecera },
  }) as unknown as FastifyRequest;
const CLAVE = 'clave-de-prueba-0001';

describe('idempotencia', () => {
  it('jsonCanonico no depende del orden de las claves', () => {
    expect(jsonCanonico({ b: 1, a: [{ d: 1, c: 2 }] })).toBe(
      jsonCanonico({ a: [{ c: 2, d: 1 }], b: 1 }),
    );
    expect(jsonCanonico({ a: 1, b: undefined })).toBe(jsonCanonico({ a: 1 }));
  });

  it('sin cabecera no hay idempotencia', () => {
    expect(leerIdempotencia(solicitud(), 'op', {})).toBeNull();
  });

  it('la huella cambia con el cuerpo y con la operación', () => {
    const a = leerIdempotencia(solicitud(CLAVE), 'op', { x: 1 });
    const b = leerIdempotencia(solicitud(CLAVE), 'op', { x: 2 });
    const c = leerIdempotencia(solicitud(CLAVE), 'otra', { x: 1 });
    const d = leerIdempotencia(solicitud(CLAVE), 'op', { x: 1 });
    expect(a?.huella).toBe(d?.huella);
    expect(a?.huella).not.toBe(b?.huella);
    expect(a?.huella).not.toBe(c?.huella);
  });

  it('una clave con formato inválido da 422', () => {
    for (const mala of [
      'corta',
      'con espacios en la clave',
      'a'.repeat(129),
      ['a'.repeat(16), 'b'],
    ]) {
      expect(() => leerIdempotencia(solicitud(mala), 'op', {})).toThrow(ErrorHttp);
    }
  });
});
