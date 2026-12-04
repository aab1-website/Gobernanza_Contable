import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ErrorHttp } from '../errores-bd.js';

/** Persona y empresa de la solicitud; las dejan la identidad y `exigirEmpresaActiva`. */
export function contextoEmpresa(solicitud: FastifyRequest): {
  usuarioId: string;
  empresaId: string;
} {
  const { usuarioId, empresaSolicitada } = solicitud;
  if (usuarioId === null || empresaSolicitada === null) {
    throw new Error('identidad o empresa no resueltas');
  }
  return { usuarioId, empresaId: empresaSolicitada };
}

/** Valida una entrada en el borde; si no cumple, 422 con la lista de problemas (sin valores). */
export function validar<T extends z.ZodType>(esquema: T, entrada: unknown): z.output<T> {
  const r = esquema.safeParse(entrada);
  if (r.success) return r.data;
  const errores = r.error.issues.map((i) => {
    const ruta = i.path.join('.');
    return ruta === '' ? i.message : `${ruta}: ${i.message}`;
  });
  throw new ErrorHttp(422, 'Solicitud no válida', 'La solicitud no cumple el esquema.', errores);
}

// `guid` acepta cualquier UUID con forma válida (la variante estricta rechazaría ids de prueba). Se
// normaliza a minúsculas: las comparaciones de identidad (por ejemplo, «no es la propia persona»)
// no pueden depender de cómo escribió el UUID quien llama.
export const esquemaUuid = z.guid().transform((s) => s.toLowerCase());

/** Fecha `AAAA-MM-DD` válida con año de 1900 en adelante (PostgreSQL falla con años anteriores a 1 d. C.). */
export const esquemaFecha = z.iso
  .date()
  .refine((f) => Number(f.slice(0, 4)) >= 1900, { message: 'el año debe ser 1900 o posterior' });
