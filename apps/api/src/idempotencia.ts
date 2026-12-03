import { createHash } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import type { Transaccion } from './base-datos.js';
import { ErrorHttp } from './errores-bd.js';

// Cabecera `Idempotency-Key` opcional en las operaciones que crean recursos. La base guarda, por
// empresa y persona, la clave, la huella de la solicitud (operación, parámetros y cuerpo) y una
// referencia al recurso creado, nunca una copia de los datos. Repetir la clave con la misma
// solicitud devuelve el recurso leído de nuevo; con otra solicitud, 422.

const FORMATO_CLAVE = /^[A-Za-z0-9_-]{16,128}$/;

export interface Idempotencia {
  readonly clave: string;
  readonly operacion: string;
  readonly huella: string;
}

export interface ClaveGuardada {
  readonly estadoHttp: number;
  readonly recursoTipo: string | null;
  readonly recursoId: string | null;
}

/** JSON con las claves ordenadas: el mismo cuerpo con otro orden de claves da la misma huella. */
export function jsonCanonico(valor: unknown): string {
  if (Array.isArray(valor)) return `[${valor.map(jsonCanonico).join(',')}]`;
  if (typeof valor === 'object' && valor !== null) {
    const entradas = Object.entries(valor as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${jsonCanonico(v)}`);
    return `{${entradas.join(',')}}`;
  }
  return JSON.stringify(valor) ?? 'null';
}

/** Lee la cabecera. `null` si no viene; 422 si su formato no es válido. */
export function leerIdempotencia(
  solicitud: FastifyRequest,
  operacion: string,
  contenido: unknown,
): Idempotencia | null {
  const cabecera = solicitud.headers['idempotency-key'];
  if (cabecera === undefined) return null;
  if (typeof cabecera !== 'string' || !FORMATO_CLAVE.test(cabecera)) {
    throw new ErrorHttp(
      422,
      'Solicitud no válida',
      'Idempotency-Key debe tener de 16 a 128 caracteres: letras, números, guion y guion bajo.',
    );
  }
  const huella = createHash('sha256')
    .update(jsonCanonico([operacion, contenido]))
    .digest('hex');
  return { clave: cabecera, operacion, huella };
}

/** La clave ya usada por la persona en la empresa activa, o `null`; 422 si se usó con otra solicitud. */
export async function buscarClave(
  cliente: Transaccion,
  idempotencia: Idempotencia,
): Promise<ClaveGuardada | null> {
  // Candado de la transacción sobre (empresa, persona, clave): dos solicitudes simultáneas con la
  // misma clave se turnan, y la segunda ve la clave que confirmó la primera (READ COMMITTED) en vez
  // de chocar con la clave primaria. Se libera solo al terminar la transacción.
  await cliente.query(
    `SELECT pg_advisory_xact_lock(
       hashtextextended(empresa_actual()::text || ':' || usuario_actual()::text || ':' || $1::text, 7306))`,
    [idempotencia.clave],
  );
  const r = await cliente.query<{
    operacion: string;
    huella: string;
    estadoHttp: number;
    recursoTipo: string | null;
    recursoId: string | null;
  }>(
    `SELECT operacion, huella_solicitud AS huella, estado_http AS "estadoHttp",
            recurso_tipo AS "recursoTipo", recurso_id AS "recursoId"
       FROM clave_idempotencia
      WHERE empresa_id = empresa_actual() AND usuario_id = usuario_actual() AND clave = $1`,
    [idempotencia.clave],
  );
  const fila = r.rows[0];
  if (fila === undefined) return null;
  if (fila.operacion !== idempotencia.operacion || fila.huella !== idempotencia.huella) {
    throw new ErrorHttp(
      422,
      'Solicitud no válida',
      'La clave de idempotencia ya se usó con otra solicitud.',
    );
  }
  return { estadoHttp: fila.estadoHttp, recursoTipo: fila.recursoTipo, recursoId: fila.recursoId };
}

/** Guarda la clave en la misma transacción que crea el recurso. */
export async function guardarClave(
  cliente: Transaccion,
  empresaId: string,
  usuarioId: string,
  idempotencia: Idempotencia,
  estadoHttp: number,
  recursoTipo: string,
  recursoId: string,
): Promise<void> {
  await cliente.query(
    `INSERT INTO clave_idempotencia
       (empresa_id, usuario_id, clave, operacion, huella_solicitud, estado_http, recurso_tipo, recurso_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      empresaId,
      usuarioId,
      idempotencia.clave,
      idempotencia.operacion,
      idempotencia.huella,
      estadoHttp,
      recursoTipo,
      recursoId,
    ],
  );
}
