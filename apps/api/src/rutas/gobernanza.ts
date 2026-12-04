import type { FastifyInstance } from 'fastify';
import { pasoAContrato } from '@gobernanza/paquete-bo';
import { z } from 'zod';
import { ROL_ADMINISTRADOR, exigirAdministrador, rolesVigentes } from '../autorizacion.js';
import type { BaseDatos, Transaccion } from '../base-datos.js';
import { NORMA_ACCESOS, registrarCambio } from '../bitacora-cambios.js';
import { ErrorHttp } from '../errores-bd.js';
import { exigirEmpresaActiva } from '../empresa-activa.js';
import { fechaHoyLaPaz } from '../fecha.js';
import { exigirSegundoFactorReciente } from '../segundo-factor.js';
import { contextoEmpresa, esquemaUuid, validar } from './comun.js';
import { filaAPasoDef, type FilaPaso } from './diseno.js';

// Gobernanza de la empresa (bloque 19): quién soy, controles obligatorios, roles, versiones
// publicadas de un flujo y la lista de cambios de gobernanza de la cadena. Leer lo puede toda
// persona con membresía activa; crear un rol exige el rol «Administrador de la empresa» y un
// segundo factor reciente (D-e3).

const esquemaRol = z.object({ nombre: z.string().trim().min(2).max(120) });
const esquemaCambios = z.object({
  cursor: z
    .string()
    .regex(/^[0-9]{1,15}$/, 'debe ser el cursor devuelto por la lista')
    .optional(),
  limite: z.coerce.number().int().min(1).max(50).default(20),
});

