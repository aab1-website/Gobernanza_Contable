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
