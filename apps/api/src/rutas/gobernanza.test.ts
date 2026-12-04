import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { construirApp } from '../app.js';
import type { BaseDatos, Transaccion } from '../base-datos.js';
import { cargarConfiguracion } from '../config.js';
import { crearVerificador } from '../identidad.js';
import { PROYECTO_PRUEBA, crearEmisorPrueba } from '../prueba/ayuda-identidad.js';

// Rutas de gobernanza con una base simulada: casos que la base real no permite provocar sin una
// carrera (el último administrador) y la validación en el borde. El resto está en
// gobernanza.integracion.test.ts.

const config = cargarConfiguracion({
  APP_ENV: 'test',
  IDP_PROYECTO: PROYECTO_PRUEBA,
  PGHOST: 'localhost',
  PGDATABASE: 'x',
  PGUSER: 'x',
  PGPASSWORD: 'no-es-un-secreto-real',
});
const USUARIO = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const OTRO = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const ROL = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const EMPRESA = '11111111-1111-1111-1111-111111111111';
const emisor = await crearEmisorPrueba();
const verificador = crearVerificador({ proyecto: PROYECTO_PRUEBA, jwks: emisor.jwks });
const cabeceras = {
  authorization: `Bearer ${await emisor.firmar({
    firebase: { identities: {}, sign_in_provider: 'password', sign_in_second_factor: 'totp' },
  })}`,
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

const esRoles = (sql: string) => sql.includes('SELECT DISTINCT r.nombre');
const ADMIN = [{ nombre: 'Administrador de la empresa' }];

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('gobernanza (base simulada)', () => {
  it('retirar el rol al último administrador responde 422 y no registra el cambio', async () => {
    const insertos: string[] = [];
    app = crear((sql) => {
      if (esRoles(sql)) return ADMIN;
      if (sql.includes('UPDATE usuario_rol')) return [{ rol: 'Administrador de la empresa' }];
      if (sql.includes('count(DISTINCT ur.usuario_id)')) return [{ n: '0' }];
      if (sql.includes('INSERT INTO accion')) insertos.push(sql);
      return [];
    });
    const r = await app.inject({
      method: 'DELETE',
      url: `/v1/personas/${OTRO}/roles/${ROL}`,
      headers: cabeceras,
    });
    expect(r.statusCode).toBe(422);
    expect(r.json<{ detail: string }>().detail).toBe(
      'La empresa debe conservar al menos una persona con el rol «Administrador de la empresa».',
    );
    expect(insertos).toEqual([]);
  });

  it('desactivar al último administrador responde 422', async () => {
    app = crear((sql) => {
      if (esRoles(sql)) return ADMIN;
      if (sql.startsWith('SELECT activa FROM membresia')) return [{ activa: true }];
      if (sql.includes('count(DISTINCT ur.usuario_id)')) return [{ n: '0' }];
      return [];
    });
    const r = await app.inject({
      method: 'PATCH',
      url: `/v1/personas/${OTRO}`,
      headers: cabeceras,
      payload: { activa: false },
    });
    expect(r.statusCode).toBe(422);
  });

  it('un id de persona o de rol mal formado responde 404; un cuerpo con campos de más, 422', async () => {
    app = crear((sql) => (esRoles(sql) ? ADMIN : []));
    const a = await app.inject({
      method: 'DELETE',
      url: `/v1/personas/no-es-uuid/roles/${ROL}`,
      headers: cabeceras,
    });
    expect(a.statusCode).toBe(404);
    const b = await app.inject({
      method: 'DELETE',
      url: `/v1/personas/${OTRO}/roles/no-es-uuid`,
      headers: cabeceras,
    });
    expect(b.statusCode).toBe(404);
    const c = await app.inject({
      method: 'PATCH',
      url: `/v1/personas/${OTRO}`,
      headers: cabeceras,
      payload: { activa: true, rol: 'x' },
    });
    expect(c.statusCode).toBe(422);
  });

  it('los vacíos de la matriz se avisan, incluida la cola sin límite, y los solapes se rechazan por par', async () => {
    app = crear((sql) => {
      if (esRoles(sql)) return ADMIN;
      if (sql.includes('FROM rol WHERE')) return [{ id: ROL, nombre: 'Jefe de área' }];
      return [];
    });
    const ok = await app.inject({
      method: 'PUT',
      url: '/v1/matriz/costo',
      headers: cabeceras,
      payload: {
        tramos: [
          { desde: 100, hasta: 200, rol: 'Jefe de área' },
          { desde: 0, hasta: 50, rol: 'Jefe de área' },
        ],
      },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json<{ avisos: string[] }>().avisos).toEqual([
      'Entre Bs 50.00 y Bs 100.00 no hay regla: las instancias de ese importe se bloquearán hasta que exista (decisión 8).',
      'Desde Bs 200.00 en adelante no hay regla: las instancias de ese importe se bloquearán hasta que exista (decisión 8).',
    ]);
    const mal = await app.inject({
      method: 'PUT',
      url: '/v1/matriz/costo',
      headers: cabeceras,
      payload: {
        tramos: [
          { desde: 0, hasta: null, rol: 'Jefe de área' },
          { desde: 10, hasta: 20, rol: 'Jefe de área' },
          { desde: 15, hasta: null, rol: 'Jefe de área' },
        ],
      },
    });
    expect(mal.statusCode).toBe(422);
    expect(mal.json<{ errores: string[] }>().errores).toHaveLength(3);
  });
});
