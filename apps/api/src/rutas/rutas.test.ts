import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { construirApp } from '../app.js';
import type { BaseDatos, Transaccion } from '../base-datos.js';
import { cargarConfiguracion } from '../config.js';
import { crearVerificador } from '../identidad.js';
import { PROYECTO_PRUEBA, crearEmisorPrueba } from '../prueba/ayuda-identidad.js';

// Rutas de diseño y parámetros con una base simulada: autorización, validación en el borde y
// traducción de errores. El comportamiento contra la base real está en rutas.integracion.test.ts.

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
// Las escrituras de administración exigen un segundo factor TOTP reciente (D-e3).
const cabeceras = {
  authorization: `Bearer ${await emisor.firmar({
    firebase: { identities: {}, sign_in_provider: 'password', sign_in_second_factor: 'totp' },
  })}`,
  'x-empresa-id': EMPRESA,
};
const cabecerasSinTotp = {
  authorization: `Bearer ${await emisor.firmar()}`,
  'x-empresa-id': EMPRESA,
};

type Responder = (sql: string, valores: unknown[]) => unknown[] | Error;

function crear(responder: Responder): FastifyInstance {
  const cliente = {
    query: (sql: string, valores: unknown[] = []) => {
      const r = responder(sql, valores);
      if (r instanceof Error) return Promise.reject(r);
      return Promise.resolve({ rows: r, rowCount: r.length });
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

const ADMIN = [{ nombre: 'Administrador de la empresa' }];
const esRoles = (sql: string) => sql.includes('FROM usuario_rol');

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('rutas de diseño y parámetros (base simulada)', () => {
  it('sin X-Empresa-Id responde 400', async () => {
    app = crear(() => []);
    const r = await app.inject({
      method: 'GET',
      url: '/v1/flujos',
      headers: { authorization: cabeceras.authorization },
    });
    expect(r.statusCode).toBe(400);
  });

  it('toda escritura de administración sin segundo factor responde 403 sin tocar la base', async () => {
    app = crear(() => new Error('no debe consultarse la base'));
    const escrituras: [string, string, object][] = [
      ['POST', '/v1/flujos', { nombre: 'Compras', familia: 'costo', tratamientoFiscal: 'iva' }],
      ['POST', `/v1/flujos/${EMPRESA}/versiones`, { pasos: [] }],
      ['PUT', '/v1/parametros/umbral_bancarizacion', { valor: 1 }],
      ['DELETE', '/v1/parametros/umbral_bancarizacion', {}],
      ['POST', '/v1/roles', { nombre: 'Auditoría' }],
      ['POST', `/v1/personas/${USUARIO}/roles`, { rolId: EMPRESA }],
      ['DELETE', `/v1/personas/${USUARIO}/roles/${EMPRESA}`, {}],
      ['PATCH', `/v1/personas/${USUARIO}`, { activa: false }],
      ['PUT', '/v1/matriz/costo', { tramos: [] }],
    ];
    for (const [metodo, url, payload] of escrituras) {
      const r = await app.inject({
        method: metodo as 'POST',
        url,
        headers: cabecerasSinTotp,
        payload,
      });
      expect(r.statusCode, `${metodo} ${url}`).toBe(403);
      expect(r.json<{ detail: string }>().detail).toBe('Se requiere verificación en dos pasos');
    }
  });

  it('crear un flujo sin el rol de administrador responde 403 en problem+json', async () => {
    app = crear((sql) => (esRoles(sql) ? [{ nombre: 'Solicitante' }] : []));
    const r = await app.inject({
      method: 'POST',
      url: '/v1/flujos',
      headers: cabeceras,
      payload: { nombre: 'Compras', familia: 'costo', tratamientoFiscal: 'iva' },
    });
    expect(r.statusCode).toBe(403);
    expect(r.headers['content-type']).toContain('application/problem+json');
  });

  it('un cuerpo inválido responde 422 con la lista de errores', async () => {
    app = crear((sql) => (esRoles(sql) ? ADMIN : []));
    const r = await app.inject({
      method: 'POST',
      url: '/v1/flujos',
      headers: cabeceras,
      payload: { nombre: 'x', familia: 'otra', tratamientoFiscal: 'iva' },
    });
    expect(r.statusCode).toBe(422);
    expect(r.json().errores.length).toBeGreaterThan(0);
  });

  it('una clave de idempotencia mal formada responde 422', async () => {
    app = crear((sql) => (esRoles(sql) ? ADMIN : []));
    const r = await app.inject({
      method: 'POST',
      url: '/v1/flujos',
      headers: { ...cabeceras, 'idempotency-key': 'corta' },
      payload: { nombre: 'Compras', familia: 'costo', tratamientoFiscal: 'iva' },
    });
    expect(r.statusCode).toBe(422);
  });

  it('publicar con un rol inexistente responde 422 con el mensaje', async () => {
    app = crear((sql) => {
      if (esRoles(sql)) return ADMIN;
      if (sql.includes('FROM flujo WHERE id')) {
        return [{ nombre: 'Compras', familia: 'costo', tratamientoFiscal: 'iva' }];
      }
      return [];
    });
    const r = await app.inject({
      method: 'POST',
      url: `/v1/flujos/${EMPRESA}/versiones`,
      headers: cabeceras,
      payload: {
        pasos: [
          { nombre: 'Solicitar', tipo: 'manual', rol: 'Fantasma' },
          { nombre: 'Registrar', tipo: 'registro' },
        ],
      },
    });
    expect(r.statusCode).toBe(422);
    expect(r.json().detail).toBe('El rol «Fantasma» no existe en la empresa');
  });

  it('un flujo inexistente responde 404 y un id mal formado también', async () => {
    app = crear((sql) => (esRoles(sql) ? ADMIN : []));
    const cuerpo = {
      pasos: [
        { nombre: 'A', tipo: 'manual' },
        { nombre: 'B', tipo: 'registro' },
      ],
    };
    const inexistente = await app.inject({
      method: 'POST',
      url: `/v1/flujos/${EMPRESA}/versiones`,
      headers: cabeceras,
      payload: cuerpo,
    });
    const malo = await app.inject({
      method: 'POST',
      url: '/v1/flujos/no-es-uuid/versiones',
      headers: cabeceras,
      payload: cuerpo,
    });
    expect(inexistente.statusCode).toBe(404);
    expect(malo.statusCode).toBe(404);
  });

  it('el mensaje del disparador al fijar un parámetro sale como 422', async () => {
    app = crear((sql) => {
      if (esRoles(sql)) return ADMIN;
      if (sql.includes('FROM parametro_def WHERE clave')) return [{ '?column?': 1 }];
      if (sql.includes('INSERT INTO parametro_empresa')) {
        return Object.assign(new Error('x'), {
          code: 'P0001',
          message: 'El valor 80000 de umbral_bancarizacion es menos estricto que el global 50000',
        });
      }
      return [];
    });
    const r = await app.inject({
      method: 'PUT',
      url: '/v1/parametros/umbral_bancarizacion',
      headers: cabeceras,
      payload: { valor: 80000 },
    });
    expect(r.statusCode).toBe(422);
    expect(r.json().detail).toContain('menos estricto');
  });

  it('un valor negativo o no numérico al fijar un parámetro responde 422', async () => {
    app = crear((sql) => (esRoles(sql) ? ADMIN : []));
    for (const valor of [-1, 'mucho']) {
      const r = await app.inject({
        method: 'PUT',
        url: '/v1/parametros/umbral_bancarizacion',
        headers: cabeceras,
        payload: { valor },
      });
      expect(r.statusCode).toBe(422);
    }
  });

  it('una vigencia pasada o con año menor a 1900 al fijar un parámetro responde 422', async () => {
    app = crear((sql) => (esRoles(sql) ? ADMIN : [{ '?column?': 1 }]));
    for (const vigenteDesde of ['2020-01-01', '0000-01-01']) {
      const r = await app.inject({
        method: 'PUT',
        url: '/v1/parametros/umbral_bancarizacion',
        headers: cabeceras,
        payload: { valor: 1000, vigenteDesde },
      });
      expect(r.statusCode, vigenteDesde).toBe(422);
    }
  });

  it('un parámetro desconocido responde 404', async () => {
    app = crear((sql) => (esRoles(sql) ? ADMIN : []));
    const r = await app.inject({
      method: 'PUT',
      url: '/v1/parametros/no_existe',
      headers: cabeceras,
      payload: { valor: 1 },
    });
    expect(r.statusCode).toBe(404);
  });

  it('quitar un parámetro responde 204 al administrador y 403 a quien no lo es', async () => {
    app = crear((sql) => (esRoles(sql) ? ADMIN : []));
    const ok = await app.inject({
      method: 'DELETE',
      url: '/v1/parametros/umbral_bancarizacion',
      headers: cabeceras,
    });
    expect(ok.statusCode).toBe(204);
    await app.close();
    app = crear(() => []);
    const no = await app.inject({
      method: 'DELETE',
      url: '/v1/parametros/umbral_bancarizacion',
      headers: cabeceras,
    });
    expect(no.statusCode).toBe(403);
  });

  it('una fecha inválida al listar parámetros responde 422', async () => {
    app = crear(() => []);
    const r = await app.inject({
      method: 'GET',
      url: '/v1/parametros?fecha=2026-13-45',
      headers: cabeceras,
    });
    expect(r.statusCode).toBe(422);
  });
});
