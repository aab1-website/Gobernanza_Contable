import { isIP } from 'node:net';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { BaseDatos } from './base-datos.js';

// Límites de tasa (bloque 20; plan maestro §4.7; decisión D-c3 a):
//   - por IP, en memoria y solo en rutas no públicas: cada 401 suma; con 30 en la ventana de 60 s, la
//     solicitud siguiente recibe 429. Frena el sondeo de tokens sin tocar la base;
//   - por persona (300/min), por empresa (3.000/min) y por decisiones de la persona (20/min), en
//     PostgreSQL con `consumir_cupos` (migración 0005), porque la API tiene varias instancias.
// El conteo de la base se hace en una sentencia propia, en autocommit, ANTES de abrir la transacción
// de negocio (`preHandler` de la raíz): dentro de ella, las solicitudes de una empresa se encolarían
// sobre la misma fila y un ROLLBACK deshace el conteo. La persona sale siempre del token verificado y
// la empresa de `X-Empresa-Id` solo cuenta si la persona tiene membresía activa en ella (lo decide la
// función de la base: una empresa ajena en la cabecera no gasta su cuota).

export const LIMITE_USUARIO_POR_MINUTO = 300;
export const LIMITE_EMPRESA_POR_MINUTO = 3000;
export const LIMITE_DECISIONES_POR_MINUTO = 20;
export const LIMITE_FALLOS_IP = 30;
export const VENTANA_IP_MS = 60_000;
export const MAXIMO_CLAVES_IP = 10_000;

const TIPO_PROBLEMA = 'application/problem+json; charset=utf-8';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

declare module 'fastify' {
  interface FastifyContextConfig {
    /** `decision` en las rutas que cuentan para el límite de «Decisiones y pagos» (docs/01 §4.7). */
    limite?: 'decision';
  }
}

/** 429 uniforme con `Retry-After` en segundos. */
export function demasiadasSolicitudes(respuesta: FastifyReply, segundos: number): FastifyReply {
  return respuesta
    .code(429)
    .header('retry-after', String(Math.max(1, Math.ceil(segundos))))
    .type(TIPO_PROBLEMA)
    .send({ type: 'about:blank', title: 'Demasiadas solicitudes', status: 429 });
}

/**
 * IP del cliente. `X-Forwarded-For` lleva «cliente, salto, salto…»: cada proxy propio añade la IP
 * de quien le llegó, de modo que lo anterior a los saltos propios lo puede escribir el cliente.
 * Se toma la entrada `largo - saltos` (con 1 salto, la última: la que añadió Cloud Run). Con 0
 * saltos, sin cabecera o con un valor que no es una IP, se usa la del socket. Si hay menos
 * entradas que saltos se toma la primera.
 */
export function ipDeSolicitud(
  reenviada: string | readonly string[] | undefined,
  ipSocket: string,
  saltos: number,
): string {
  if (saltos <= 0 || reenviada === undefined) return ipSocket;
  const cabecera = typeof reenviada === 'string' ? reenviada : reenviada.join(',');
  const entradas = cabecera
    .split(',')
    .map((e) => e.trim())
    .filter((e) => e !== '');
  if (entradas.length === 0) return ipSocket;
  const elegida = entradas[Math.max(0, entradas.length - saltos)];
  return elegida !== undefined && isIP(elegida) !== 0 ? elegida : ipSocket;
}

export interface LimitadorIp {
  /** Segundos que faltan para poder reintentar; 0 si la IP no está limitada. */
  espera(ip: string): number;
  /** Cuenta un 401 de la IP. */
  registrarFallo(ip: string): void;
  /** Cantidad de IP con ventana abierta (para las pruebas). */
  tamano(): number;
}

export interface OpcionesLimitadorIp {
  readonly ahora?: () => number;
  readonly maximo?: number;
  readonly ventanaMs?: number;
  readonly maximoClaves?: number;
}

