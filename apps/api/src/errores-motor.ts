import type { ErrorMotor } from '@gobernanza/motor';
import { ErrorHttp } from './errores-bd.js';

// Traducción de los errores del motor de flujos a respuestas HTTP (bloque 12): un estado que no
// corresponde (instancia terminada, paso ya resuelto, no bloqueada) es un conflicto (409); la
// persona sin el rol o que decide su propia operación no tiene permiso (403); lo demás es una
// solicitud que no se puede atender tal como llegó (422).

const CONFLICTO: ReadonlySet<ErrorMotor> = new Set([
  'estado_terminal',
  'paso_no_esperado',
  'instancia_no_bloqueada',
]);
const SIN_PERMISO: ReadonlySet<ErrorMotor> = new Set([
  'rol_no_autorizado',
  'segregacion_funciones',
]);

/** Estado HTTP de un error del motor. */
export function estadoDeErrorMotor(error: ErrorMotor): 403 | 409 | 422 {
  if (CONFLICTO.has(error)) return 409;
  if (SIN_PERMISO.has(error)) return 403;
  return 422;
}

/** Error de negocio listo para el manejador de errores. El mensaje del motor está escrito para la persona. */
export function traducirErrorMotor(error: ErrorMotor, mensaje: string): ErrorHttp {
  const estado = estadoDeErrorMotor(error);
  const titulo =
    estado === 409 ? 'Conflicto' : estado === 403 ? 'Sin permiso' : 'Solicitud no válida';
  return new ErrorHttp(estado, titulo, mensaje);
}
