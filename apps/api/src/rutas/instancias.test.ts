import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { construirApp } from '../app.js';
import type { BaseDatos, Transaccion } from '../base-datos.js';
import { cargarConfiguracion } from '../config.js';
import { crearVerificador } from '../identidad.js';
import { PROYECTO_PRUEBA, crearEmisorPrueba } from '../prueba/ayuda-identidad.js';

// Rutas de instancias con una base simulada: el segundo factor, la validación en el borde y el 404
// de una instancia que no existe. El comportamiento contra la base real, con el motor y el registro,
// está en instancias.integracion.test.ts.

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
const INSTANCIA = '44444444-4444-4444-4444-444444444444';
const emisor = await crearEmisorPrueba();
const verificador = crearVerificador({ proyecto: PROYECTO_PRUEBA, jwks: emisor.jwks });

async function cabeceras(segundoFactor?: string, authTime?: number) {
  const firebase = {
    identities: {},
    sign_in_provider: 'password',
    ...(segundoFactor === undefined ? {} : { sign_in_second_factor: segundoFactor }),
  };
  return {
    authorization: `Bearer ${await emisor.firmar({ firebase, ...(authTime === undefined ? {} : { authTime }) })}`,
    'x-empresa-id': EMPRESA,
  };
}

function crear(consultas: string[]): FastifyInstance {
  const cliente = {
    query: (sql: string) => {
      consultas.push(sql);
      return Promise.resolve({ rows: [], rowCount: 0 });
    },
  } as unknown as Transaccion;
  const baseDatos: BaseDatos = {
    sonda: () => Promise.resolve(),
    enTransaccion: () => Promise.reject(new Error('no se usa')),
    enTransaccionDeEmpresa: (_e, _u, fn) => fn(cliente),
    usuarioPorSub: () => Promise.resolve(USUARIO),
    consumirCupos: () => Promise.resolve(0),
    cerrar: () => Promise.resolve(),
  };
  return construirApp({ config, baseDatos, verificador, nivelRegistro: 'silent' });
}

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

const decision = { aprobar: true, fundamento: 'Aprobada tras revisar el expediente.' };

describe('instancias (base simulada)', () => {
  it('decidir sin segundo factor responde 403 sin tocar la base', async () => {
    const consultas: string[] = [];
    app = crear(consultas);
    const r = await app.inject({
      method: 'POST',
      url: `/v1/instancias/${INSTANCIA}/decisiones`,
      headers: await cabeceras(),
      payload: decision,
    });
    expect(r.statusCode).toBe(403);
    expect(r.headers['content-type']).toContain('application/problem+json');
    expect(r.json<{ detail: string }>().detail).toBe('Se requiere verificación en dos pasos');
    expect(consultas).toHaveLength(0);
  });

  it('decidir con un segundo factor que no es TOTP responde 403', async () => {
    app = crear([]);
    const r = await app.inject({
      method: 'POST',
      url: `/v1/instancias/${INSTANCIA}/decisiones`,
      headers: await cabeceras('phone'),
      payload: decision,
    });
    expect(r.statusCode).toBe(403);
  });

  it('decidir con una sesión de más de 12 horas responde 403 «Vuelva a verificar»', async () => {
    const consultas: string[] = [];
    app = crear(consultas);
    const r = await app.inject({
      method: 'POST',
      url: `/v1/instancias/${INSTANCIA}/decisiones`,
      headers: await cabeceras('totp', -13 * 3600),
      payload: decision,
    });
    expect(r.statusCode).toBe(403);
    expect(r.json<{ detail: string }>().detail).toBe('Vuelva a verificar en dos pasos');
    expect(consultas).toHaveLength(0);
    // Con 11 horas todavía se acepta (llega a la base y la instancia no existe).
    const reciente = await app.inject({
      method: 'POST',
      url: `/v1/instancias/${INSTANCIA}/decisiones`,
      headers: await cabeceras('totp', -11 * 3600),
      payload: decision,
    });
    expect(reciente.statusCode).toBe(404);
  });

  it('una fecha de documento posterior a hoy responde 422', async () => {
    app = crear([]);
    const r = await app.inject({
      method: 'POST',
      url: '/v1/instancias',
      headers: await cabeceras(),
      payload: {
        flujoId: '55555555-5555-5555-5555-555555555555',
        descripcion: 'Compra',
        contraparte: 'Proveedor',
        importe: 100,
        fechaDocumento: '2999-01-01',
      },
    });
    expect(r.statusCode).toBe(422);
    expect(r.json<{ errores: string[] }>().errores[0]).toContain('fechaDocumento');
  });

  it('con TOTP, una instancia que no existe responde 404', async () => {
    app = crear([]);
    const r = await app.inject({
      method: 'POST',
      url: `/v1/instancias/${INSTANCIA}/decisiones`,
      headers: await cabeceras('totp'),
      payload: decision,
    });
    expect(r.statusCode).toBe(404);
  });

  it('un cuerpo inválido responde 422 con la lista de errores', async () => {
    app = crear([]);
    const r = await app.inject({
      method: 'POST',
      url: '/v1/instancias',
      headers: await cabeceras(),
      payload: { flujoId: 'no-es-uuid', descripcion: '', importe: -5 },
    });
    expect(r.statusCode).toBe(422);
    expect(r.json<{ errores: string[] }>().errores.length).toBeGreaterThanOrEqual(3);
  });

  it('una corrección que intenta cambiar el importe responde 422', async () => {
    app = crear([]);
    const encabezados = await cabeceras();
    for (const cambios of [{ importe: 1 }, { contraparte: 'Otra' }]) {
      const r = await app.inject({
        method: 'POST',
        url: `/v1/instancias/${INSTANCIA}/correcciones`,
        headers: encabezados,
        payload: { cambios, fundamento: 'Corrección de datos declarados.' },
      });
      expect(r.statusCode).toBe(422);
    }
  });

  it('un paso manual con una huella de evidencia mal formada responde 422', async () => {
    app = crear([]);
    const r = await app.inject({
      method: 'POST',
      url: `/v1/instancias/${INSTANCIA}/acciones`,
      headers: await cabeceras(),
      payload: { evidencias: [{ tipo: 'documento', nombre: 'x.pdf', sha256: 'abc' }] },
    });
    expect(r.statusCode).toBe(422);
  });

  it('un identificador que no es UUID responde 404', async () => {
    app = crear([]);
    const r = await app.inject({
      method: 'GET',
      url: '/v1/instancias/no-es-uuid',
      headers: await cabeceras(),
    });
    expect(r.statusCode).toBe(404);
  });
});
