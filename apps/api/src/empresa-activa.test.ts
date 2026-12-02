import { describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import { exigirEmpresaActiva } from './empresa-activa.js';

const USUARIO = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const EMPRESA = '11111111-1111-1111-1111-111111111111';

// El gancho solo valida el formato: no toca la base. La pertenencia (403) se prueba en
// base-datos.test.ts (consultas), transaccion.integracion.test.ts (base real) y app.test.ts (403).
describe('exigirEmpresaActiva (preHandler)', () => {
  function montar(usuarioId: string | null = USUARIO) {
    const app = Fastify();
    app.decorateRequest('usuarioId', null);
    app.decorateRequest('empresaSolicitada', null);
    app.addHook('onRequest', async (s) => {
      s.usuarioId = usuarioId;
    });
    app.get('/x', { preHandler: exigirEmpresaActiva }, async (s) => ({
      empresaId: s.empresaSolicitada,
    }));
    return app;
  }

  it('fija la empresa de la cabecera en minúsculas', async () => {
    const r = await montar().inject({
      url: '/x',
      headers: { 'x-empresa-id': EMPRESA.toUpperCase() },
    });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ empresaId: EMPRESA });
  });

  it('400 si la cabecera falta, no es un UUID o trae una inyección', async () => {
    const app = montar();
    for (const valor of [undefined, 'no-es-uuid', `${EMPRESA}'; --`]) {
      const r = await app.inject({
        url: '/x',
        headers: valor === undefined ? {} : { 'x-empresa-id': valor },
      });
      expect(r.statusCode).toBe(400);
      expect(r.headers['content-type']).toContain('application/problem+json');
    }
  });

  it('400 si la cabecera viene repetida', async () => {
    const r = await montar().inject({
      url: '/x',
      headers: { 'x-empresa-id': [EMPRESA, EMPRESA] as unknown as string },
    });
    expect(r.statusCode).toBe(400);
  });

  it('401 si la identidad no se resolvió antes', async () => {
    const r = await montar(null).inject({ url: '/x', headers: { 'x-empresa-id': EMPRESA } });
    expect(r.statusCode).toBe(401);
  });
});