export function crearLimitadorIp(opciones: OpcionesLimitadorIp = {}): LimitadorIp {
  const ahora = opciones.ahora ?? Date.now;
  const maximo = opciones.maximo ?? LIMITE_FALLOS_IP;
  const ventanaMs = opciones.ventanaMs ?? VENTANA_IP_MS;
  const maximoClaves = opciones.maximoClaves ?? MAXIMO_CLAVES_IP;
  // El orden de inserción del Map es el de apertura de la ventana: la primera clave es la más antigua.
  const ventanas = new Map<string, { inicio: number; cuenta: number }>();

  function vigente(ip: string): { inicio: number; cuenta: number } | undefined {
    const v = ventanas.get(ip);
    if (v === undefined) return undefined;
    if (ahora() - v.inicio >= ventanaMs) {
      ventanas.delete(ip);
      return undefined;
    }
    return v;
  }

  return {
    espera(ip) {
      const v = vigente(ip);
      if (v === undefined || v.cuenta < maximo) return 0;
      return Math.max(1, Math.ceil((v.inicio + ventanaMs - ahora()) / 1000));
    },
    registrarFallo(ip) {
      const v = vigente(ip);
      if (v !== undefined) {
        v.cuenta += 1;
        return;
      }
      if (ventanas.size >= maximoClaves) {
        const masAntigua = ventanas.keys().next();
        if (masAntigua.done !== true) ventanas.delete(masAntigua.value);
      }
      ventanas.set(ip, { inicio: ahora(), cuenta: 1 });
    },
    tamano: () => ventanas.size,
  };
}

export interface OpcionesLimites {
  readonly baseDatos: Pick<BaseDatos, 'consumirCupos'>;
  readonly limitador: LimitadorIp;
  readonly ipSaltosProxy: number;
}

/**
 * Límite por IP, en memoria. Debe registrarse ANTES que App Check y la identidad, para que una IP
 * limitada no llegue a verificar tokens:
 *   - `onRequest`: si la IP acumuló 30 401 en la ventana, 429 con `Retry-After`;
 *   - `onResponse`: cuenta cada 401 de una ruta no pública contra la IP.
 */
export function registrarLimitesIp(
  app: FastifyInstance,
  opciones: Omit<OpcionesLimites, 'baseDatos'>,
): void {
  const { limitador, ipSaltosProxy } = opciones;
  const ipDe = (reenviada: string | readonly string[] | undefined, ipSocket: string): string =>
    ipDeSolicitud(reenviada, ipSocket, ipSaltosProxy);

  app.addHook('onRequest', async (solicitud, respuesta) => {
    if (solicitud.routeOptions.config.publica === true) return;
    const espera = limitador.espera(ipDe(solicitud.headers['x-forwarded-for'], solicitud.ip));
    if (espera > 0) {
      solicitud.log.warn({ causa: 'ip_limitada' }, 'solicitud limitada');
      return demasiadasSolicitudes(respuesta, espera);
    }
  });

  app.addHook('onResponse', async (solicitud, respuesta) => {
    if (solicitud.routeOptions.config.publica === true) return;
    if (respuesta.statusCode !== 401) return;
    limitador.registrarFallo(ipDe(solicitud.headers['x-forwarded-for'], solicitud.ip));
  });
}

/**
 * Cupos de persona, empresa y decisiones en la base. Debe registrarse DESPUÉS de la identidad
 * (`preHandler`, con la persona ya autenticada) y antes de las rutas.
 */
export function registrarLimitesCupos(
  app: FastifyInstance,
  opciones: Pick<OpcionesLimites, 'baseDatos'>,
): void {
  const { baseDatos } = opciones;
  app.addHook('preHandler', async (solicitud, respuesta) => {
    // Sin persona autenticada (rutas públicas) no hay cupo que consumir.
    if (solicitud.routeOptions.config.publica === true || solicitud.usuarioId === null) return;
    const cabecera = solicitud.headers['x-empresa-id'];
    // Solo el formato: la membresía la comprueba la función de la base al contar la empresa.
    const empresa =
      typeof cabecera === 'string' && UUID.test(cabecera) ? cabecera.toLowerCase() : null;
    const espera = await baseDatos.consumirCupos(
      solicitud.usuarioId,
      empresa,
      solicitud.routeOptions.config.limite === 'decision',
      LIMITE_USUARIO_POR_MINUTO,
      LIMITE_EMPRESA_POR_MINUTO,
      LIMITE_DECISIONES_POR_MINUTO,
    );
    if (espera > 0) {
      solicitud.log.warn({ causa: 'cupo_agotado' }, 'solicitud limitada');
      return demasiadasSolicitudes(respuesta, espera);
    }
  });
}
