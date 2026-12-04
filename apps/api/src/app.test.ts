import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { construirApp } from './app.js';
import { SinAccesoEmpresa, type BaseDatos } from './base-datos.js';
import { exigirEmpresaActiva } from './empresa-activa.js';
import { cargarConfiguracion } from './config.js';
import { crearVerificador } from './identidad.js';
import { PROYECTO_PRUEBA, crearEmisorPrueba } from './prueba/ayuda-identidad.js';

const config = cargarConfiguracion({
  APP_ENV: 'staging',
  IDP_PROYECTO: PROYECTO_PRUEBA,
  APP_VERSION: '1.2.3',
  COMMIT_SHA: 'abc1234',
  PGHOST: '10.10.0.2',
  PGDATABASE: 'gobernanza',
  PGUSER: 'api',
  PGPASSWORD: 'no-es-un-secreto-real',
});

const USUARIO = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const emisor = await crearEmisorPrueba();
const verificador = crearVerificador({ proyecto: PROYECTO_PRUEBA, jwks: emisor.jwks });
const tokenValido = await emisor.firmar();
const conToken = { authorization: `Bearer ${tokenValido}` };

function baseSimulada(
  sonda: () => Promise<void>,
  enTransaccion: BaseDatos['enTransaccion'] = () => Promise.reject(new Error('no se usa')),
  usuarioPorSub: BaseDatos['usuarioPorSub'] = () => Promise.resolve(USUARIO),
): BaseDatos & { cerrada: boolean } {
  const base = {
    cerrada: false,
    sonda,
    enTransaccion,
    enTransaccionDeEmpresa: () => Promise.reject(new Error('no se usa')),
    usuarioPorSub,
    consumirCupos: () => Promise.resolve(0),
    cerrar: () => {
      base.cerrada = true;
      return Promise.resolve();
    },
  };
  return base;
}

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

function crear(
  sonda: () => Promise<void> = () => Promise.resolve(),
  enTransaccion?: BaseDatos['enTransaccion'],
  usuarioPorSub?: BaseDatos['usuarioPorSub'],
) {
  const baseDatos = baseSimulada(sonda, enTransaccion, usuarioPorSub);
  app = construirApp({ config, baseDatos, verificador, nivelRegistro: 'silent' });
  return { app, baseDatos };
}

const CABECERAS = [
  'strict-transport-security',
  'content-security-policy',
  'x-content-type-options',
  'referrer-policy',
] as const;

describe('endpoints', () => {
  it('GET / responde 200 con un JSON breve', async () => {
    const r = await crear().app.inject({ method: 'GET', url: '/' });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ servicio: 'gobernanza-contable-api', estado: 'activo' });
  });

  it('GET /salud responde 200 cuando la base contesta', async () => {
    const r = await crear().app.inject({ method: 'GET', url: '/salud' });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ estado: 'ok', baseDatos: 'ok' });
  });

  it('GET /salud responde 503 problem+json cuando la base no contesta, sin filtrar el error', async () => {
    const r = await crear(() =>
      Promise.reject(new Error('password authentication failed for user "api"')),
    ).app.inject({
      method: 'GET',
      url: '/salud',
    });
    expect(r.statusCode).toBe(503);
    expect(r.headers['content-type']).toContain('application/problem+json');
    expect(r.json()).toEqual({
      type: 'about:blank',
      title: 'Servicio no disponible',
      status: 503,
      detail: 'La base de datos no responde.',
    });
    expect(r.body).not.toContain('password');
  });

  it('GET /version devuelve versión, ambiente y commit del entorno', async () => {
    const r = await crear().app.inject({ method: 'GET', url: '/version' });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ version: '1.2.3', ambiente: 'staging', commit: 'abc1234' });
  });

  it('no expone /healthz (Cloud Run reserva las rutas que terminan en «z»)', async () => {
    const r = await crear().app.inject({ method: 'GET', url: '/healthz', headers: conToken });
    expect(r.statusCode).toBe(404);
  });
});

