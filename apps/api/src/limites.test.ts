import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { construirApp } from './app.js';
import type { BaseDatos } from './base-datos.js';
import { cargarConfiguracion } from './config.js';
import { crearVerificador } from './identidad.js';
import { claveDeIp, crearLimitadorIp, ipDeSolicitud } from './limites.js';
import { PROYECTO_PRUEBA, crearEmisorPrueba } from './prueba/ayuda-identidad.js';

// Límites de tasa (bloque 20) sin base real: el limitador por IP, la IP de la solicitud y los ganchos
// con un `consumirCupos` simulado. Los cupos contra PostgreSQL están en bandeja.integracion.test.ts.

describe('ipDeSolicitud', () => {
  const socket = '10.0.0.9';
  const cabecera = '203.0.113.7, 198.51.100.4, 192.0.2.1';

  it('con 0 saltos, sin cabecera o con un valor que no es IP usa la del socket', () => {
    expect(ipDeSolicitud(cabecera, socket, 0)).toBe(socket);
    expect(ipDeSolicitud(undefined, socket, 1)).toBe(socket);
    expect(ipDeSolicitud('no-es-una-ip', socket, 1)).toBe(socket);
    expect(ipDeSolicitud('  ,  ', socket, 1)).toBe(socket);
  });

  it('con 1 salto toma la última entrada y con 2 la penúltima', () => {
    expect(ipDeSolicitud(cabecera, socket, 1)).toBe('192.0.2.1');
    expect(ipDeSolicitud(cabecera, socket, 2)).toBe('198.51.100.4');
    expect(ipDeSolicitud(cabecera, socket, 3)).toBe('203.0.113.7');
  });

  it('con más saltos que entradas toma la primera; acepta IPv6 y un arreglo de cabeceras', () => {
    expect(ipDeSolicitud('203.0.113.7', socket, 3)).toBe('203.0.113.7');
    expect(ipDeSolicitud('2001:db8::1', socket, 1)).toBe('2001:db8::1');
    expect(ipDeSolicitud(['203.0.113.7', '192.0.2.1'], socket, 1)).toBe('192.0.2.1');
  });
});

describe('claveDeIp', () => {
  it('IPv4 tal cual, también mapeada en IPv6', () => {
    expect(claveDeIp('203.0.113.7')).toBe('203.0.113.7');
    expect(claveDeIp('::ffff:203.0.113.7')).toBe('203.0.113.7');
  });

  it('IPv6 al prefijo /64, expandiendo «::» y sin importar mayúsculas ni ceros', () => {
    const esperado = '2001:0db8:0000:0001::/64';
    expect(claveDeIp('2001:db8:0:1::1')).toBe(esperado);
    expect(claveDeIp('2001:DB8:0:1:aaaa:bbbb:cccc:dddd')).toBe(esperado);
    expect(claveDeIp('2001:db8:0:1:0:0:0:2%eth0')).toBe(esperado);
    expect(claveDeIp('2001:db8::')).toBe('2001:0db8:0000:0000::/64');
    expect(claveDeIp('::1')).toBe('0000:0000:0000:0000::/64');
    expect(claveDeIp('2001:db8:0:2::1')).not.toBe(esperado);
  });

  it('una cola IPv4 incrustada no rompe la expansión', () => {
    expect(claveDeIp('64:ff9b::1.2.3.4')).toBe('0064:ff9b:0000:0000::/64');
  });
});

describe('crearLimitadorIp', () => {
  it('dos direcciones del mismo /64 IPv6 comparten la ventana; otro /64 no', () => {
    const l = crearLimitadorIp({ ahora: () => 0 });
    for (let i = 0; i < 15; i++) l.registrarFallo('2001:db8:0:1::1');
    for (let i = 0; i < 15; i++) l.registrarFallo('2001:db8:0:1:ffff::9');
    expect(l.espera('2001:db8:0:1::abcd')).toBe(60);
    expect(l.espera('2001:db8:0:2::1')).toBe(0);
    expect(l.tamano()).toBe(1);
  });

  it('el borde exacto: 29 fallos no limitan, 30 sí, con Retry-After de lo que resta de la ventana', () => {
    let t = 1_000_000;
    const l = crearLimitadorIp({ ahora: () => t });
    for (let i = 0; i < 29; i++) l.registrarFallo('1.1.1.1');
    expect(l.espera('1.1.1.1')).toBe(0);
    l.registrarFallo('1.1.1.1');
    expect(l.espera('1.1.1.1')).toBe(60);
    t += 20_500;
    expect(l.espera('1.1.1.1')).toBe(40);
    expect(l.espera('2.2.2.2')).toBe(0);
  });

  it('la ventana se cierra a los 60 s y vuelve a contar desde cero', () => {
    let t = 0;
    const l = crearLimitadorIp({ ahora: () => t });
    for (let i = 0; i < 30; i++) l.registrarFallo('1.1.1.1');
    t = 59_999;
    expect(l.espera('1.1.1.1')).toBe(1);
    t = 60_000;
    expect(l.espera('1.1.1.1')).toBe(0);
    l.registrarFallo('1.1.1.1');
    expect(l.espera('1.1.1.1')).toBe(0);
  });

  it('con el tope de claves descarta la ventana más antigua', () => {
    let t = 0;
    const l = crearLimitadorIp({ ahora: () => t, maximoClaves: 3, maximo: 1 });
    for (const ip of ['1.1.1.1', '2.2.2.2', '3.3.3.3']) {
      l.registrarFallo(ip);
      t += 1000;
    }
    expect(l.tamano()).toBe(3);
    l.registrarFallo('4.4.4.4');
    expect(l.tamano()).toBe(3);
    expect(l.espera('1.1.1.1')).toBe(0); // descartada
    expect(l.espera('2.2.2.2')).toBeGreaterThan(0);
    expect(l.espera('4.4.4.4')).toBeGreaterThan(0);
  });
});

