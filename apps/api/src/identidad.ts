import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { BaseDatos } from './base-datos.js';

// Identidad de las personas (fase 1, bloque 6): verificación de los tokens de ID de Identity
// Platform (Firebase Authentication) y resolución de la persona en la base.
//
// Cloud Run: mientras el servicio sea privado, el token de Google que exige la capa IAM viaja en
// `X-Serverless-Authorization`. Cloud Run lo valida y lo retira antes de llegar aquí; esta capa
// NUNCA lee esa cabecera. El token de la persona va siempre en `Authorization: Bearer`. Un token de
// Google (de una cuenta de servicio) puesto por error en `Authorization` no se acepta: su emisor y
// su audiencia no son los de Identity Platform.

/** Claves públicas con las que Google firma los tokens de ID de Identity Platform. */
export const URL_JWKS_GOOGLE =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

const TOLERANCIA_RELOJ_SEGUNDOS = 5;
const LARGO_MAXIMO_SUB = 128;
// Proveedores de inicio de sesión admitidos (reclamación firebase.sign_in_provider): contraseña y
// Google. Quedan fuera `custom` (token personalizado: lo acuña quien pueda firmar como una cuenta de
// servicio), `anonymous`, `phone` y cualquier otro.
const PROVEEDORES_PERMITIDOS: ReadonlySet<string> = new Set(['password', 'google.com']);
const LARGO_MAXIMO_TOKEN = 4096;
// «Bearer» sin distinguir mayúsculas y un JWT compacto: tres segmentos base64url.
const CABECERA_BEARER = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*)$/i;

const TIPO_PROBLEMA = 'application/problem+json; charset=utf-8';

/** 401 uniforme y sin detalle: el cliente no aprende por qué se rechazó el token. */
function denegar(respuesta: FastifyReply): FastifyReply {
  return respuesta
    .code(401)
    .type(TIPO_PROBLEMA)
    .send({ type: 'about:blank', title: 'No autorizado', status: 401 });
}

export type ResultadoVerificacion =
  | {
      readonly ok: true;
      readonly sub: string;
      /**
       * Segundo factor con el que inició sesión (reclamación `firebase.sign_in_second_factor`:
       * `totp`, `phone`…); `null` o ausente si inició solo con el primer factor.
       */
      readonly segundoFactor?: string | null;
      /** Momento del inicio de sesión (`auth_time`), en segundos desde la época. */
      readonly authTime?: number | null;
    }
  | { readonly ok: false; readonly causa: string };

export interface VerificadorIdentidad {
  /** Nunca lanza: toda falla se devuelve como `{ ok: false, causa }` (la causa va al registro, no al cliente). */
  verificar(token: string): Promise<ResultadoVerificacion>;
}

export interface OpcionesVerificador {
  /** Identificador del proyecto de Identity Platform (`IDP_PROYECTO`). */
  readonly proyecto: string;
  /** Fuente de claves; en las pruebas se inyecta una local. Por defecto, el JWKS remoto de Google con caché. */
  readonly jwks?: JWTVerifyGetKey;
  /** Reloj inyectable para las pruebas. */
  readonly ahora?: () => Date;
}

