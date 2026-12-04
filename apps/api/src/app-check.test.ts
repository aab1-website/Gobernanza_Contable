import { Writable } from 'node:stream';
import Fastify, { type FastifyInstance } from 'fastify';
import { SignJWT, generateKeyPair, type JWTVerifyGetKey } from 'jose';
import { afterEach, describe, expect, it } from 'vitest';
import { crearVerificadorAppCheck, registrarAppCheck } from './app-check.js';
import { construirApp } from './app.js';
import type { BaseDatos } from './base-datos.js';
import { cargarConfiguracion } from './config.js';
import { crearVerificador } from './identidad.js';
import { PROYECTO_PRUEBA, crearEmisorPrueba } from './prueba/ayuda-identidad.js';

// App Check (bloque 20) con un JWKS local, sin red: el verificador, el gancho en cada modo y su orden
// frente a la identidad.

const NUMERO = '1062033118366';
const APP_ID = '1:1062033118366:web:abcdef0123456789';
const EMISOR = `https://firebaseappcheck.googleapis.com/${NUMERO}`;
const AUDIENCIA = [`projects/${NUMERO}`, 'projects/gobernanza-contable'];
const AHORA = new Date('2026-12-04T12:00:00Z');
const segundos = Math.floor(AHORA.getTime() / 1000);

const { publicKey, privateKey } = await generateKeyPair('RS256');
const ajena = (await generateKeyPair('RS256')).privateKey;
const jwks: JWTVerifyGetKey = async () => publicKey;

interface Opciones {
  iss?: string;
  aud?: string[];
  sub?: string;
  exp?: number;
  typ?: string;
  clave?: typeof privateKey;
}

async function firmar(o: Opciones = {}): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: 'RS256', kid: 'k1', typ: o.typ ?? 'JWT' })
    .setIssuer(o.iss ?? EMISOR)
    .setAudience(o.aud ?? AUDIENCIA)
    .setSubject(o.sub ?? APP_ID)
    .setIssuedAt(segundos - 10)
    .setExpirationTime(o.exp ?? segundos + 3600)
    .sign(o.clave ?? privateKey);
}

const verificador = crearVerificadorAppCheck({
  proyectoNumero: NUMERO,
  appIds: [APP_ID],
  jwks,
  ahora: () => AHORA,
});

describe('crearVerificadorAppCheck', () => {
  it('acepta un token del emisor, con la audiencia del proyecto y de una app admitida', async () => {
    expect(await verificador.verificar(await firmar())).toEqual({ ok: true, appId: APP_ID });
  });

  it('rechaza un emisor ajeno, un número de proyecto ajeno y una audiencia sin el proyecto', async () => {
    const a = await verificador.verificar(
      await firmar({ iss: 'https://firebaseappcheck.googleapis.com/999' }),
    );
    expect(a).toMatchObject({ ok: false, causa: 'ERR_JWT_CLAIM_VALIDATION_FAILED' });
    const b = await verificador.verificar(
      await firmar({ iss: 'https://securetoken.google.com/x' }),
    );
    expect(b.ok).toBe(false);
    const c = await verificador.verificar(await firmar({ aud: ['projects/999'] }));
    expect(c).toMatchObject({ ok: false, causa: 'ERR_JWT_CLAIM_VALIDATION_FAILED' });
  });

  it('rechaza un sub que no es una app admitida', async () => {
    expect(await verificador.verificar(await firmar({ sub: '1:1062033118366:web:otra' }))).toEqual({
      ok: false,
      causa: 'sub_ajeno',
    });
  });

  it('rechaza un token vencido (con la tolerancia de reloj de 5 s)', async () => {
    expect((await verificador.verificar(await firmar({ exp: segundos - 60 }))).ok).toBe(false);
    expect((await verificador.verificar(await firmar({ exp: segundos - 2 }))).ok).toBe(true);
  });

  it('rechaza una firma ajena, un tipo distinto de JWT y basura', async () => {
    expect((await verificador.verificar(await firmar({ clave: ajena }))).ok).toBe(false);
    expect((await verificador.verificar(await firmar({ typ: 'at+jwt' }))).ok).toBe(false);
    expect((await verificador.verificar('esto-no-es-un-token')).ok).toBe(false);
  });
});