// ---- Ganchos con la aplicación completa ----

const USUARIO = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const EMPRESA = '11111111-1111-1111-1111-111111111111';
const INSTANCIA = '33333333-3333-3333-3333-333333333333';
const emisor = await crearEmisorPrueba();
const verificador = crearVerificador({ proyecto: PROYECTO_PRUEBA, jwks: emisor.jwks });

const entorno = {
  APP_ENV: 'test',
  IDP_PROYECTO: PROYECTO_PRUEBA,
  PGHOST: 'localhost',
  PGDATABASE: 'x',
  PGUSER: 'x',
  PGPASSWORD: 'no-es-un-secreto-real',
};

interface LlamadaCupos {
  usuario: string;
  empresa: string | null;
  decision: boolean;
  limites: number[];
}

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

function crear(
  espera: (n: number) => number = () => 0,
  variables: Record<string, string> = {},
  usuarioPorSub: BaseDatos['usuarioPorSub'] = () => Promise.resolve(USUARIO),
) {
  const llamadas: LlamadaCupos[] = [];
  let transacciones = 0;
  const baseDatos: BaseDatos = {
    sonda: () => Promise.resolve(),
    enTransaccion: () => Promise.resolve([] as never),
    enTransaccionDeEmpresa: () => {
      transacciones += 1;
      return Promise.reject(new Error('detener'));
    },
    usuarioPorSub,
    consumirCupos: (usuario, empresa, decision, ...limites) => {
      llamadas.push({ usuario, empresa, decision, limites });
      return Promise.resolve(espera(llamadas.length));
    },
    cerrar: () => Promise.resolve(),
  };
  app = construirApp({
    config: cargarConfiguracion({ ...entorno, ...variables }),
    baseDatos,
    verificador,
    nivelRegistro: 'silent',
  });
  return { app, llamadas, transacciones: () => transacciones };
}

async function cabeceras(extra: Record<string, string> = {}) {
  return { authorization: `Bearer ${await emisor.firmar()}`, ...extra };
}