export function crearVerificador(opciones: OpcionesVerificador): VerificadorIdentidad {
  const { proyecto } = opciones;
  const emisor = `https://securetoken.google.com/${proyecto}`;
  // createRemoteJWKSet guarda las claves en memoria (10 min) y solo vuelve a consultar ante un
  // `kid` desconocido, con un enfriamiento de 30 s; el tiempo de espera acota la llamada a Google.
  const jwks: JWTVerifyGetKey =
    opciones.jwks ?? createRemoteJWKSet(new URL(URL_JWKS_GOOGLE), { timeoutDuration: 3000 });
  const ahora = opciones.ahora ?? (() => new Date());

  return {
    async verificar(token) {
      try {
        const { payload } = await jwtVerify(token, jwks, {
          algorithms: ['RS256'],
          issuer: emisor,
          audience: proyecto,
          clockTolerance: TOLERANCIA_RELOJ_SEGUNDOS,
          currentDate: ahora(),
          requiredClaims: ['exp', 'iat', 'sub'],
        });
        // jose acepta que `aud` sea un arreglo que contenga el proyecto; aquí debe ser exactamente él.
        if (typeof payload.aud !== 'string' || payload.aud !== proyecto) {
          return { ok: false, causa: 'aud_invalido' };
        }
        const firebase: unknown = payload['firebase'];
        if (typeof firebase !== 'object' || firebase === null || Array.isArray(firebase)) {
          return { ok: false, causa: 'firebase_ausente' };
        }
        const {
          sign_in_provider: proveedor,
          tenant,
          sign_in_second_factor: factor,
        } = firebase as Record<string, unknown>;
        // La plataforma no usa multi-inquilino de Identity Platform: un token con `tenant` es de otro
        // espacio de identidades y no se acepta.
        if (tenant !== undefined) return { ok: false, causa: 'tenant_no_admitido' };
        if (typeof proveedor !== 'string' || !PROVEEDORES_PERMITIDOS.has(proveedor)) {
          return { ok: false, causa: 'proveedor_no_permitido' };
        }
        const ahoraSegundos = Math.floor(ahora().getTime() / 1000);
        const limite = ahoraSegundos + TOLERANCIA_RELOJ_SEGUNDOS;
        // jose no valida `iat` ni `auth_time`: un token «del futuro» es inválido.
        if (typeof payload.iat !== 'number' || payload.iat > limite) {
          return { ok: false, causa: 'iat_invalido' };
        }
        const authTime = payload['auth_time'];
        if (typeof authTime !== 'number' || authTime > limite) {
          return { ok: false, causa: 'auth_time_invalido' };
        }
        const sub = payload.sub;
        if (typeof sub !== 'string' || sub.length === 0 || sub.length > LARGO_MAXIMO_SUB) {
          return { ok: false, causa: 'sub_invalido' };
        }
        return {
          ok: true,
          sub,
          segundoFactor: typeof factor === 'string' ? factor : null,
          authTime,
        };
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

declare module 'fastify' {
  interface FastifyRequest {
    /** Persona autenticada (usuario.id); `null` en las rutas públicas. */
    usuarioId: string | null;
    /** UUID de `X-Empresa-Id` validado solo en formato; la membresía la valida `enTransaccionDeEmpresa`. `null` si la ruta no lo usa. */
    empresaSolicitada: string | null;
    /** Segundo factor del token (`totp`, `phone`…); `null` si no lo trae. Lo exigen las decisiones. */
    segundoFactor: string | null;
    /** Momento del inicio de sesión del token (`auth_time`, segundos); `null` en las rutas públicas. */
    authTime: number | null;
  }
  interface FastifyContextConfig {
    /** Rutas con `security: []` en api/openapi.yaml. Toda otra ruta exige token. */
    publica?: boolean;
  }
}

export interface OpcionesIdentidad {
  readonly verificador: VerificadorIdentidad;
  readonly baseDatos: Pick<BaseDatos, 'usuarioPorSub'>;
}

/**
 * Denegar por defecto: todo lo que no sea una ruta marcada `config: { publica: true }` (incluidas
 * las rutas inexistentes) exige `Authorization: Bearer <token de ID>` válido y de una persona
 * activa en la base. Responde 401 sin detalle; la causa queda en el registro, sin el token.
 */
export function registrarIdentidad(app: FastifyInstance, opciones: OpcionesIdentidad): void {
  const { verificador, baseDatos } = opciones;
  app.decorateRequest('usuarioId', null);
  app.decorateRequest('empresaSolicitada', null);
  app.decorateRequest('segundoFactor', null);
  app.decorateRequest('authTime', null);

  app.addHook('onRequest', async (solicitud, respuesta) => {
    if (solicitud.routeOptions.config.publica === true) return;

    const cabecera = solicitud.headers.authorization;
    const coincide =
      typeof cabecera === 'string' && cabecera.length <= LARGO_MAXIMO_TOKEN + 7
        ? CABECERA_BEARER.exec(cabecera)
        : null;
    if (!coincide?.[1]) {
      solicitud.log.warn(
        { causa: cabecera === undefined ? 'sin_cabecera' : 'cabecera_mal_formada' },
        'solicitud sin token válido',
      );
      return denegar(respuesta);
    }

    const resultado = await verificador.verificar(coincide[1]);
    if (!resultado.ok) {
      solicitud.log.warn({ causa: resultado.causa }, 'token rechazado');
      return denegar(respuesta);
    }

    let usuarioId: string | null;
    try {
      usuarioId = await baseDatos.usuarioPorSub(resultado.sub);
    } catch (error) {
      // Si la base no responde no se puede afirmar quién es: se niega, sin aceptar el token a ciegas.
      solicitud.log.error({ err: error }, 'no se pudo resolver la persona en la base');
      return denegar(respuesta);
    }
    if (usuarioId === null) {
      solicitud.log.warn({ causa: 'persona_inactiva_o_desconocida' }, 'token rechazado');
      return denegar(respuesta);
    }
    solicitud.usuarioId = usuarioId;
    solicitud.segundoFactor = resultado.segundoFactor ?? null;
    solicitud.authTime = resultado.authTime ?? null;
  });
}
