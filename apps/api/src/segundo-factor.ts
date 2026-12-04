import type { FastifyRequest } from 'fastify';
import { ErrorHttp } from './errores-bd.js';

// Segundo factor reciente (decisiones D2 y D-e3): decidir y toda escritura de administración
// (diseño, matriz, roles, personas y parámetros) exigen haber iniciado sesión con TOTP hace 12
// horas o menos. Se comprueba antes de tocar la base.

export const MENSAJE_SIN_SEGUNDO_FACTOR = 'Se requiere verificación en dos pasos';
export const MENSAJE_SEGUNDO_FACTOR_ANTIGUO = 'Vuelva a verificar en dos pasos';
const MAXIMO_EDAD_SESION_SEGUNDOS = 12 * 3600;

/** 403 si la sesión no usó TOTP o su inicio (`auth_time`) tiene más de 12 horas. */
export function exigirSegundoFactorReciente(solicitud: FastifyRequest): void {
  if (solicitud.segundoFactor !== 'totp') {
    throw new ErrorHttp(403, 'Sin permiso', MENSAJE_SIN_SEGUNDO_FACTOR);
  }
  if (
    solicitud.authTime === null ||
    Date.now() / 1000 - solicitud.authTime > MAXIMO_EDAD_SESION_SEGUNDOS
  ) {
    throw new ErrorHttp(403, 'Sin permiso', MENSAJE_SEGUNDO_FACTOR_ANTIGUO);
  }
}
