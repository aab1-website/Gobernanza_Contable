import type { FastifyReply, FastifyRequest } from 'fastify';

// Empresa activa. La persona indica la empresa en `X-Empresa-Id`. Este gancho solo valida el
// FORMATO de la cabecera (400) y deja `solicitud.empresaSolicitada`; la pertenencia (membresía activa) se
// valida en la MISMA transacción de la ruta con `baseDatos.enTransaccionDeEmpresa(
// solicitud.empresaSolicitada, solicitud.usuarioId, …)`, que lanza `SinAccesoEmpresa` (403 en app.ts).
// Las rutas de negocio de la fase 2 usan este gancho como `preHandler`.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIPO_PROBLEMA = 'application/problem+json; charset=utf-8';

/** `preHandler` de Fastify: deja `solicitud.empresaSolicitada` con el UUID de la cabecera o responde 400. */
export async function exigirEmpresaActiva(
  solicitud: FastifyRequest,
  respuesta: FastifyReply,
): Promise<void> {
  if (solicitud.usuarioId === null) {
    // No debería ocurrir: la identidad se exige antes. Se niega por seguridad.
    return respuesta
      .code(401)
      .type(TIPO_PROBLEMA)
      .send({ type: 'about:blank', title: 'No autorizado', status: 401 });
  }
  const cabecera = solicitud.headers['x-empresa-id'];
  if (typeof cabecera !== 'string' || !UUID.test(cabecera)) {
    return respuesta
      .code(400)
      .type(TIPO_PROBLEMA)
      .send({ type: 'about:blank', title: 'Solicitud inválida', status: 400 });
  }
  solicitud.empresaSolicitada = cabecera.toLowerCase();
}