describe('GET /empresas', () => {
  const fila = { id: 'e1', razonSocial: 'Empresa Uno', nit: '1', pais: 'BO' };
  function conFilas(rows: unknown[]) {
    const llamadas: { usuarioId: string }[] = [];
    const enTransaccion = ((usuarioId, fn) => {
      llamadas.push({ usuarioId });
      return fn({ query: () => Promise.resolve({ rows }) } as never);
    }) as BaseDatos['enTransaccion'];
    return { llamadas, enTransaccion };
  }

  it('sin token responde 401 problem+json', async () => {
    const r = await crear().app.inject({ method: 'GET', url: '/v1/empresas' });
    expect(r.statusCode).toBe(401);
    expect(r.headers['content-type']).toContain('application/problem+json');
  });

  it('un token válido pero de una persona inactiva responde 401', async () => {
    const r = await crear(undefined, undefined, () => Promise.resolve(null)).app.inject({
      method: 'GET',
      url: '/v1/empresas',
      headers: conToken,
    });
    expect(r.statusCode).toBe(401);
  });

  it('con token válido lista las empresas de la persona, sin empresa activa', async () => {
    const { llamadas, enTransaccion } = conFilas([fila]);
    const r = await crear(undefined, enTransaccion).app.inject({
      method: 'GET',
      url: '/v1/empresas',
      headers: conToken,
    });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual([fila]);
    expect(llamadas).toEqual([{ usuarioId: USUARIO }]);
  });

  it('la ruta sin el prefijo /v1 no existe: 404 con token y 401 sin él', async () => {
    const a = crear().app;
    expect(
      (await a.inject({ method: 'GET', url: '/empresas', headers: conToken })).statusCode,
    ).toBe(404);
    expect((await a.inject({ method: 'GET', url: '/empresas' })).statusCode).toBe(401);
  });

  it('un token en X-Serverless-Authorization no sustituye a Authorization', async () => {
    const r = await crear().app.inject({
      method: 'GET',
      url: '/v1/empresas',
      headers: { 'x-serverless-authorization': `Bearer ${tokenValido}` },
    });
    expect(r.statusCode).toBe(401);
  });
});

describe('empresa activa', () => {
  const EMPRESA = '11111111-1111-1111-1111-111111111111';

  it('SinAccesoEmpresa se traduce en 403 problem+json sin detalles', async () => {
    const { app: a, baseDatos } = crear();
    baseDatos.enTransaccionDeEmpresa = () => Promise.reject(new SinAccesoEmpresa());
    a.get('/v1/x', { preHandler: exigirEmpresaActiva }, (s) => {
      if (s.usuarioId === null || s.empresaSolicitada === null)
        throw new Error('contexto no resuelto');
      return baseDatos.enTransaccionDeEmpresa(s.empresaSolicitada, s.usuarioId, () =>
        Promise.resolve('no debe correr'),
      );
    });
    const r = await a.inject({
      method: 'GET',
      url: '/v1/x',
      headers: { ...conToken, 'x-empresa-id': EMPRESA },
    });
    expect(r.statusCode).toBe(403);
    expect(r.headers['content-type']).toContain('application/problem+json');
    expect(r.json()).toEqual({
      type: 'about:blank',
      title: 'Sin acceso a la empresa',
      status: 403,
    });
  });
});

describe('errores', () => {
  it('una ruta inexistente da 404 en problem+json', async () => {
    const r = await crear().app.inject({ method: 'GET', url: '/no-existe', headers: conToken });
    expect(r.statusCode).toBe(404);
    expect(r.headers['content-type']).toContain('application/problem+json');
    expect(r.json()).toEqual({ type: 'about:blank', title: 'No encontrado', status: 404 });
  });

  it('sin token, una ruta inexistente da 401 (denegar por defecto): no revela qué rutas existen', async () => {
    const r = await crear().app.inject({ method: 'GET', url: '/no-existe' });
    expect(r.statusCode).toBe(401);
    expect(r.json()).toEqual({ type: 'about:blank', title: 'No autorizado', status: 401 });
  });

  it('un método no permitido no filtra detalles', async () => {
    const r = await crear().app.inject({ method: 'DELETE', url: '/', headers: conToken });
    expect(r.statusCode).toBe(404);
    expect(r.headers['content-type']).toContain('application/problem+json');
  });

  it('un error interno da 500 genérico en problem+json', async () => {
    const { app: a } = crear();
    a.get('/falla', () => {
      throw new Error('detalle interno: conexión a 10.10.0.2');
    });
    const r = await a.inject({ method: 'GET', url: '/falla', headers: conToken });
    expect(r.statusCode).toBe(500);
    expect(r.headers['content-type']).toContain('application/problem+json');
    expect(r.json()).toEqual({ type: 'about:blank', title: 'Error interno', status: 500 });
    expect(r.body).not.toContain('10.10.0.2');
  });
});

describe('cabeceras de seguridad', () => {
  for (const url of ['/', '/salud', '/version', '/no-existe', '/v1/empresas']) {
    it(`están en la respuesta de ${url}`, async () => {
      const r = await crear().app.inject({ method: 'GET', url });
      for (const cabecera of CABECERAS) expect(r.headers[cabecera]).toBeTruthy();
      expect(r.headers['content-security-policy']).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
      expect(r.headers['x-content-type-options']).toBe('nosniff');
    });
  }

  it('están también en la respuesta 503', async () => {
    const r = await crear(() => Promise.reject(new Error('x'))).app.inject({
      method: 'GET',
      url: '/salud',
    });
    for (const cabecera of CABECERAS) expect(r.headers[cabecera]).toBeTruthy();
  });
});

describe('cierre ordenado', () => {
  it('cerrar la aplicación cierra el pool de la base', async () => {
    const { app: a, baseDatos } = crear();
    await a.close();
    expect(baseDatos.cerrada).toBe(true);
  });
});
