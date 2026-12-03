import type { FastifyInstance } from 'fastify';
import type { BaseDatos } from '../base-datos.js';
import { exigirEmpresaActiva } from '../empresa-activa.js';
import { contextoEmpresa } from './comun.js';

// Verificación de la bitácora encadenada de la empresa activa. La puede pedir cualquier miembro
// activo: la lectura de `accion` ya está acotada a su empresa por la seguridad a nivel de fila y la
// función recorre solo la cadena de esa empresa. No escribe nada (la función es STABLE); se pide con
// POST porque recalcula todas las huellas y el contrato la modela como una verificación.

interface FilaVerificacion {
  integra: boolean;
  acciones: string;
  primeraAlterada: string | null;
}

export function registrarRutasIntegridad(v1: FastifyInstance, baseDatos: BaseDatos): void {
  // La ruta no lleva cuerpo, pero un cliente puede enviarla con `Content-Type: application/json` y
  // sin cuerpo, y Fastify lo rechazaría con 400. Un contexto propio acepta el cuerpo vacío; un cuerpo
  // con contenido se interpreta como JSON igual que en el resto (y uno inválido sigue dando 400).
  // El contexto hereda los ganchos de identidad del padre.
  void v1.register(async (ruta) => {
    ruta.addContentTypeParser(
      'application/json',
      { parseAs: 'string' },
      (_solicitud, cuerpo, hecho) => {
        if (cuerpo === '') {
          hecho(null, undefined);
          return;
        }
        try {
          hecho(null, JSON.parse(cuerpo as string));
        } catch {
          const error = new Error('El cuerpo no es un JSON válido') as Error & {
            statusCode: number;
          };
          error.statusCode = 400;
          hecho(error, undefined);
        }
      },
    );
    registrarVerificacion(ruta, baseDatos);
  });
}

function registrarVerificacion(v1: FastifyInstance, baseDatos: BaseDatos): void {
  v1.post(
    '/integridad/verificaciones',
    {
      preHandler: exigirEmpresaActiva,
      schema: {
        response: {
          200: {
            type: 'object',
            properties: {
              integra: { type: 'boolean' },
              acciones: { type: 'integer' },
              primeraAlterada: { type: ['integer', 'null'] },
            },
            required: ['integra', 'acciones', 'primeraAlterada'],
          },
        },
      },
    },
    async (solicitud) => {
      const { usuarioId, empresaId } = contextoEmpresa(solicitud);
      return baseDatos.enTransaccionDeEmpresa(empresaId, usuarioId, async (cliente) => {
        // `bigint` llega como texto; los conteos de una empresa caben en un entero seguro.
        const r = await cliente.query<FilaVerificacion>(
          `SELECT integra, acciones::text AS acciones, primera_alterada::text AS "primeraAlterada"
             FROM verificar_cadena()`,
        );
        const fila = r.rows[0];
        if (fila === undefined) throw new Error('verificar_cadena no devolvió una fila');
        return {
          integra: fila.integra,
          acciones: Number(fila.acciones),
          primeraAlterada: fila.primeraAlterada === null ? null : Number(fila.primeraAlterada),
        };
      });
    },
  );
}
