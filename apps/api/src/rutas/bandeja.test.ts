import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { construirApp } from '../app.js';
import type { BaseDatos } from '../base-datos.js';
import { cargarConfiguracion } from '../config.js';
import { crearVerificador } from '../identidad.js';
import { PROYECTO_PRUEBA, crearEmisorPrueba } from '../prueba/ayuda-identidad.js';

// Validación en el borde de GET /v1/instancias (bloque 20), sin base real: todo lo inválido se
// rechaza con 422 antes de abrir la transacción. La bandeja contra PostgreSQL está en
// bandeja.integracion.test.ts.

const config = cargarConfiguracion({
  APP_ENV: 'test',
  IDP_PROYECTO: PROYECTO_PRUEBA,
  PGHOST: 'localhost',
  PGDATABASE: 'x',
  PGUSER: 'x',
  PGPASSWORD: 'no-es-un-secreto-real',
});
const USUARIO = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const EMPRESA = '11111111-1111-1111-1111-111111111111';
const INSTANCIA = '33333333-3333-3333-3333-333333333333';
const emisor = await crearEmisorPrueba();
const verificador = crearVerificador({ proyecto: PROYECTO_PRUEBA, jwks: emisor.jwks });

let app: FastifyInstance | undefined;
let transacciones = 0;
afterEach(async () => {
  await app?.close();
  app = undefined;
  transacciones = 0;
});

function crear(): FastifyInstance {
  const baseDatos: BaseDatos = {
    sonda: () => Promise.resolve(),
    enTransaccion: () => Promise.reject(new Error('no se usa')),
    enTransaccionDeEmpresa: () => {
      transacciones += 1;
      return Promise.reject(new Error('no debía abrirse'));
    },
    usuarioPorSub: () => Promise.resolve(USUARIO),
    consumirCupos: () => Promise.resolve(0),
    cerrar: () => Promise.resolve(),
  };
  app = construirApp({ config, baseDatos, verificador, nivelRegistro: 'silent' });
  return app;
}

async function pedir(consulta: string) {
  return crear().inject({
    method: 'GET',
    url: `/v1/instancias${consulta}`,
    headers: { authorization: `Bearer ${await emisor.firmar()}`, 'x-empresa-id': EMPRESA },
  });
}

const cursor = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const FECHA = '2026-12-01T10:00:00.123456Z';

describe('GET /v1/instancias: validación', () => {
  it.each([
    ['limite=0'],
    ['limite=51'],
    ['limite=abc'],
    ['vista=otra'],
    ['estado=en_curso'], // solo con vista=todas
    ['vista=pendientes&estado=completada'],
    ['vista=todas&estado=desconocido'],
    ['cursor=%25%25%25'],
    ['cursor=no-es-un-cursor'],
    [`cursor=${cursor({ c: 'ayer', i: INSTANCIA })}`],
    [`cursor=${cursor({ c: FECHA, i: 'no-uuid' })}`],
    [`cursor=${cursor({ c: '2026-12-01T10:00:00Z', i: INSTANCIA })}`],
    [`cursor=${cursor({ c: FECHA, i: INSTANCIA, x: 1 })}`],
  ])('%s responde 422 sin abrir la transacción', async (consulta) => {
    const r = await pedir(`?${consulta}`);
    expect(r.statusCode).toBe(422);
    expect(transacciones).toBe(0);
  });

  it('un cursor y un límite válidos pasan la validación (llegan a la transacción)', async () => {
    await pedir(
      `?vista=todas&estado=completada&limite=50&cursor=${cursor({ c: FECHA, i: INSTANCIA })}`,
    );
    expect(transacciones).toBe(1);
  });

  it('exige X-Empresa-Id y la identidad como el resto de las rutas de negocio', async () => {
    const a = await crear().inject({ method: 'GET', url: '/v1/instancias' });
    expect(a.statusCode).toBe(401);
    await app?.close();
    const b = await crear().inject({
      method: 'GET',
      url: '/v1/instancias',
      headers: { authorization: `Bearer ${await emisor.firmar()}` },
    });
    expect(b.statusCode).toBe(400);
    expect(transacciones).toBe(0);
  });
});
