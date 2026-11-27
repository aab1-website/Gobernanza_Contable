import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { construirApp } from './app.js';
import type { BaseDatos } from './base-datos.js';
import { cargarConfiguracion } from './config.js';

const config = cargarConfiguracion({
  APP_ENV: 'staging',
  APP_VERSION: '1.2.3',
  COMMIT_SHA: 'abc1234',
  PGHOST: '10.10.0.2',
  PGDATABASE: 'gobernanza',
  PGUSER: 'api',
  PGPASSWORD: 'no-es-un-secreto-real',
});

function baseSimulada(sonda: () => Promise<void>): BaseDatos & { cerrada: boolean } {
  const base = {
    cerrada: false,
    sonda,
    enTransaccion: () => Promise.reject(new Error('no se usa')),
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

function crear(sonda: () => Promise<void> = () => Promise.resolve()) {
  const baseDatos = baseSimulada(sonda);
  app = construirApp({ config, baseDatos, nivelRegistro: 'silent' });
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
    const r = await crear().app.inject({ method: 'GET', url: '/healthz' });
    expect(r.statusCode).toBe(404);
  });
});

describe('errores', () => {
  it('una ruta inexistente da 404 en problem+json', async () => {
    const r = await crear().app.inject({ method: 'GET', url: '/no-existe' });
    expect(r.statusCode).toBe(404);
    expect(r.headers['content-type']).toContain('application/problem+json');
    expect(r.json()).toEqual({ type: 'about:blank', title: 'No encontrado', status: 404 });
  });

  it('un método no permitido no filtra detalles', async () => {
    const r = await crear().app.inject({ method: 'DELETE', url: '/' });
    expect(r.statusCode).toBe(404);
    expect(r.headers['content-type']).toContain('application/problem+json');
  });

  it('un error interno da 500 genérico en problem+json', async () => {
    const { app: a } = crear();
    a.get('/falla', () => {
      throw new Error('detalle interno: conexión a 10.10.0.2');
    });
    const r = await a.inject({ method: 'GET', url: '/falla' });
    expect(r.statusCode).toBe(500);
    expect(r.headers['content-type']).toContain('application/problem+json');
    expect(r.json()).toEqual({ type: 'about:blank', title: 'Error interno', status: 500 });
    expect(r.body).not.toContain('10.10.0.2');
  });
});

describe('cabeceras de seguridad', () => {
  for (const url of ['/', '/salud', '/version', '/no-existe']) {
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