export function registrarRutasGobernanza(
  v1: FastifyInstance,
  { baseDatos }: { baseDatos: BaseDatos },
): void {
  v1.get('/yo', { preHandler: exigirEmpresaActiva }, async (solicitud) => {
    const { usuarioId, empresaId } = contextoEmpresa(solicitud);
    const hoy = fechaHoyLaPaz();
    return baseDatos.enTransaccionDeEmpresa(empresaId, usuarioId, async (cliente) => {
      const roles = await rolesVigentes(cliente, usuarioId, hoy);
      const u = await cliente.query<{ nombre: string }>(
        'SELECT nombre FROM usuario WHERE id = $1',
        [usuarioId],
      );
      return {
        usuarioId,
        nombre: u.rows[0]?.nombre ?? '',
        roles,
        esAdministrador: roles.includes(ROL_ADMINISTRADOR),
        segundoFactor: solicitud.segundoFactor,
      };
    });
  });

  v1.get('/controles', { preHandler: exigirEmpresaActiva }, async (solicitud) => {
    const { usuarioId, empresaId } = contextoEmpresa(solicitud);
    return baseDatos.enTransaccionDeEmpresa(empresaId, usuarioId, async (cliente) => {
      const r = await cliente.query(
        'SELECT codigo, descripcion, norma, severidad FROM control_obligatorio ORDER BY codigo',
      );
      return r.rows;
    });
  });

  v1.get('/roles', { preHandler: exigirEmpresaActiva }, async (solicitud) => {
    const { usuarioId, empresaId } = contextoEmpresa(solicitud);
    return baseDatos.enTransaccionDeEmpresa(empresaId, usuarioId, async (cliente) => {
      const r = await cliente.query<{ id: string; nombre: string }>(
        'SELECT id, nombre FROM rol WHERE empresa_id = empresa_actual() ORDER BY nombre, id',
      );
      return r.rows.map((f) => ({ ...f, reservado: f.nombre === ROL_ADMINISTRADOR }));
    });
  });

  v1.post('/roles', { preHandler: exigirEmpresaActiva }, async (solicitud, respuesta) => {
    exigirSegundoFactorReciente(solicitud);
    const { usuarioId, empresaId } = contextoEmpresa(solicitud);
    const hoy = fechaHoyLaPaz();
    const cuerpo = await baseDatos.enTransaccionDeEmpresa(empresaId, usuarioId, async (cliente) => {
      await exigirAdministrador(cliente, usuarioId, hoy);
      const { nombre } = validar(esquemaRol, solicitud.body);
      const r = await cliente.query<{ id: string }>(
        `INSERT INTO rol (empresa_id, nombre) VALUES ($1, $2)
         ON CONFLICT (empresa_id, nombre) DO NOTHING RETURNING id`,
        [empresaId, nombre],
      );
      const id = r.rows[0]?.id;
      if (id === undefined) {
        throw new ErrorHttp(
          422,
          'Solicitud no válida',
          `El rol «${nombre}» ya existe en la empresa`,
        );
      }
      await registrarCambio(cliente, empresaId, usuarioId, {
        objeto: 'rol',
        id,
        resultado: 'Rol creado',
        norma: NORMA_ACCESOS,
        antes: null,
        despues: { nombre },
      });
      return { id, nombre, reservado: nombre === ROL_ADMINISTRADOR };
    });
    return respuesta.code(201).send(cuerpo);
  });

  v1.get('/flujos/:flujoId/versiones', { preHandler: exigirEmpresaActiva }, async (solicitud) => {
    const { usuarioId, empresaId } = contextoEmpresa(solicitud);
    return baseDatos.enTransaccionDeEmpresa(empresaId, usuarioId, async (cliente) => {
      const flujoId = idDeFlujo(solicitud.params);
      await exigirFlujo(cliente, flujoId);
      const r = await cliente.query<{
        version: number;
        publicadaEn: string;
        publicadaPor: string | null;
      }>(
        `SELECT v.version::int AS version,
                  to_char(v.publicada_en AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "publicadaEn",
                  u.nombre AS "publicadaPor"
             FROM flujo_version v LEFT JOIN usuario u ON u.id = v.publicada_por
            WHERE v.flujo_id = $1 AND v.empresa_id = empresa_actual() AND v.publicada_en IS NOT NULL
            ORDER BY v.version`,
        [flujoId],
      );
      return r.rows;
    });
  });

  v1.get(
    '/flujos/:flujoId/versiones/:version',
    { preHandler: exigirEmpresaActiva },
    async (solicitud) => {
      const { usuarioId, empresaId } = contextoEmpresa(solicitud);
      return baseDatos.enTransaccionDeEmpresa(empresaId, usuarioId, async (cliente) => {
        const flujoId = idDeFlujo(solicitud.params);
        const numero = Number((solicitud.params as { version?: unknown }).version);
        if (!Number.isInteger(numero) || numero < 1 || numero > 1_000_000) {
          throw new ErrorHttp(404, 'No encontrado');
        }
        const v = await cliente.query<{ id: string; publicadaEn: string }>(
          `SELECT v.id,
                  to_char(v.publicada_en AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "publicadaEn"
             FROM flujo_version v
            WHERE v.flujo_id = $1 AND v.version = $2 AND v.empresa_id = empresa_actual()
              AND v.publicada_en IS NOT NULL`,
          [flujoId, numero],
        );
        const version = v.rows[0];
        if (version === undefined) throw new ErrorHttp(404, 'No encontrado');
        const p = await cliente.query<FilaPaso>(
          `SELECT p.orden, p.nombre, p.tipo, r.nombre AS rol, p.norma,
                  p.evidencia_exigida AS "evidenciaExigida", p.regla, p.modo,
                  p.autonomia_limite::text AS "autonomiaLimite", p.criterios, p.configuracion
             FROM paso p LEFT JOIN rol r ON r.id = p.rol_id AND r.empresa_id = p.empresa_id
            WHERE p.flujo_version_id = $1 AND p.empresa_id = empresa_actual() ORDER BY p.orden`,
          [version.id],
        );
        return {
          version: numero,
          publicadaEn: version.publicadaEn,
          pasos: p.rows.map((f) => pasoAContrato(filaAPasoDef(f))),
        };
      });
    },
  );

  // Cambios de gobernanza: las acciones sin instancia de la cadena (D-b), de la más reciente a la
  // más antigua. El cursor es la secuencia de la última acción devuelta.
  v1.get('/cambios', { preHandler: exigirEmpresaActiva }, async (solicitud) => {
    const { usuarioId, empresaId } = contextoEmpresa(solicitud);
    const { cursor, limite } = validar(esquemaCambios, solicitud.query);
    return baseDatos.enTransaccionDeEmpresa(empresaId, usuarioId, async (cliente) => {
      const r = await cliente.query<{
        secuencia: string;
        objeto: string;
        resultado: string;
        actor: string;
        creadoEn: string;
        datos: unknown;
      }>(
        `SELECT a.secuencia::text AS secuencia, a.datos ->> 'objeto' AS objeto, a.resultado,
                coalesce(u.nombre, CASE WHEN a.actor_tipo = 'sistema' THEN 'Sistema' ELSE 'Persona' END) AS actor,
                to_char(a.creado_en AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "creadoEn",
                a.datos
           FROM accion a LEFT JOIN usuario u ON u.id = a.usuario_id
          WHERE a.empresa_id = empresa_actual() AND a.instancia_id IS NULL
            AND ($1::bigint IS NULL OR a.secuencia < $1::bigint)
          ORDER BY a.secuencia DESC
          LIMIT $2`,
        [cursor ?? null, limite + 1],
      );
      const hayMas = r.rows.length > limite;
      const filas = r.rows.slice(0, limite);
      return {
        elementos: filas.map((f) => ({ ...f, secuencia: Number(f.secuencia) })),
        siguienteCursor: hayMas ? (filas[filas.length - 1]?.secuencia ?? null) : null,
      };
    });
  });
}

function idDeFlujo(params: unknown): string {
  const r = esquemaUuid.safeParse((params as { flujoId?: unknown }).flujoId);
  if (!r.success) throw new ErrorHttp(404, 'No encontrado');
  return r.data;
}

async function exigirFlujo(cliente: Transaccion, flujoId: string): Promise<void> {
  const r = await cliente.query(
    'SELECT 1 FROM flujo WHERE id = $1 AND empresa_id = empresa_actual()',
    [flujoId],
  );
  if ((r.rowCount ?? 0) === 0) throw new ErrorHttp(404, 'No encontrado');
}
