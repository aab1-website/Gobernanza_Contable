import { describe, expect, it } from 'vitest';
import { ErrorHttp, traducirErrorBd } from './errores-bd.js';

describe('traducirErrorBd', () => {
  it('P0001 da 422 con el mensaje del disparador', () => {
    const e = traducirErrorBd({ code: 'P0001', message: 'El valor 80000 es menos estricto' });
    expect(e).toBeInstanceOf(ErrorHttp);
    expect(e).toMatchObject({ estado: 422, detalle: 'El valor 80000 es menos estricto' });
  });

  it('23505 y 23503 dan 422 genérico, sin filtrar detalle de la base', () => {
    const unico = traducirErrorBd({ code: '23505', message: 'duplicate key flujo_pkey' });
    const foranea = traducirErrorBd({ code: '23503', message: 'violates foreign key paso_rol_fk' });
    expect(unico?.estado).toBe(422);
    expect(foranea?.estado).toBe(422);
    expect(unico?.detalle).not.toMatch(/flujo_pkey/);
    expect(foranea?.detalle).not.toMatch(/paso_rol_fk/);
  });

  it('40P01 y 40001 (interbloqueo, serialización) dan 409 sin detalle técnico', () => {
    for (const code of ['40P01', '40001']) {
      const e = traducirErrorBd({ code, message: 'deadlock detected, process 123' });
      expect(e?.estado).toBe(409);
      expect(e?.detalle).not.toMatch(/deadlock|123/);
    }
  });

  it('22007 y 22008 (fecha inválida o fuera de rango) dan 422', () => {
    expect(
      traducirErrorBd({ code: '22007', message: 'invalid input syntax for type date' })?.estado,
    ).toBe(422);
    expect(traducirErrorBd({ code: '22008', message: 'date out of range' })?.estado).toBe(422);
  });

  it('cualquier otro error no se traduce', () => {
    expect(traducirErrorBd({ code: '42P01', message: 'no existe' })).toBeNull();
    expect(traducirErrorBd(new Error('x'))).toBeNull();
    expect(traducirErrorBd(null)).toBeNull();
    expect(traducirErrorBd('texto')).toBeNull();
  });
});
