import { describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import { SignJWT } from 'jose';
import type { BaseDatos } from './base-datos.js';
import { crearVerificador, registrarIdentidad, type VerificadorIdentidad } from './identidad.js';
import { PROYECTO_PRUEBA, crearEmisorPrueba, tokenSinFirma } from './prueba/ayuda-identidad.js';

describe('verificador de tokens de ID', () => {
  async function preparar() {
    const emisor = await crearEmisorPrueba();
    const verificador = crearVerificador({ proyecto: PROYECTO_PRUEBA, jwks: emisor.jwks });
    return { emisor, verificador };
  }

  it('acepta un token válido y devuelve su sub', async () => {
    const { emisor, verificador } = await preparar();
    expect(await verificador.verificar(await emisor.firmar({ sub: 'persona-1' }))).toEqual({
      ok: true,
      sub: 'persona-1',
      segundoFactor: null,
      authTime: expect.any(Number),
    });
  });

  it('lee el segundo factor de la reclamación firebase.sign_in_second_factor', async () => {
    const { emisor, verificador } = await preparar();
    const con = await emisor.firmar({
      firebase: { identities: {}, sign_in_provider: 'password', sign_in_second_factor: 'totp' },
    });
    expect(await verificador.verificar(con)).toMatchObject({ ok: true, segundoFactor: 'totp' });
    const sin = await emisor.firmar();
    const r = await verificador.verificar(sin);
    expect(r).toMatchObject({ ok: true });
    expect(r.ok && typeof r.authTime === 'number').toBe(true);
    expect(await verificador.verificar(sin)).toMatchObject({ ok: true, segundoFactor: null });
    // Un valor que no es texto no cuenta como segundo factor.
    const raro = await emisor.firmar({
      firebase: { identities: {}, sign_in_provider: 'password', sign_in_second_factor: 7 },
    });
    expect(await verificador.verificar(raro)).toMatchObject({ ok: true, segundoFactor: null });
  });

  it('rechaza una firma de otra clave', async () => {
    const { emisor, verificador } = await preparar();
    const token = await emisor.firmar({ clave: await emisor.claveAjena() });
    const r = await verificador.verificar(token);
    expect(r.ok).toBe(false);
  });

  it('rechaza HS256 aunque el sub y las reclamaciones sean correctos', async () => {
    const { emisor, verificador } = await preparar();
    const secreto = new TextEncoder().encode('un-secreto-de-al-menos-32-caracteres!!');
    const token = await emisor.firmar({ alg: 'HS256', clave: secreto });
    expect((await verificador.verificar(token)).ok).toBe(false);
  });

  it('rechaza alg none', async () => {
    const { verificador } = await preparar();
    expect((await verificador.verificar(tokenSinFirma())).ok).toBe(false);
  });

  it('rechaza un emisor ajeno', async () => {
    const { emisor, verificador } = await preparar();
    const token = await emisor.firmar({ iss: 'https://securetoken.google.com/otro-proyecto' });
    const r = await verificador.verificar(token);
    expect(r).toMatchObject({ ok: false, causa: 'ERR_JWT_CLAIM_VALIDATION_FAILED' });
  });

  it('rechaza una audiencia ajena', async () => {
    const { emisor, verificador } = await preparar();
    expect((await verificador.verificar(await emisor.firmar({ aud: 'otro-proyecto' }))).ok).toBe(
      false,
    );
  });

  it('rechaza una audiencia en arreglo, aunque contenga el proyecto', async () => {
    const { emisor, verificador } = await preparar();
    for (const aud of [[PROYECTO_PRUEBA], [PROYECTO_PRUEBA, 'otro-proyecto']]) {
      expect(await verificador.verificar(await emisor.firmar({ aud }))).toEqual({
        ok: false,
        causa: 'aud_invalido',
      });
    }
  });

  it('acepta los proveedores password y google.com', async () => {
    const { emisor, verificador } = await preparar();
    for (const sign_in_provider of ['password', 'google.com']) {
      const token = await emisor.firmar({ firebase: { identities: {}, sign_in_provider } });
      expect((await verificador.verificar(token)).ok).toBe(true);
    }
  });

  it('rechaza los proveedores custom, anonymous, phone y desconocidos', async () => {
    const { emisor, verificador } = await preparar();
    for (const sign_in_provider of ['custom', 'anonymous', 'phone', 'facebook.com', '']) {
      const token = await emisor.firmar({ firebase: { identities: {}, sign_in_provider } });
      expect(await verificador.verificar(token)).toEqual({
        ok: false,
        causa: 'proveedor_no_permitido',
      });
    }
  });

  it('rechaza un token con tenant', async () => {
    const { emisor, verificador } = await preparar();
    const token = await emisor.firmar({
      firebase: { identities: {}, sign_in_provider: 'password', tenant: 'inquilino-1' },
    });
    expect(await verificador.verificar(token)).toEqual({
      ok: false,
      causa: 'tenant_no_admitido',
    });
  });

  it('rechaza un token sin la reclamación firebase o con una mal formada', async () => {
    const { emisor, verificador } = await preparar();
    expect(await verificador.verificar(await emisor.firmar({ firebase: null }))).toEqual({
      ok: false,
      causa: 'firebase_ausente',
    });
    expect((await verificador.verificar(await emisor.firmar({ firebase: {} }))).ok).toBe(false);
  });

  it('rechaza un token vencido', async () => {
    const { emisor, verificador } = await preparar();
    const token = await emisor.firmar({ emitidoEn: -7200, expiraEn: -3600, authTime: -7200 });
    expect(await verificador.verificar(token)).toMatchObject({
      ok: false,
      causa: 'ERR_JWT_EXPIRED',
    });
  });

  it('rechaza un token emitido en el futuro', async () => {
    const { emisor, verificador } = await preparar();
    const token = await emisor.firmar({ emitidoEn: 600, expiraEn: 4200 });
    expect(await verificador.verificar(token)).toEqual({ ok: false, causa: 'iat_invalido' });
  });

  it('rechaza un auth_time en el futuro o ausente', async () => {
    const { emisor, verificador } = await preparar();
    expect(await verificador.verificar(await emisor.firmar({ authTime: 600 }))).toEqual({
      ok: false,
      causa: 'auth_time_invalido',
    });
    expect(await verificador.verificar(await emisor.firmar({ authTime: null }))).toEqual({
      ok: false,
      causa: 'auth_time_invalido',
    });
  });

  it('rechaza un sub vacío o demasiado largo', async () => {
    const { emisor, verificador } = await preparar();
    expect((await verificador.verificar(await emisor.firmar({ sub: '' }))).ok).toBe(false);
    expect(await verificador.verificar(await emisor.firmar({ sub: 'x'.repeat(129) }))).toEqual({
      ok: false,
      causa: 'sub_invalido',
    });
  });

  it('rechaza un token sin sub', async () => {
    const { emisor, verificador } = await preparar();
    // Firmado a mano sin setSubject: la reclamación sub falta.
    const ahora = Math.floor(Date.now() / 1000);
    const clave = await emisor.claveAjena();
    const token = await new SignJWT({ auth_time: ahora - 10 })
      .setProtectedHeader({ alg: 'RS256' })
      .setIssuer(`https://securetoken.google.com/${PROYECTO_PRUEBA}`)
      .setAudience(PROYECTO_PRUEBA)
      .setIssuedAt(ahora - 10)
      .setExpirationTime(ahora + 60)
      .sign(clave);
    expect((await verificador.verificar(token)).ok).toBe(false);
  });

  it('un JWKS que falla da un resultado negativo, no una excepción', async () => {
    const emisor = await crearEmisorPrueba();
    const verificador = crearVerificador({
      proyecto: PROYECTO_PRUEBA,
      jwks: () => Promise.reject(new Error('sin red hacia googleapis.com')),
    });
    const r = await verificador.verificar(await emisor.firmar());
    expect(r).toEqual({ ok: false, causa: 'Error' });
  });

  it('un valor que no es un JWT no lanza', async () => {
    const { verificador } = await preparar();
    expect((await verificador.verificar('no.es.jwt')).ok).toBe(false);
  });

  it('usa el reloj inyectado', async () => {
    const emisor = await crearEmisorPrueba();
    const verificador = crearVerificador({
      proyecto: PROYECTO_PRUEBA,
      jwks: emisor.jwks,
      ahora: () => new Date(Date.now() + 2 * 3600 * 1000),
    });
    expect(await verificador.verificar(await emisor.firmar())).toMatchObject({
      ok: false,
      causa: 'ERR_JWT_EXPIRED',
    });
  });

  it('con la configuración por defecto crea el JWKS remoto sin consultarlo hasta verificar', () => {
    expect(() => crearVerificador({ proyecto: PROYECTO_PRUEBA })).not.toThrow();
  });
});

describe('plugin de identidad (denegar por defecto)', () => {
  type Base = Pick<BaseDatos, 'usuarioPorSub'>;

  async function montar(usuarioPorSub: Base['usuarioPorSub']) {
    const emisor = await crearEmisorPrueba();
    const verificador: VerificadorIdentidad = crearVerificador({
      proyecto: PROYECTO_PRUEBA,
      jwks: emisor.jwks,
    });
    const app = Fastify({ logger: false });
    registrarIdentidad(app, { verificador, baseDatos: { usuarioPorSub } });
    app.get('/publica', { config: { publica: true } }, async () => ({ ok: true }));
    app.get('/privada', async (solicitud) => ({ usuarioId: solicitud.usuarioId }));
    return { app, emisor };
  }
  const ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

  it('una ruta pública no pide token', async () => {
    const { app } = await montar(() => Promise.resolve(ID));
    expect((await app.inject({ url: '/publica' })).statusCode).toBe(200);
  });

  it('una ruta sin marcar exige token y una inexistente también', async () => {
    const { app } = await montar(() => Promise.resolve(ID));
    expect((await app.inject({ url: '/privada' })).statusCode).toBe(401);
    expect((await app.inject({ url: '/no-existe' })).statusCode).toBe(401);
  });

  it('con token válido de una persona activa deja pasar y fija el usuario', async () => {
    const { app, emisor } = await montar(() => Promise.resolve(ID));
    const token = await emisor.firmar();
    const r = await app.inject({ url: '/privada', headers: { authorization: `Bearer ${token}` } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ usuarioId: ID });
  });

  it('ignora X-Serverless-Authorization: sin Authorization sigue siendo 401', async () => {
    const { app, emisor } = await montar(() => Promise.resolve(ID));
    const token = await emisor.firmar();
    const r = await app.inject({
      url: '/privada',
      headers: { 'x-serverless-authorization': `Bearer ${token}` },
    });
    expect(r.statusCode).toBe(401);
  });

  it('cabecera mal formada: 401 con problem+json y sin detalle', async () => {
    const { app, emisor } = await montar(() => Promise.resolve(ID));
    const token = await emisor.firmar();
    for (const valor of [
      'Basic abc',
      `Token ${token}`,
      `Bearer  ${token}`,
      'Bearer',
      'Bearer a.b',
      `Bearer ${token} extra`,
      `Bearer ${'a'.repeat(5000)}.b.c`,
    ]) {
      const r = await app.inject({ url: '/privada', headers: { authorization: valor } });
      expect(r.statusCode).toBe(401);
      expect(r.headers['content-type']).toContain('application/problem+json');
      expect(r.json()).toEqual({ type: 'about:blank', title: 'No autorizado', status: 401 });
    }
  });

  it('token firmado por otra clave: 401', async () => {
    const { app, emisor } = await montar(() => Promise.resolve(ID));
    const token = await emisor.firmar({ clave: await emisor.claveAjena() });
    const r = await app.inject({ url: '/privada', headers: { authorization: `Bearer ${token}` } });
    expect(r.statusCode).toBe(401);
  });

  it('persona inactiva o desconocida (usuario_por_sub devuelve null): 401', async () => {
    const { app, emisor } = await montar(() => Promise.resolve(null));
    const token = await emisor.firmar();
    const r = await app.inject({ url: '/privada', headers: { authorization: `Bearer ${token}` } });
    expect(r.statusCode).toBe(401);
  });

  it('si la base falla niega con 401 y no acepta el token a ciegas', async () => {
    const { app, emisor } = await montar(() => Promise.reject(new Error('base caída')));
    const token = await emisor.firmar();
    const r = await app.inject({ url: '/privada', headers: { authorization: `Bearer ${token}` } });
    expect(r.statusCode).toBe(401);
    expect(r.body).not.toContain('base caída');
  });
});
