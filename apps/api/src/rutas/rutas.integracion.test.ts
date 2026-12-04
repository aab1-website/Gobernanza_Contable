// Rutas de diseño y parámetros de punta a punta contra el PostgreSQL real con el esquema, las
// semillas de Bolivia y la «Empresa Tres» (db/pruebas/probar_api_transaccion.sh): autorización por
// el rol «Administrador de la empresa» con vigencia, publicación de versiones, idempotencia y
// parámetros más estrictos. Se corre con `pnpm pruebas:integracion`.
import { PLANTILLAS_BO, pasoAContrato } from '@gobernanza/paquete-bo';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { construirApp } from '../app.js';
import { crearBaseDatos } from '../base-datos.js';
import { cargarConfiguracion } from '../config.js';
import { fechaHoyLaPaz } from '../fecha.js';
import { buscarClave, guardarClave, type Idempotencia } from '../idempotencia.js';
import { crearVerificador } from '../identidad.js';
import { PROYECTO_PRUEBA, crearEmisorPrueba } from '../prueba/ayuda-identidad.js';

const EMPRESA_1 = '11111111-1111-1111-1111-111111111111';
const EMPRESA_2 = '22222222-2222-2222-2222-222222222222';
const EMPRESA_3 = '33333333-3333-3333-3333-333333333333';