describe('límite por IP (en memoria)', () => {
  it('30 respuestas 401 seguidas y la siguiente solicitud recibe 429 con Retry-After', async () => {
    const { app } = crear();
    for (let i = 0; i < 30; i++) {
      const r = await app.inject({ method: 'GET', url: '/v1/empresas' });
      expect(r.statusCode, `solicitud ${i + 1}`).toBe(401);
    }
    const bloqueada = await app.inject({ method: 'GET', url: '/v1/empresas' });
    expect(bloqueada.statusCode).toBe(429);
    expect(bloqueada.json()).toEqual({
      type: 'about:blank',
      title: 'Demasiadas solicitudes',
      status: 429,
    });
    expect(Number(bloqueada.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect(Number(bloqueada.headers['retry-after'])).toBeLessThanOrEqual(60);
    // Con la IP limitada ni un token válido pasa, y las rutas públicas siguen abiertas.
    const conToken = await app.inject({
      method: 'GET',
      url: '/v1/empresas',
      headers: await cabeceras(),
    });
    expect(conToken.statusCode).toBe(429);
    expect((await app.inject({ method: 'GET', url: '/salud' })).statusCode).toBe(200);
  });

  it('con 29 fallos todavía no limita, y las respuestas que no son 401 no suman', async () => {
    const { app } = crear();
    for (let i = 0; i < 29; i++) {
      expect((await app.inject({ method: 'GET', url: '/v1/empresas' })).statusCode).toBe(401);
    }
    for (let i = 0; i < 40; i++) {
      // 404 de una ruta inexistente con token válido: no es un 401.
      const r = await app.inject({
        method: 'GET',
        url: '/v1/no-existe',
        headers: await cabeceras(),
      });
      expect(r.statusCode).toBe(404);
    }
    expect((await app.inject({ method: 'GET', url: '/v1/empresas' })).statusCode).toBe(401);
  });

  it('las IP se cuentan por separado según X-Forwarded-For y IP_SALTOS_PROXY', async () => {
    const { app } = crear();
    for (let i = 0; i < 30; i++) {
      await app.inject({
        method: 'GET',
        url: '/v1/empresas',
        headers: { 'x-forwarded-for': '203.0.113.7, 198.51.100.4' },
      });
    }
    const mismaIp = await app.inject({
      method: 'GET',
      url: '/v1/empresas',
      headers: { 'x-forwarded-for': '9.9.9.9, 198.51.100.4' },
    });
    expect(mismaIp.statusCode).toBe(429);
    const otra = await app.inject({
      method: 'GET',
      url: '/v1/empresas',
      headers: { 'x-forwarded-for': '9.9.9.9, 198.51.100.5' },
    });
    expect(otra.statusCode).toBe(401);
  });

  it('LIMITES_TASA=apagado desactiva el límite por IP y el de la base', async () => {
    const { app, llamadas } = crear(() => 5, { LIMITES_TASA: 'apagado' });
    for (let i = 0; i < 35; i++) {
      expect((await app.inject({ method: 'GET', url: '/v1/empresas' })).statusCode).toBe(401);
    }
    const r = await app.inject({ method: 'GET', url: '/v1/empresas', headers: await cabeceras() });
    expect(r.statusCode).toBe(200);
    expect(llamadas).toEqual([]);
  });
});

describe('cupos de la base', () => {
  it('se consumen después de autenticar y con los valores del token y de la cabecera', async () => {
    const { app, llamadas } = crear();
    // Sin token: 401 y la base no se toca.
    await app.inject({ method: 'GET', url: '/v1/empresas' });
    expect(llamadas).toEqual([]);
    const r = await app.inject({
      method: 'GET',
      url: '/v1/empresas',
      headers: await cabeceras({ 'x-empresa-id': EMPRESA.toUpperCase() }),
    });
    expect(r.statusCode).toBe(200);
    expect(llamadas).toEqual([
      { usuario: USUARIO, empresa: EMPRESA, decision: false, limites: [300, 3000, 20] },
    ]);
  });

  it('una cabecera mal formada no llega a la base como empresa', async () => {
    const { app, llamadas } = crear();
    await app.inject({
      method: 'GET',
      url: '/v1/empresas',
      headers: await cabeceras({ 'x-empresa-id': "'; DROP TABLE empresa; --" }),
    });
    expect(llamadas[0]?.empresa).toBeNull();
  });

  it('con cupo agotado responde 429 con el Retry-After de la base y no abre la transacción de negocio', async () => {
    const { app, transacciones } = crear(() => 17);
    const r = await app.inject({
      method: 'GET',
      url: '/v1/cambios',
      headers: await cabeceras({ 'x-empresa-id': EMPRESA }),
    });
    expect(r.statusCode).toBe(429);
    expect(r.headers['retry-after']).toBe('17');
    expect(r.json()).toMatchObject({ title: 'Demasiadas solicitudes', status: 429 });
    expect(transacciones()).toBe(0);
  });

  it('marca como decisión solo POST …/decisiones y POST …/acciones', async () => {
    const { app, llamadas } = crear();
    const base = await cabeceras({ 'x-empresa-id': EMPRESA });
    const casos: [string, string, boolean][] = [
      ['POST', `/v1/instancias/${INSTANCIA}/decisiones`, true],
      ['POST', `/v1/instancias/${INSTANCIA}/acciones`, true],
      ['GET', `/v1/instancias/${INSTANCIA}/acciones`, false],
      ['GET', `/v1/instancias/${INSTANCIA}`, false],
      ['POST', `/v1/instancias/${INSTANCIA}/correcciones`, false],
    ];
    for (const [metodo, url] of casos) {
      await app.inject({ method: metodo as 'GET' | 'POST', url, headers: base, payload: {} });
    }
    expect(llamadas.map((l) => l.decision)).toEqual(casos.map((c) => c[2]));
  });

  it('las rutas públicas no consumen cupos ni exigen persona', async () => {
    const { app, llamadas } = crear();
    for (const url of ['/', '/salud', '/version']) {
      expect((await app.inject({ method: 'GET', url })).statusCode).toBe(200);
    }
    expect(llamadas).toEqual([]);
  });
});
