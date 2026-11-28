import { describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import type { Transaccion } from './base-datos.js';
import { exigirEmpresaActiva, validarEmpresaActiva } from './empresa-activa.js';

const USUARIO = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const EMPRESA = '11111111-1111-1111-1111-111111111111';

/** Base simulada: la persona es miembro solo de las empresas indicadas. */
function base(miembroDe: string[]) {
  const llamadas: { empresaId: string | null; usuarioId: string }[] = [];
  return {
    llamadas,
    enTransaccion: <T>(
      empresaId: string | null,
      usuarioId: string,
      fn: (cliente: Transaccion) => Promise<T>,
    ): Promise<T> => {
      llamadas.push({ empresaId, usuarioId });
      const cliente = {
        query: (_sql: string, valores: string[]) =>
          Promise.resolve({ rowCount: miembroDe.includes(valores[0] ?? '') ? 1 : 0 }),
      } as unknown as Transaccion;
      return fn(cliente);
    },
  };
}

describe('validarEmpresaActiva', () => {
  it('acepta una empresa con membresía y consulta sin empresa activa', async () => {
    const b = base([EMPRESA]);
    expect(await validarEmpresaActiva(b, USUARIO, EMPRESA.toUpperCase())).toEqual({
      ok: true,
      empresaId: EMPRESA,
    });
    expect(b.llamadas).toEqual([{ empresaId: null, usuarioId: USUARIO }]);
  });

  it('una empresa ajena da 403', async () => {
    const r = await validarEmpresaActiva(base([]), USUARIO, EMPRESA);
    expect(r).toEqual({ ok: false, estado: 403 });
  });

  it('una cabecera ausente, repetida o que no es UUID da 400 sin tocar la base', async () => {
    const b = base([EMPRESA]);
    for (const valor of [undefined, 'no-es-uuid', [EMPRESA, EMPRESA], `${EMPRESA}'; --`]) {
      expect(await validarEmpresaActiva(b, USUARIO, valor)).toEqual({ ok: false, estado: 400 });
    }
    expect(b.llamadas).toEqual([]);
  });
});

describe('exigirEmpresaActiva (preHandler)', () => {
  function montar(miembroDe: string[], usuarioId: string | null = USUARIO) {
    const app = Fastify();
    app.decorateRequest('usuarioId', null);
    app.decorateRequest('empresaId', null);
    app.addHook('onRequest', async (s) => {
      s.usuarioId = usuarioId;
    });
    app.get('/x', { preHandler: exigirEmpresaActiva(base(miembroDe)) }, async (s) => ({
      empresaId: s.empresaId,
    }));
    return app;
  }

  it('fija la empresa validada', async () => {
    const r = await montar([EMPRESA]).inject({ url: '/x', headers: { 'x-empresa-id': EMPRESA } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ empresaId: EMPRESA });
  });

  it('403 si la persona no es miembro y 400 si la cabecera falta', async () => {
    const app = montar([]);
    const ajena = await app.inject({ url: '/x', headers: { 'x-empresa-id': EMPRESA } });
    expect(ajena.statusCode).toBe(403);
    expect(ajena.headers['content-type']).toContain('application/problem+json');
    expect((await app.inject({ url: '/x' })).statusCode).toBe(400);
  });

  it('401 si la identidad no se resolvió antes', async () => {
    const r = await montar([EMPRESA], null).inject({
      url: '/x',
      headers: { 'x-empresa-id': EMPRESA },
    });
    expect(r.statusCode).toBe(401);
  });
});
