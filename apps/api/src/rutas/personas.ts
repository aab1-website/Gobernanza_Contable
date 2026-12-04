import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ROL_ADMINISTRADOR, exigirAdministrador, rolesVigentes } from '../autorizacion.js';
import type { BaseDatos, Transaccion } from '../base-datos.js';
import { NORMA_ACCESOS, registrarCambio } from '../bitacora-cambios.js';
import { ErrorHttp } from '../errores-bd.js';
import { exigirEmpresaActiva } from '../empresa-activa.js';
import { fechaHoyLaPaz } from '../fecha.js';
import { exigirSegundoFactorReciente } from '../segundo-factor.js';
import { contextoEmpresa, esquemaUuid, validar } from './comun.js';

// Personas de la empresa: sus roles y su membresía. Invitar personas sigue siendo por guion
// (D-e1): aquí solo se asignan y retiran roles y se activa o desactiva la membresía. Toda
// escritura exige el rol «Administrador de la empresa» y un segundo factor reciente (D-e3), y
// deja una acción de cambio en la cadena. Con la D-e2 nadie cambia sus propios roles ni su
// membresía.

const MENSAJE_PROPIO =
  'No puede cambiar sus propios roles ni su membresía; lo hace otro administrador.';
const MENSAJE_ULTIMO_ADMINISTRADOR = `La empresa debe conservar al menos una persona con el rol «${ROL_ADMINISTRADOR}».`;

const esquemaAsignacion = z.strictObject({ rolId: esquemaUuid });
const esquemaMembresia = z.strictObject({ activa: z.boolean() });

interface FilaPersona {
  usuarioId: string;
  nombre: string;
  activa: boolean;
  desde: string;
}
interface FilaAsignacion {
  usuarioId: string;
  rolId: string;
  rol: string;
  desde: string;
  hasta: string | null;
}

function aAsignacion(f: FilaAsignacion): Record<string, unknown> {
  return { rolId: f.rolId, rol: f.rol, desde: f.desde, hasta: f.hasta };
}

async function leerPersonas(
  cliente: Transaccion,
  hoy: string,
  usuarioId: string | null,
): Promise<Record<string, unknown>[]> {
  const personas = await cliente.query<FilaPersona>(
    `SELECT u.id AS "usuarioId", u.nombre, m.activa, m.desde::text AS desde
       FROM membresia m JOIN usuario u ON u.id = m.usuario_id
      WHERE m.empresa_id = empresa_actual() AND ($1::uuid IS NULL OR m.usuario_id = $1)
      ORDER BY u.nombre, u.id`,
    [usuarioId],
  );
  const roles = await cliente.query<FilaAsignacion>(
    `SELECT ur.usuario_id AS "usuarioId", ur.rol_id AS "rolId", r.nombre AS rol,
            ur.desde::text AS desde, ur.hasta::text AS hasta
       FROM usuario_rol ur JOIN rol r ON r.id = ur.rol_id AND r.empresa_id = ur.empresa_id
      WHERE ur.empresa_id = empresa_actual() AND ($1::uuid IS NULL OR ur.usuario_id = $1)
        AND (ur.hasta IS NULL OR ur.hasta > $2::date)
      ORDER BY r.nombre, ur.desde`,
    [usuarioId, hoy],
  );
  return personas.rows.map((p) => ({
    ...p,
    roles: roles.rows.filter((a) => a.usuarioId === p.usuarioId).map(aAsignacion),
  }));
}

/**
 * Serializa los cambios que pueden dejar a la empresa sin administrador y comprueba que quede al
 * menos una persona con el rol vigente y la membresía activa. Se llama DESPUÉS de aplicar el
 * cambio, dentro de la transacción: si falla, el 422 revierte todo.
 */
async function exigirConservarAdministrador(
  cliente: Transaccion,
  empresaId: string,
  hoy: string,
): Promise<void> {
  const r = await cliente.query<{ n: string }>(
    `SELECT count(DISTINCT ur.usuario_id)::text AS n
       FROM usuario_rol ur
       JOIN rol r ON r.id = ur.rol_id AND r.empresa_id = ur.empresa_id AND r.nombre = $2
       JOIN membresia m ON m.empresa_id = ur.empresa_id AND m.usuario_id = ur.usuario_id AND m.activa
       JOIN usuario u ON u.id = ur.usuario_id AND u.activo
      WHERE ur.empresa_id = $1 AND ur.desde <= $3::date AND (ur.hasta IS NULL OR ur.hasta > $3::date)`,
    [empresaId, ROL_ADMINISTRADOR, hoy],
  );
  if (Number(r.rows[0]?.n ?? '0') < 1) {
    throw new ErrorHttp(422, 'Solicitud no válida', MENSAJE_ULTIMO_ADMINISTRADOR);
  }
}