describe('algoritmos y claves no admitidas', () => {
  const codificar = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const cuerpo = {
    iss: EMISOR,
    aud: AUDIENCIA,
    sub: APP_ID,
    iat: segundos - 10,
    exp: segundos + 3600,
  };

  it('rechaza un token con alg none (sin firma)', async () => {
    const sinFirma = `${codificar({ alg: 'none', typ: 'JWT' })}.${codificar(cuerpo)}.`;
    expect((await verificador.verificar(sinFirma)).ok).toBe(false);
  });

  it('rechaza un token HS256, aunque esté firmado con un secreto', async () => {
    const hs256 = await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuer(EMISOR)
      .setAudience(AUDIENCIA)
      .setSubject(APP_ID)
      .setIssuedAt(segundos - 10)
      .setExpirationTime(segundos + 3600)
      .sign(new TextEncoder().encode('secreto-de-prueba-de-al-menos-32-bytes!!'));
    expect((await verificador.verificar(hs256)).ok).toBe(false);
  });

  it('un JWKS que no responde da un rechazo (sin lanzar) en el verificador', async () => {
    const roto = crearVerificadorAppCheck({
      proyectoNumero: NUMERO,
      appIds: [APP_ID],
      jwks: () => Promise.reject(new Error('sin respuesta')),
      ahora: () => AHORA,
    });
    expect((await roto.verificar(await firmar())).ok).toBe(false);
  });

  it('en modo exigir, un JWKS que no responde da 401', async () => {
    const roto = crearVerificadorAppCheck({
      proyectoNumero: NUMERO,
      appIds: [APP_ID],
      jwks: () => Promise.reject(new Error('sin respuesta')),
      ahora: () => AHORA,
    });
    const app = Fastify({ logger: false });
    activa = app;
    registrarAppCheck(app, { modo: 'exigir', verificador: roto });
    app.get('/privada', async () => ({ ok: true }));
    const r = await app.inject({
      method: 'GET',
      url: '/privada',
      headers: { 'x-firebase-appcheck': await firmar() },
    });
    expect(r.statusCode).toBe(401);
  });
});

// ---- El gancho en cada modo, con un servidor mínimo y un registro capturado ----

