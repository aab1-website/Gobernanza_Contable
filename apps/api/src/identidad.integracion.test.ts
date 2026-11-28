// Identidad de punta a punta contra el PostgreSQL real con el esquema aplicado: token firmado con
// una clave de prueba, `usuario_por_sub` (migración 0002), GET /empresas y X-Empresa-Id. La prepara
// db/pruebas/probar_api_transaccion.sh (personas y empresas sembradas); se corre con
// `pnpm pruebas:integracion`.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { construirApp } from './app.js';
import { crearBaseDatos } from './base-datos.js';
import { cargarConfiguracion } from './config.js';
import { validarEmpresaActiva } from './empresa-activa.js';
import { crearVerificador } from './identidad.js';
import { PROYECTO_PRUEBA, crearEmisorPrueba } from './prueba/ayuda-identidad.js';

const EMPRESA_1 = '11111111-1111-1111-1111-111111111111';
const EMPRESA_2 = '22222222-2222-2222-2222-222222222222';
const ANA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const BETO = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const DANI = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
const EVA = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';

const config = cargarConfiguracion({
  ...process.env,
  IDP_PROYECTO: PROYECTO_PRUEBA,
  APP_ENV: 'test',
  PGSSLMODE: 'disable',
});
const base = crearBaseDatos(config);
const emisor = await crearEmisorPrueba();
let app: FastifyInstance;

beforeAll(() => {
  app = construirApp({
    config,
    baseDatos: base,
    verificador: crearVerificador({ proyecto: PROYECTO_PRUEBA, jwks: emisor.jwks }),
    nivelRegistro: 'silent',
  });
});
afterAll(() => app.close());

async function empresasDe(sub: string) {
  const token = await emisor.firmar({ sub });
  return app.inject({
    method: 'GET',
    url: '/v1/empresas',
    headers: { authorization: `Bearer ${token}` },
  });
}

describe('usuario_por_sub con el rol de la API', () => {
  it('resuelve un sub activo y no resuelve inactivo ni inexistente', async () => {
    expect(await base.usuarioPorSub('sub-a')).toBe(ANA);
    expect(await base.usuarioPorSub('sub-c')).toBeNull();
    expect(await base.usuarioPorSub('sub-nadie')).toBeNull();
  });

  it('el rol de la API sigue sin ver filas de usuario sin contexto', async () => {
    const n = await base.enTransaccion(null, EVA, async (c) => {
      const r = await c.query('SELECT count(*)::int AS n FROM usuario');
      return r.rows[0].n as number;
    });
    // Solo ve a la propia Eva: ni Ana, ni Beto, ni Carla.
    expect(n).toBe(1);
  });
});

describe('GET /empresas', () => {
  it('una persona activa con dos empresas ve las dos', async () => {
    const r = await empresasDe('sub-a');
    expect(r.statusCode).toBe(200);
    // Orden por razón social: «Empresa Dos» antes que «Empresa Uno».
    expect(r.json()).toEqual([
      expect.objectContaining({ id: EMPRESA_2, razonSocial: 'Empresa Dos', nit: '2', pais: 'BO' }),
      expect.objectContaining({ id: EMPRESA_1, razonSocial: 'Empresa Uno', nit: '1', pais: 'BO' }),
    ]);
  });

  it('una persona con una sola empresa ve solo esa', async () => {
    const r = await empresasDe('sub-b');
    expect(r.json()).toEqual([expect.objectContaining({ id: EMPRESA_2 })]);
  });

  it('una persona sin membresías ve una lista vacía, y una con la membresía desactivada también', async () => {
    expect((await empresasDe('sub-e')).json()).toEqual([]);
    expect((await empresasDe('sub-d')).json()).toEqual([]);
  });

  it('una persona inactiva recibe 401 aunque su token sea válido', async () => {
    const r = await empresasDe('sub-c');
    expect(r.statusCode).toBe(401);
    expect(r.json()).toEqual({ type: 'about:blank', title: 'No autorizado', status: 401 });
  });

  it('un sub desconocido recibe 401', async () => {
    expect((await empresasDe('sub-nadie')).statusCode).toBe(401);
  });
});

describe('X-Empresa-Id contra la membresía real', () => {
  it('acepta una empresa propia', async () => {
    expect(await validarEmpresaActiva(base, ANA, EMPRESA_1)).toEqual({
      ok: true,
      empresaId: EMPRESA_1,
    });
    expect(await validarEmpresaActiva(base, ANA, EMPRESA_2)).toEqual({
      ok: true,
      empresaId: EMPRESA_2,
    });
  });

  it('rechaza con 403 una empresa ajena', async () => {
    expect(await validarEmpresaActiva(base, BETO, EMPRESA_1)).toEqual({ ok: false, estado: 403 });
  });

  it('rechaza con 403 una empresa donde la membresía está desactivada', async () => {
    expect(await validarEmpresaActiva(base, DANI, EMPRESA_1)).toEqual({ ok: false, estado: 403 });
  });

  it('rechaza con 403 una empresa que no existe', async () => {
    const inexistente = '99999999-9999-9999-9999-999999999999';
    expect(await validarEmpresaActiva(base, ANA, inexistente)).toEqual({ ok: false, estado: 403 });
  });
});
