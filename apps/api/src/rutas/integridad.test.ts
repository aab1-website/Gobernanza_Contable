import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { construirApp } from '../app.js';
import { SinAccesoEmpresa, type BaseDatos, type Transaccion } from '../base-datos.js';
import { cargarConfiguracion } from '../config.js';
import { crearVerificador } from '../identidad.js';
import { PROYECTO_PRUEBA, crearEmisorPrueba } from '../prueba/ayuda-identidad.js';

// Verificación de la cadena con una base simulada: la forma de la respuesta, la conversión de los
// bigint y el acceso. El recorrido real de la cadena está en flujos.integracion.test.ts.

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
const emisor = await crearEmisorPrueba();
const verificador = crearVerificador({ proyecto: PROYECTO_PRUEBA, jwks: emisor.jwks });

function crear(
  filas: unknown[],
  acceso = true,
  sqls: string[] = [],
  hoy?: () => string,
): FastifyInstance {
  const cliente = {
    query: (sql: string) => {
      sqls.push(sql);
      return Promise.resolve({ rows: filas, rowCount: filas.length });
    },
  } as unknown as Transaccion;
  const baseDatos: BaseDatos = {
    sonda: () => Promise.resolve(),
    enTransaccion: () => Promise.reject(new Error('no se usa')),
    enTransaccionDeEmpresa: (_e, _u, fn) =>
      acceso ? fn(cliente) : Promise.reject(new SinAccesoEmpresa()),
    usuarioPorSub: () => Promise.resolve(USUARIO),
    consumirCupos: () => Promise.resolve(0),
    cerrar: () => Promise.resolve(),
  };
  return construirApp({
    config,
    baseDatos,
    verificador,
    nivelRegistro: 'silent',
    ...(hoy === undefined ? {} : { hoy }),
  });
}

async function pedir(app: FastifyInstance, conToken = true) {
  return app.inject({
    method: 'POST',
    url: '/v1/integridad/verificaciones',
    headers: {
      ...(conToken ? { authorization: `Bearer ${await emisor.firmar()}` } : {}),
      'x-empresa-id': EMPRESA,
    },
  });
}

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('POST /v1/integridad/verificaciones (base simulada)', () => {
  it('cadena íntegra: integra true, el conteo como entero y primeraAlterada nula', async () => {
    const sqls: string[] = [];
    app = crear([{ integra: true, acciones: '41', primeraAlterada: null }], true, sqls);
    const r = await pedir(app);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ integra: true, acciones: 41, primeraAlterada: null });
    expect(sqls).toHaveLength(1);
    expect(sqls[0]).toContain('verificar_cadena()');
  });

  it('cadena alterada: informa la primera secuencia alterada como entero', async () => {
    app = crear([{ integra: false, acciones: '10', primeraAlterada: '7' }]);
    const r = await pedir(app);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ integra: false, acciones: 10, primeraAlterada: 7 });
  });

  it('sin cuerpo y con Content-Type application/json responde 200, no 400', async () => {
    app = crear([{ integra: true, acciones: '3', primeraAlterada: null }]);
    const r = await app.inject({
      method: 'POST',
      url: '/v1/integridad/verificaciones',
      headers: {
        authorization: `Bearer ${await emisor.firmar()}`,
        'x-empresa-id': EMPRESA,
        'content-type': 'application/json',
      },
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toEqual({ integra: true, acciones: 3, primeraAlterada: null });
  });

  it('sin token: 401; sin membresía en la empresa: 403', async () => {
    app = crear([]);
    expect((await pedir(app, false)).statusCode).toBe(401);
    await app.close();
    app = crear([], false);
    expect((await pedir(app)).statusCode).toBe(403);
  });
});

describe('reloj inyectable de la API', () => {
  it('la fecha de hoy inyectada rige la validación de fechaDocumento', async () => {
    app = crear([], true, [], () => '2099-02-01');
    const r = await app.inject({
      method: 'POST',
      url: '/v1/instancias',
      headers: { authorization: `Bearer ${await emisor.firmar()}`, 'x-empresa-id': EMPRESA },
      payload: {
        flujoId: '55555555-5555-5555-5555-555555555555',
        descripcion: 'Compra',
        contraparte: 'Proveedor',
        importe: 100,
        fechaDocumento: '2099-02-02',
      },
    });
    expect(r.statusCode).toBe(422);
    expect(r.json<{ errores: string[] }>().errores[0]).toContain('fechaDocumento');
  });
});