function servidor(modo: 'apagado' | 'observar' | 'exigir'): {
  app: FastifyInstance;
  lineas: string[];
} {
  const lineas: string[] = [];
  const destino = new Writable({
    write(trozo: Buffer, _codificacion, listo) {
      lineas.push(trozo.toString('utf8'));
      listo();
    },
  });
  const app = Fastify({
    logger: {
      level: 'info',
      stream: destino,
      // Igual que app.ts: ni IP ni cabeceras en el registro.
      serializers: {
        req: (req) => ({ method: req.method }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    },
  });
  registrarAppCheck(app, { modo, verificador: modo === 'apagado' ? null : verificador });
  app.get('/publica', { config: { publica: true } }, async () => ({ ok: true }));
  app.get('/privada', async () => ({ ok: true }));
  return { app, lineas };
}

let activa: FastifyInstance | undefined;
afterEach(async () => {
  await activa?.close();
  activa = undefined;
});

const registrosAppCheck = (lineas: string[]) =>
  lineas.map((l) => JSON.parse(l) as Record<string, unknown>).filter((l) => 'appCheck' in l);

describe('gancho de App Check', () => {
  it('apagado: no hace nada', async () => {
    const { app, lineas } = servidor('apagado');
    activa = app;
    const r = await app.inject({ method: 'GET', url: '/privada' });
    expect(r.statusCode).toBe(200);
    expect(registrosAppCheck(lineas)).toEqual([]);
  });

  it('observar: deja pasar y registra ausente, inválido y válido sin el token', async () => {
    const { app, lineas } = servidor('observar');
    activa = app;
    const token = await firmar();
    const sinToken = await app.inject({ method: 'GET', url: '/privada' });
    const invalido = await app.inject({
      method: 'GET',
      url: '/privada',
      headers: { 'x-firebase-appcheck': await firmar({ sub: 'otra-app' }) },
    });
    const valido = await app.inject({
      method: 'GET',
      url: '/privada',
      headers: { 'x-firebase-appcheck': token },
    });
    expect([sinToken, invalido, valido].map((r) => r.statusCode)).toEqual([200, 200, 200]);
    const registros = registrosAppCheck(lineas);
    expect(registros.map((r) => [r['appCheck'], r['causa']])).toEqual([
      ['ausente', 'sin_cabecera'],
      ['invalido', 'sub_ajeno'],
      ['valido', null],
    ]);
    // Ni el token ni datos de la persona o la IP llegan al registro.
    const todo = lineas.join('');
    expect(todo).not.toContain(token);
    expect(todo).not.toContain(APP_ID);
    expect(todo).not.toContain('127.0.0.1');
  });

  it('exigir: sin token, con token inválido o con un token de otro emisor da 401 uniforme', async () => {
    const { app } = servidor('exigir');
    activa = app;
    const casos = [
      undefined,
      'basura',
      await firmar({ iss: 'https://firebaseappcheck.googleapis.com/999' }),
      await firmar({ clave: ajena }),
      'a'.repeat(5000),
    ];
    for (const token of casos) {
      const r = await app.inject({
        method: 'GET',
        url: '/privada',
        headers: token === undefined ? {} : { 'x-firebase-appcheck': token },
      });
      expect(r.statusCode).toBe(401);
      expect(r.json()).toEqual({ type: 'about:blank', title: 'No autorizado', status: 401 });
    }
  });

  it('exigir: con un token válido pasa; una ruta pública nunca lo pide', async () => {
    const { app } = servidor('exigir');
    activa = app;
    const ok = await app.inject({
      method: 'GET',
      url: '/privada',
      headers: { 'x-firebase-appcheck': await firmar() },
    });
    expect(ok.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/publica' })).statusCode).toBe(200);
  });

  it('un modo activo sin verificador es un error de armado', () => {
    expect(() => registrarAppCheck(Fastify(), { modo: 'exigir', verificador: null })).toThrow();
  });
});

// ---- Orden frente a la identidad y rutas públicas, con la aplicación completa ----

const USUARIO = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const emisor = await crearEmisorPrueba();

function aplicacion(modo: 'apagado' | 'observar' | 'exigir') {
  const config = cargarConfiguracion({
    APP_ENV: 'test',
    IDP_PROYECTO: PROYECTO_PRUEBA,
    PGHOST: 'localhost',
    PGDATABASE: 'x',
    PGUSER: 'x',
    PGPASSWORD: 'no-es-un-secreto-real',
    APPCHECK_MODO: modo,
    APPCHECK_PROYECTO_NUMERO: NUMERO,
    APPCHECK_APP_IDS: APP_ID,
  });
  const llamadas = { usuarioPorSub: 0, sonda: 0 };
  const baseDatos: BaseDatos = {
    sonda: () => {
      llamadas.sonda += 1;
      return Promise.resolve();
    },
    enTransaccion: () => Promise.resolve([] as never),
    enTransaccionDeEmpresa: () => Promise.reject(new Error('no se usa')),
    usuarioPorSub: () => {
      llamadas.usuarioPorSub += 1;
      return Promise.resolve(USUARIO);
    },
    consumirCupos: () => Promise.resolve(0),
    cerrar: () => Promise.resolve(),
  };
  const app = construirApp({
    config,
    baseDatos,
    verificador: crearVerificador({ proyecto: PROYECTO_PRUEBA, jwks: emisor.jwks }),
    verificadorAppCheck: crearVerificadorAppCheck({
      proyectoNumero: NUMERO,
      appIds: [APP_ID],
      jwks,
      ahora: () => AHORA,
    }),
    nivelRegistro: 'silent',
  });
  return { app, llamadas };
}

describe('App Check en la aplicación', () => {
  it('exigir va ANTES de la identidad: sin token de App Check ni siquiera se resuelve la persona', async () => {
    const { app, llamadas } = aplicacion('exigir');
    activa = app;
    const r = await app.inject({
      method: 'GET',
      url: '/v1/empresas',
      headers: { authorization: `Bearer ${await emisor.firmar()}` },
    });
    expect(r.statusCode).toBe(401);
    expect(llamadas.usuarioPorSub).toBe(0);
  });

  it('exigir con ambos tokens válidos llega a la ruta; observar y apagado no piden el de App Check', async () => {
    const autorizacion = `Bearer ${await emisor.firmar()}`;
    const exigir = aplicacion('exigir');
    activa = exigir.app;
    const a = await exigir.app.inject({
      method: 'GET',
      url: '/v1/empresas',
      headers: { authorization: autorizacion, 'x-firebase-appcheck': await firmar() },
    });
    expect(a.statusCode).toBe(200);
    await exigir.app.close();
    for (const modo of ['observar', 'apagado'] as const) {
      const { app } = aplicacion(modo);
      activa = app;
      const r = await app.inject({
        method: 'GET',
        url: '/v1/empresas',
        headers: { authorization: autorizacion },
      });
      expect(r.statusCode).toBe(200);
      await app.close();
    }
  });

  it('/, /salud y /version siguen sin App Check ni identidad con el modo exigir', async () => {
    const { app } = aplicacion('exigir');
    activa = app;
    for (const url of ['/', '/salud', '/version']) {
      expect((await app.inject({ method: 'GET', url })).statusCode, url).toBe(200);
    }
  });
});
