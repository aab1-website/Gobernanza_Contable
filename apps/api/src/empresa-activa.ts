import type { FastifyReply, FastifyRequest } from 'fastify';
import type { BaseDatos } from './base-datos.js';

// Empresa activa (fase 1, bloque 6). La persona indica la empresa en `X-Empresa-Id`; la API solo
// la acepta si la persona tiene una membresía activa en ella, y únicamente entonces las rutas
// fijan `app.empresa_id` (con `enTransaccion(solicitud.empresaId, solicitud.usuarioId, …)`).
// Las rutas de negocio de la fase 2 usan este gancho como `preHandler`.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIPO_PROBLEMA = 'application/problem+json; charset=utf-8';

export type ResultadoEmpresa =
  | { readonly ok: true; readonly empresaId: string }
  | { readonly ok: false; readonly estado: 400 | 403 };

/**
 * Valida la cabecera contra las membresías activas de la persona. La consulta corre con
 * `app.usuario_id` fijado y SIN empresa activa, de modo que la seguridad a nivel de fila solo
 * muestre las membresías de esa persona. Una empresa ajena o inexistente da 403 sin distinguirlas.
 */
export async function validarEmpresaActiva(
  baseDatos: Pick<BaseDatos, 'enTransaccion'>,
  usuarioId: string,
  cabecera: string | string[] | undefined,
): Promise<ResultadoEmpresa> {
  if (typeof cabecera !== 'string' || !UUID.test(cabecera)) return { ok: false, estado: 400 };
  const empresaId = cabecera.toLowerCase();
  const filas = await baseDatos.enTransaccion(null, usuarioId, async (cliente) => {
    const r = await cliente.query(
      'SELECT 1 FROM membresia WHERE empresa_id = $1 AND usuario_id = $2 AND activa',
      [empresaId, usuarioId],
    );
    return r.rowCount ?? 0;
  });
  return filas > 0 ? { ok: true, empresaId } : { ok: false, estado: 403 };
}

/** `preHandler` de Fastify: deja `solicitud.empresaId` validada o responde 400 o 403. */
export function exigirEmpresaActiva(baseDatos: Pick<BaseDatos, 'enTransaccion'>) {
  return async (solicitud: FastifyRequest, respuesta: FastifyReply): Promise<void> => {
    if (solicitud.usuarioId === null) {
      // No debería ocurrir: la identidad se exige antes. Se niega por seguridad.
      return respuesta
        .code(401)
        .type(TIPO_PROBLEMA)
        .send({ type: 'about:blank', title: 'No autorizado', status: 401 });
    }
    const resultado = await validarEmpresaActiva(
      baseDatos,
      solicitud.usuarioId,
      solicitud.headers['x-empresa-id'],
    );
    if (resultado.ok) {
      solicitud.empresaId = resultado.empresaId;
      return;
    }
    const titulo = resultado.estado === 403 ? 'Sin acceso a la empresa' : 'Solicitud inválida';
    return respuesta
      .code(resultado.estado)
      .type(TIPO_PROBLEMA)
      .send({ type: 'about:blank', title: titulo, status: resultado.estado });
  };
}
