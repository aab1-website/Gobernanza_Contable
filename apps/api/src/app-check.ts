import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { FastifyInstance } from 'fastify';
import type { ModoAppCheck } from './config.js';

// Firebase App Check (bloque 20): comprueba que la solicitud viene de la app web registrada y no de
// un guion cualquiera. No sustituye a la identidad de la persona: la complementa, y se registra
// ANTES de ella para que una solicitud sin app válida ni siquiera llegue a verificar el token.
//
// Verificación según la documentación oficial de Firebase (App Check, «Verify App Check tokens from
// a custom backend», biblioteca JWT genérica, consultada el 2026-12-04):
//   - claves: https://firebaseappcheck.googleapis.com/v1/jwks;
//   - cabecera del token: algoritmo RS256 y tipo JWT;
//   - emisor (`iss`): https://firebaseappcheck.googleapis.com/<NUMERO_PROYECTO>;
//   - audiencia (`aud`): un ARREGLO que incluye `projects/<NUMERO_PROYECTO>` (y también el
//     identificador del proyecto); la documentación comprueba la inclusión, no la igualdad;
//   - vigencia (`exp`) y, opcional en la documentación pero obligatorio aquí, `sub` = identificador
//     de una de las apps admitidas.

/** Claves públicas con las que App Check firma sus tokens. */
export const URL_JWKS_APPCHECK = 'https://firebaseappcheck.googleapis.com/v1/jwks';

/** Cabecera en la que el cliente envía el token de App Check. */
export const CABECERA_APPCHECK = 'x-firebase-appcheck';

const TOLERANCIA_RELOJ_SEGUNDOS = 5;
const LARGO_MAXIMO_TOKEN = 4096;
const TIPO_PROBLEMA = 'application/problem+json; charset=utf-8';

export type ResultadoAppCheck =
  { readonly ok: true; readonly appId: string } | { readonly ok: false; readonly causa: string };

export interface VerificadorAppCheck {
  /** Nunca lanza: toda falla se devuelve como `{ ok: false, causa }` (la causa va al registro). */
  verificar(token: string): Promise<ResultadoAppCheck>;
}

export interface OpcionesVerificadorAppCheck {
  /** Número del proyecto de Google Cloud (solo dígitos). */
  readonly proyectoNumero: string;
  /** Identificadores de las apps admitidas (`sub` del token). */
  readonly appIds: readonly string[];
  /** Fuente de claves; en las pruebas se inyecta una local. Por defecto, el JWKS remoto con caché. */
  readonly jwks?: JWTVerifyGetKey;
  /** Reloj inyectable para las pruebas. */
  readonly ahora?: () => Date;
}

export function crearVerificadorAppCheck(
  opciones: OpcionesVerificadorAppCheck,
): VerificadorAppCheck {
  const { proyectoNumero } = opciones;
  const emisor = `https://firebaseappcheck.googleapis.com/${proyectoNumero}`;
  const audiencia = `projects/${proyectoNumero}`;
  const appIds: ReadonlySet<string> = new Set(opciones.appIds);
  const jwks: JWTVerifyGetKey =
    opciones.jwks ?? createRemoteJWKSet(new URL(URL_JWKS_APPCHECK), { timeoutDuration: 3000 });
  const ahora = opciones.ahora ?? (() => new Date());

  return {
    async verificar(token) {
      try {
        const { payload } = await jwtVerify(token, jwks, {
          algorithms: ['RS256'],
          typ: 'JWT',
          issuer: emisor,
          audience: audiencia,
          clockTolerance: TOLERANCIA_RELOJ_SEGUNDOS,
          currentDate: ahora(),
          requiredClaims: ['exp', 'iat', 'sub'],
        });
        const sub = payload.sub;
        if (typeof sub !== 'string' || !appIds.has(sub)) return { ok: false, causa: 'sub_ajeno' };
        return { ok: true, appId: sub };
      } catch (error) {
        // Solo el código del error de jose o el nombre de la excepción: nunca el token.
        const causa =
          error instanceof errors.JOSEError
            ? error.code
            : error instanceof Error
              ? error.name
              : 'desconocida';
        return { ok: false, causa };
      }
    },
  };
}

export interface OpcionesGanchoAppCheck {
  readonly modo: ModoAppCheck;
  /** Obligatorio si `modo` no es `apagado`. */
  readonly verificador: VerificadorAppCheck | null;
}

/**
 * Gancho `onRequest` de las rutas no públicas (`config.publica` distinto de `true`, incluidas las
 * inexistentes). Debe registrarse antes que el de identidad. Con `observar` registra
 * `{ appCheck: 'valido' | 'ausente' | 'invalido', causa }` en nivel info (sin el token ni la
 * IP) y deja pasar; con `exigir` responde 401 uniforme, igual al de la identidad.
 */
export function registrarAppCheck(app: FastifyInstance, opciones: OpcionesGanchoAppCheck): void {
  const { modo, verificador } = opciones;
  if (modo === 'apagado') return;
  if (verificador === null) throw new Error('App Check activo sin verificador');

  app.addHook('onRequest', async (solicitud, respuesta) => {
    if (solicitud.routeOptions.config.publica === true) return;

    const cabecera = solicitud.headers[CABECERA_APPCHECK];
    let resultado: { estado: 'valido' | 'ausente' | 'invalido'; causa: string | null };
    if (typeof cabecera !== 'string' || cabecera === '') {
      resultado = { estado: 'ausente', causa: 'sin_cabecera' };
    } else if (cabecera.length > LARGO_MAXIMO_TOKEN) {
      resultado = { estado: 'invalido', causa: 'token_demasiado_largo' };
    } else {
      const r = await verificador.verificar(cabecera);
      resultado = r.ok ? { estado: 'valido', causa: null } : { estado: 'invalido', causa: r.causa };
    }

    if (modo === 'observar') {
      solicitud.log.info({ appCheck: resultado.estado, causa: resultado.causa }, 'app check');
      return;
    }
    if (resultado.estado !== 'valido') {
      solicitud.log.warn({ appCheck: resultado.estado, causa: resultado.causa }, 'app check');
      return respuesta
        .code(401)
        .type(TIPO_PROBLEMA)
        .send({ type: 'about:blank', title: 'No autorizado', status: 401 });
    }
  });
}