// Candado por empresa: dos retiros simultáneos de administradores se turnan y el segundo ve el
// resultado del primero (READ COMMITTED).
async function bloquearAdministradores(cliente: Transaccion, empresaId: string): Promise<void> {
  await cliente.query('SELECT pg_advisory_xact_lock(7307, hashtext($1::text))', [empresaId]);
}

// D-e2: nadie cambia sus propios roles ni su membresía. La comparación se hace en TypeScript (con
// el UUID ya normalizado) y otra vez en la base, contra la persona de la transacción.
async function exigirNoPropio(
  cliente: Transaccion,
  usuarioId: string,
  objetivo: string,
): Promise<void> {
  const r = await cliente.query<{ propio: boolean }>(
    'SELECT $1::uuid = usuario_actual() AS propio',
    [objetivo],
  );
  if (objetivo === usuarioId || r.rows[0]?.propio === true) {
    throw new ErrorHttp(422, 'Solicitud no válida', MENSAJE_PROPIO);
  }
}

function idDePersona(params: unknown): string {
  const r = esquemaUuid.safeParse((params as { usuarioId?: unknown }).usuarioId);
  if (!r.success) throw new ErrorHttp(404, 'No encontrado');
  return r.data;
}

export function registrarRutasPersonas(
  v1: FastifyInstance,
  { baseDatos }: { baseDatos: BaseDatos },
): void {
  v1.get('/personas', { preHandler: exigirEmpresaActiva }, async (solicitud) => {
    const { usuarioId, empresaId } = contextoEmpresa(solicitud);
    return baseDatos.enTransaccionDeEmpresa(empresaId, usuarioId, (cliente) =>
      leerPersonas(cliente, fechaHoyLaPaz(), null),
    );
  });

  v1.post(
    '/personas/:usuarioId/roles',
    { preHandler: exigirEmpresaActiva },
    async (solicitud, respuesta) => {
      exigirSegundoFactorReciente(solicitud);
      const { usuarioId, empresaId } = contextoEmpresa(solicitud);
      const hoy = fechaHoyLaPaz();
      const cuerpo = await baseDatos.enTransaccionDeEmpresa(
        empresaId,
        usuarioId,
        async (cliente) => {
          await bloquearAdministradores(cliente, empresaId);
          await exigirAdministrador(cliente, usuarioId, hoy);
          const objetivo = idDePersona(solicitud.params);
          const { rolId } = validar(esquemaAsignacion, solicitud.body);
          await exigirNoPropio(cliente, usuarioId, objetivo);
          const m = await cliente.query(
            `SELECT 1 FROM membresia WHERE empresa_id = empresa_actual() AND usuario_id = $1 AND activa`,
            [objetivo],
          );
          if (m.rowCount === 0) {
            throw new ErrorHttp(
              422,
              'Solicitud no válida',
              'La persona no es miembro activo de la empresa',
            );
          }
          const rol = await cliente.query<{ nombre: string }>(
            'SELECT nombre FROM rol WHERE id = $1 AND empresa_id = empresa_actual()',
            [rolId],
          );
          const nombreRol = rol.rows[0]?.nombre;
          if (nombreRol === undefined) {
            throw new ErrorHttp(422, 'Solicitud no válida', 'El rol no existe en la empresa');
          }
          const vigente = await cliente.query(
            `SELECT 1 FROM usuario_rol
              WHERE empresa_id = empresa_actual() AND usuario_id = $1 AND rol_id = $2
                AND (hasta IS NULL OR hasta > $3::date)`,
            [objetivo, rolId, hoy],
          );
          if ((vigente.rowCount ?? 0) > 0) {
            throw new ErrorHttp(
              422,
              'Solicitud no válida',
              `La persona ya tiene el rol «${nombreRol}» vigente`,
            );
          }
          // Si ese mismo día se retiró y se vuelve a dar, se reabre la fila (la clave primaria
          // incluye `desde`).
          await cliente.query(
            `INSERT INTO usuario_rol (empresa_id, usuario_id, rol_id, desde) VALUES ($1, $2, $3, $4::date)
             ON CONFLICT (usuario_id, rol_id, desde) DO UPDATE SET hasta = NULL`,
            [empresaId, objetivo, rolId, hoy],
          );
          await registrarCambio(cliente, empresaId, usuarioId, {
            objeto: 'usuario_rol',
            id: `${objetivo}/${rolId}`,
            resultado: 'Rol asignado',
            norma: NORMA_ACCESOS,
            antes: null,
            despues: { usuarioId: objetivo, rolId, rol: nombreRol, desde: hoy },
          });
          return { rolId, rol: nombreRol, desde: hoy, hasta: null };
        },
      );
      return respuesta.code(201).send(cuerpo);
    },
  );

  v1.delete(
    '/personas/:usuarioId/roles/:rolId',
    { preHandler: exigirEmpresaActiva },
    async (solicitud, respuesta) => {
      exigirSegundoFactorReciente(solicitud);
      const { usuarioId, empresaId } = contextoEmpresa(solicitud);
      const hoy = fechaHoyLaPaz();
      await baseDatos.enTransaccionDeEmpresa(empresaId, usuarioId, async (cliente) => {
        // El candado va antes de comprobar el rol: un administrador recién retirado por otra
        // solicitud no completa una escritura concurrente.
        await bloquearAdministradores(cliente, empresaId);
        await exigirAdministrador(cliente, usuarioId, hoy);
        const objetivo = idDePersona(solicitud.params);
        const rolParam = esquemaUuid.safeParse((solicitud.params as { rolId?: unknown }).rolId);
        if (!rolParam.success) throw new ErrorHttp(404, 'No encontrado');
        const rolId = rolParam.data;
        await exigirNoPropio(cliente, usuarioId, objetivo);
        const r = await cliente.query<{ rol: string }>(
          `UPDATE usuario_rol ur SET hasta = $3::date
            FROM rol ro
           WHERE ur.empresa_id = empresa_actual() AND ur.usuario_id = $1 AND ur.rol_id = $2
             AND ro.id = ur.rol_id AND ro.empresa_id = ur.empresa_id
             AND ur.desde <= $3::date AND (ur.hasta IS NULL OR ur.hasta > $3::date)
          RETURNING ro.nombre AS rol`,
          [objetivo, rolId, hoy],
        );
        const nombreRol = r.rows[0]?.rol;
        if (nombreRol === undefined) throw new ErrorHttp(404, 'No encontrado');
        if (nombreRol === ROL_ADMINISTRADOR) {
          await exigirConservarAdministrador(cliente, empresaId, hoy);
        }
        await registrarCambio(cliente, empresaId, usuarioId, {
          objeto: 'usuario_rol',
          id: `${objetivo}/${rolId}`,
          resultado: 'Rol retirado',
          norma: NORMA_ACCESOS,
          antes: { usuarioId: objetivo, rolId, rol: nombreRol },
          despues: { hasta: hoy },
        });
      });
      return respuesta.code(204).send();
    },
  );

  v1.patch('/personas/:usuarioId', { preHandler: exigirEmpresaActiva }, async (solicitud) => {
    exigirSegundoFactorReciente(solicitud);
    const { usuarioId, empresaId } = contextoEmpresa(solicitud);
    const hoy = fechaHoyLaPaz();
    return baseDatos.enTransaccionDeEmpresa(empresaId, usuarioId, async (cliente) => {
      await bloquearAdministradores(cliente, empresaId);
      await exigirAdministrador(cliente, usuarioId, hoy);
      const objetivo = idDePersona(solicitud.params);
      const { activa } = validar(esquemaMembresia, solicitud.body);
      await exigirNoPropio(cliente, usuarioId, objetivo);
      const actual = await cliente.query<{ activa: boolean }>(
        'SELECT activa FROM membresia WHERE empresa_id = empresa_actual() AND usuario_id = $1 FOR UPDATE',
        [objetivo],
      );
      const antes = actual.rows[0]?.activa;
      if (antes === undefined) throw new ErrorHttp(404, 'No encontrado');
      if (antes !== activa) {
        await cliente.query(
          'UPDATE membresia SET activa = $2 WHERE empresa_id = empresa_actual() AND usuario_id = $1',
          [objetivo, activa],
        );
        if (!activa) await exigirConservarAdministrador(cliente, empresaId, hoy);
        // Al activar, la acción deja ver los roles vigentes que la persona recupera (desactivar no
        // cierra roles: seguirían vigentes al reactivar).
        const recupera = activa ? await rolesVigentes(cliente, objetivo, hoy) : undefined;
        await registrarCambio(cliente, empresaId, usuarioId, {
          objeto: 'membresia',
          id: objetivo,
          resultado: activa ? 'Membresía activada' : 'Membresía desactivada',
          norma: NORMA_ACCESOS,
          antes: { activa: antes },
          despues: recupera === undefined ? { activa } : { activa, roles: recupera },
        });
      }
      const [persona] = await leerPersonas(cliente, hoy, objetivo);
      if (persona === undefined) throw new Error('la persona modificada no se pudo leer');
      return persona;
    });
  });
}