const config = cargarConfiguracion({
  ...process.env,
  IDP_PROYECTO: PROYECTO_PRUEBA,
  APP_ENV: 'test',
  // Los cupos de la base se prueban en bandeja.integracion.test.ts; aquí no se comparten.
  LIMITES_TASA: 'apagado',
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

async function llamar(
  sub: string,
  empresa: string,
  metodo: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  opciones: { cuerpo?: unknown; clave?: string; token?: string } = {},
) {
  // Toda escritura de administración exige un segundo factor reciente (D-e3): las pruebas lo envían siempre.
  const token =
    opciones.token ??
    (await emisor.firmar({
      sub,
      firebase: { identities: {}, sign_in_provider: 'password', sign_in_second_factor: 'totp' },
    }));
  return app.inject({
    method: metodo,
    url,
    headers: {
      authorization: `Bearer ${token}`,
      'x-empresa-id': empresa,
      ...(opciones.clave === undefined ? {} : { 'idempotency-key': opciones.clave }),
    },
    ...(opciones.cuerpo === undefined ? {} : { payload: opciones.cuerpo as object }),
  });
}

const FRAN = 'sub-f'; // administradora vigente de la Empresa Tres
const GUS = 'sub-g'; // miembro sin el rol
const HUGO = 'sub-h'; // administrador vencido
const IVO = 'sub-i'; // administrador que empieza en 2099
const ANA = 'sub-a'; // miembro de las empresas 1 y 2, sin el rol

const COMPRAS = PLANTILLAS_BO.find((p) => p.nombre === 'Compras a pago');
if (COMPRAS === undefined) throw new Error('falta la plantilla Compras a pago');
const PASOS_COMPRAS = COMPRAS.pasos.map(pasoAContrato);

async function idDeFlujo(nombre: string): Promise<string> {
  const r = await llamar(FRAN, EMPRESA_3, 'GET', '/v1/flujos');
  const f = (r.json() as { id: string; nombre: string }[]).find((x) => x.nombre === nombre);
  if (f === undefined) throw new Error(`no existe el flujo ${nombre}`);
  return f.id;
}

describe('GET /v1/flujos', () => {
  it('lista las plantillas copiadas con su versión vigente, y solo las de la empresa activa', async () => {
    const r = await llamar(GUS, EMPRESA_3, 'GET', '/v1/flujos');
    expect(r.statusCode).toBe(200);
    const flujos = r.json() as { nombre: string; versionVigente: number | null }[];
    expect(flujos).toHaveLength(PLANTILLAS_BO.length);
    expect(flujos.find((f) => f.nombre === 'Compras a pago')?.versionVigente).toBe(1);

    const e2 = await llamar(ANA, EMPRESA_2, 'GET', '/v1/flujos');
    expect((e2.json() as { nombre: string }[]).map((f) => f.nombre)).toEqual(['Compras E2']);
  });
});

describe('autorización: rol «Administrador de la empresa» con vigencia', () => {
  const cuerpo = { nombre: 'Flujo nuevo', familia: 'costo', tratamientoFiscal: 'iva' };

  it('quien no es administrador, el vencido y el futuro reciben 403; la administradora, 201', async () => {
    for (const sub of [GUS, HUGO, IVO]) {
      const r = await llamar(sub, EMPRESA_3, 'POST', '/v1/flujos', { cuerpo });
      expect(r.statusCode, sub).toBe(403);
      expect(r.headers['content-type']).toContain('application/problem+json');
    }
    const ok = await llamar(FRAN, EMPRESA_3, 'POST', '/v1/flujos', { cuerpo });
    expect(ok.statusCode).toBe(201);
    expect(ok.json()).toMatchObject({ nombre: 'Flujo nuevo', versionVigente: null });
  });

  it('un nombre repetido da 422 (restricción de la base)', async () => {
    const r = await llamar(FRAN, EMPRESA_3, 'POST', '/v1/flujos', { cuerpo });
    expect(r.statusCode).toBe(422);
  });

  it('una empresa ajena da 403 aunque la persona sea administradora en otra', async () => {
    const r = await llamar(FRAN, EMPRESA_1, 'POST', '/v1/flujos', { cuerpo });
    expect(r.statusCode).toBe(403);
    const lectura = await llamar(FRAN, EMPRESA_1, 'GET', '/v1/flujos');
    expect(lectura.statusCode).toBe(403);
  });

  it('un miembro sin el rol no puede fijar ni quitar parámetros', async () => {
    const put = await llamar(ANA, EMPRESA_1, 'PUT', '/v1/parametros/umbral_bancarizacion', {
      cuerpo: { valor: 20000 },
    });
    const del = await llamar(ANA, EMPRESA_1, 'DELETE', '/v1/parametros/umbral_bancarizacion');
    expect(put.statusCode).toBe(403);
    expect(del.statusCode).toBe(403);
  });
});

describe('POST /v1/flujos/{flujoId}/versiones', () => {
  it('publica Compras a pago como la versión 2, con la lista de avisos', async () => {
    const id = await idDeFlujo('Compras a pago');
    const r = await llamar(FRAN, EMPRESA_3, 'POST', `/v1/flujos/${id}/versiones`, {
      cuerpo: { pasos: PASOS_COMPRAS },
    });
    expect(r.statusCode).toBe(201);
    const cuerpo = r.json() as { version: number; avisos: string[] };
    expect(cuerpo.version).toBe(2);
    expect(Array.isArray(cuerpo.avisos)).toBe(true);
    const lista = await llamar(FRAN, EMPRESA_3, 'GET', '/v1/flujos');
    const compras = (lista.json() as { nombre: string; versionVigente: number }[]).find(
      (f) => f.nombre === 'Compras a pago',
    );
    expect(compras?.versionVigente).toBe(2);
  });

  it('un flujo sin paso de registro da 422 con la lista de errores', async () => {
    const id = await idDeFlujo('Flujo nuevo');
    const sinRegistro = PASOS_COMPRAS.filter((p) => p.tipo !== 'registro');
    const r = await llamar(FRAN, EMPRESA_3, 'POST', `/v1/flujos/${id}/versiones`, {
      cuerpo: { pasos: sinRegistro },
    });
    expect(r.statusCode).toBe(422);
    const problema = r.json() as { errores: string[] };
    expect(problema.errores.join(' ')).toContain('Registro');
  });

  it('un rol que no existe en la empresa da 422 con el mensaje', async () => {
    const id = await idDeFlujo('Flujo nuevo');
    const pasos = PASOS_COMPRAS.map((p, i) => (i === 0 ? { ...p, rol: 'Rol Inventado' } : p));
    const r = await llamar(FRAN, EMPRESA_3, 'POST', `/v1/flujos/${id}/versiones`, {
      cuerpo: { pasos },
    });
    expect(r.statusCode).toBe(422);
    expect(r.json().detail).toBe('El rol «Rol Inventado» no existe en la empresa');
  });

  it('un flujo de otra empresa da 404', async () => {
    const e2 = await llamar(ANA, EMPRESA_2, 'GET', '/v1/flujos');
    const idAjeno = (e2.json() as { id: string }[])[0]?.id;
    const r = await llamar(FRAN, EMPRESA_3, 'POST', `/v1/flujos/${idAjeno}/versiones`, {
      cuerpo: { pasos: PASOS_COMPRAS },
    });
    expect(r.statusCode).toBe(404);
  });

  it('un importe con más de 2 decimales en el límite del agente da 422', async () => {
    const id = await idDeFlujo('Compras a pago');
    const pasos = PASOS_COMPRAS.map((p) =>
      p.tipo === 'decision' ? { ...p, autonomiaLimite: 10.005 } : p,
    );
    const r = await llamar(FRAN, EMPRESA_3, 'POST', `/v1/flujos/${id}/versiones`, {
      cuerpo: { pasos },
    });
    expect(r.statusCode).toBe(422);
  });

  it('repetir con la misma clave no crea la versión siguiente; con otro cuerpo da 422', async () => {
    const id = await idDeFlujo('Compras a pago');
    const url = `/v1/flujos/${id}/versiones`;
    const clave = 'clave-publicar-compras-0001';
    const primera = await llamar(FRAN, EMPRESA_3, 'POST', url, {
      cuerpo: { pasos: PASOS_COMPRAS },
      clave,
    });
    expect(primera.statusCode).toBe(201);
    const version = (primera.json() as { version: number }).version;

    const repetida = await llamar(FRAN, EMPRESA_3, 'POST', url, {
      cuerpo: { pasos: PASOS_COMPRAS },
      clave,
    });
    expect(repetida.statusCode).toBe(201);
    expect(repetida.json()).toEqual(primera.json());

    const lista = await llamar(FRAN, EMPRESA_3, 'GET', '/v1/flujos');
    const compras = (lista.json() as { nombre: string; versionVigente: number }[]).find(
      (f) => f.nombre === 'Compras a pago',
    );
    expect(compras?.versionVigente).toBe(version);

    const otroCuerpo = await llamar(FRAN, EMPRESA_3, 'POST', url, {
      cuerpo: { pasos: PASOS_COMPRAS.slice(0, -1).concat(PASOS_COMPRAS.slice(-1)).reverse() },
      clave,
    });
    expect(otroCuerpo.statusCode).toBe(422);
    expect(otroCuerpo.json().detail).toContain('idempotencia');
  });
});

describe('parámetros', () => {
  const url = '/v1/parametros/umbral_bancarizacion';
  const umbral = async (sub: string, empresa: string, fecha?: string) => {
    const r = await llamar(
      sub,
      empresa,
      'GET',
      `/v1/parametros${fecha === undefined ? '' : `?fecha=${fecha}`}`,
    );
    expect(r.statusCode).toBe(200);
    return (r.json() as { clave: string }[]).find((p) => p.clave === 'umbral_bancarizacion');
  };

  it('lista los parámetros con el valor global y el vigente', async () => {
    expect(await umbral(GUS, EMPRESA_3)).toMatchObject({
      personalizable: true,
      sentido: 'menor_o_igual',
      valorGlobal: 50000,
      valorVigente: 50000,
    });
  });

  it('20000 da 200 y rige; 80000 da 422 con el mensaje de la base; DELETE restituye el global', async () => {
    const ok = await llamar(FRAN, EMPRESA_3, 'PUT', url, { cuerpo: { valor: 20000 } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({
      valorEmpresa: 20000,
      valorVigente: 20000,
      valorGlobal: 50000,
    });
    expect(await umbral(GUS, EMPRESA_3)).toMatchObject({ valorVigente: 20000 });
    // Otra empresa no ve el valor propio de esta.
    expect(await umbral(ANA, EMPRESA_1)).toMatchObject({ valorVigente: 50000 });

    const flojo = await llamar(FRAN, EMPRESA_3, 'PUT', url, { cuerpo: { valor: 80000 } });
    expect(flojo.statusCode).toBe(422);
    expect(flojo.json().detail).toContain('menos estricto');
    expect(await umbral(GUS, EMPRESA_3)).toMatchObject({ valorVigente: 20000 });

    const borrado = await llamar(FRAN, EMPRESA_3, 'DELETE', url);
    expect(borrado.statusCode).toBe(204);
    const despues = await umbral(GUS, EMPRESA_3);
    expect(despues).toMatchObject({ valorVigente: 50000 });
    expect(despues).not.toHaveProperty('valorEmpresa');
  });

  it('volver a fijar el mismo día reemplaza el valor', async () => {
    await llamar(FRAN, EMPRESA_3, 'PUT', url, { cuerpo: { valor: 30000 } });
    const r = await llamar(FRAN, EMPRESA_3, 'PUT', url, { cuerpo: { valor: 25000 } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ valorVigente: 25000 });
    await llamar(FRAN, EMPRESA_3, 'DELETE', url);
  });

  it('un parámetro solo global (iva_alicuota) da 422', async () => {
    const r = await llamar(FRAN, EMPRESA_3, 'PUT', '/v1/parametros/iva_alicuota', {
      cuerpo: { valor: 10 },
    });
    expect(r.statusCode).toBe(422);
    expect(r.json().detail).toContain('global');
  });

  it('un parámetro desconocido da 404', async () => {
    const r = await llamar(FRAN, EMPRESA_3, 'PUT', '/v1/parametros/no_existe', {
      cuerpo: { valor: 1 },
    });
    expect(r.statusCode).toBe(404);
  });

  it('una vigencia pasada da 422 sin cambiar nada; hoy y el futuro dan 200', async () => {
    const hoy = fechaHoyLaPaz();
    expect(
      (await llamar(FRAN, EMPRESA_3, 'PUT', url, { cuerpo: { valor: 30000 } })).statusCode,
    ).toBe(200);

    const pasada = await llamar(FRAN, EMPRESA_3, 'PUT', url, {
      cuerpo: { valor: 10000, vigenteDesde: '2025-01-01' },
    });
    expect(pasada.statusCode).toBe(422);
    expect(pasada.json().detail).toBe(
      'Un parámetro propio solo puede regir desde hoy; el pasado no se modifica.',
    );
    expect(await umbral(GUS, EMPRESA_3)).toMatchObject({ valorVigente: 30000 });
    expect(await umbral(GUS, EMPRESA_3, '2025-06-01')).toMatchObject({ valorVigente: 50000 });

    const hoyExplicito = await llamar(FRAN, EMPRESA_3, 'PUT', url, {
      cuerpo: { valor: 25000, vigenteDesde: hoy },
    });
    expect(hoyExplicito.statusCode).toBe(200);
    expect(hoyExplicito.json()).toMatchObject({ valorVigente: 25000 });

    const futuro = await llamar(FRAN, EMPRESA_3, 'PUT', url, {
      cuerpo: { valor: 20000, vigenteDesde: '2099-01-01' },
    });
    expect(futuro.statusCode).toBe(200);
    // Hoy sigue rigiendo el anterior, que se cerró donde empieza el nuevo: nunca dos vigentes.
    expect(futuro.json()).toMatchObject({ valorVigente: 25000 });
    expect(await umbral(GUS, EMPRESA_3, '2098-12-31')).toMatchObject({ valorVigente: 25000 });
    expect(await umbral(GUS, EMPRESA_3, '2099-06-01')).toMatchObject({ valorVigente: 20000 });
  });

  it('DELETE borra también los valores futuros y restituye por completo el global', async () => {
    expect((await llamar(FRAN, EMPRESA_3, 'DELETE', url)).statusCode).toBe(204);
    for (const fecha of [undefined, '2099-06-01']) {
      const p = await umbral(GUS, EMPRESA_3, fecha);
      expect(p, String(fecha)).toMatchObject({ valorVigente: 50000 });
      expect(p).not.toHaveProperty('valorEmpresa');
    }
  });

  it('una fecha con año menor a 1900 da 422 al consultar y al fijar', async () => {
    const consulta = await llamar(GUS, EMPRESA_3, 'GET', '/v1/parametros?fecha=0000-01-01');
    const fijar = await llamar(FRAN, EMPRESA_3, 'PUT', url, {
      cuerpo: { valor: 1000, vigenteDesde: '0000-01-01' },
    });
    expect(consulta.statusCode).toBe(422);
    expect(fijar.statusCode).toBe(422);
  });
});

describe('concurrencia', () => {
  it('varios POST /flujos con la misma clave en paralelo devuelven el mismo flujo', async () => {
    const cuerpo = { nombre: 'Flujo en carrera', familia: 'ingreso', tratamientoFiscal: 'sin_iva' };
    const clave = 'clave-carrera-flujos-0001';
    const respuestas = await Promise.all(
      Array.from({ length: 8 }, () =>
        llamar(FRAN, EMPRESA_3, 'POST', '/v1/flujos', { cuerpo, clave }),
      ),
    );
    expect(respuestas.map((r) => r.statusCode)).toEqual(Array(8).fill(201));
    expect(new Set(respuestas.map((r) => r.json().id)).size).toBe(1);
    const lista = await llamar(FRAN, EMPRESA_3, 'GET', '/v1/flujos');
    const iguales = (lista.json() as { nombre: string }[]).filter(
      (f) => f.nombre === 'Flujo en carrera',
    );
    expect(iguales).toHaveLength(1);
  });

  it('el candado de la clave hace que la segunda transacción vea lo que confirmó la primera', async () => {
    const FRAN_ID = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
    const idem: Idempotencia = {
      clave: 'clave-candado-directa-01',
      operacion: 'prueba',
      huella: 'a'.repeat(64),
    };
    let tieneCandado!: () => void;
    const aviso = new Promise<void>((resolver) => {
      tieneCandado = resolver;
    });
    const primera = base.enTransaccionDeEmpresa(EMPRESA_3, FRAN_ID, async (c) => {
      expect(await buscarClave(c, idem)).toBeNull();
      tieneCandado();
      // La segunda ya está esperando el candado cuando esta guarda y confirma.
      await new Promise((r) => setTimeout(r, 300));
      await guardarClave(c, EMPRESA_3, FRAN_ID, idem, 201, 'flujo', 'recurso-1');
    });
    const segunda = aviso.then(() =>
      base.enTransaccionDeEmpresa(EMPRESA_3, FRAN_ID, (c) => buscarClave(c, idem)),
    );
    const [, vista] = await Promise.all([primera, segunda]);
    expect(vista).toMatchObject({ estadoHttp: 201, recursoId: 'recurso-1' });
  });

  it('dos publicaciones simultáneas de versión dan versiones distintas, sin 500', async () => {
    const id = await idDeFlujo('Compras a pago');
    const url = `/v1/flujos/${id}/versiones`;
    const token = await emisor.firmar({
      sub: FRAN,
      firebase: { identities: {}, sign_in_provider: 'password', sign_in_second_factor: 'totp' },
    });
    const [a, b] = await Promise.all([
      llamar(FRAN, EMPRESA_3, 'POST', url, { cuerpo: { pasos: PASOS_COMPRAS }, token }),
      llamar(FRAN, EMPRESA_3, 'POST', url, { cuerpo: { pasos: PASOS_COMPRAS }, token }),
    ]);
    expect([a.statusCode, b.statusCode]).toEqual([201, 201]);
    const versiones = [a.json().version, b.json().version] as number[];
    expect(new Set(versiones).size).toBe(2);
    expect(Math.abs(Number(versiones[0]) - Number(versiones[1]))).toBe(1);
  });
});
