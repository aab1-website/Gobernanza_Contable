import { describe, expect, it } from 'vitest';
import { ROL_ADMINISTRADOR, exigirAdministrador, rolesVigentes } from './autorizacion.js';
import type { Transaccion } from './base-datos.js';
import { ErrorHttp } from './errores-bd.js';

function cliente(roles: string[]) {
  const llamadas: unknown[][] = [];
  const c = {
    query: (_sql: string, valores: unknown[]) => {
      llamadas.push(valores);
      return Promise.resolve({ rows: roles.map((nombre) => ({ nombre })) });
    },
  } as unknown as Transaccion;
  return { c, llamadas };
}
const U = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

describe('autorización', () => {
  it('rolesVigentes devuelve los nombres y pasa la fecha', async () => {
    const { c, llamadas } = cliente(['Solicitante']);
    expect(await rolesVigentes(c, U, '2026-12-02')).toEqual(['Solicitante']);
    expect(llamadas[0]).toEqual([U, '2026-12-02']);
  });

  it('exige el rol reservado: 403 sin él y pasa con él', async () => {
    await expect(
      exigirAdministrador(cliente(['Solicitante']).c, U, '2026-12-02'),
    ).rejects.toMatchObject({ estado: 403 });
    await expect(exigirAdministrador(cliente([]).c, U, '2026-12-02')).rejects.toBeInstanceOf(
      ErrorHttp,
    );
    await expect(
      exigirAdministrador(cliente([ROL_ADMINISTRADOR]).c, U, '2026-12-02'),
    ).resolves.toBeUndefined();
  });
});
