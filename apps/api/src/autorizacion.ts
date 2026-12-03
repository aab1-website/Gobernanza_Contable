import type { Transaccion } from './base-datos.js';
import { ErrorHttp } from './errores-bd.js';

/** Rol reservado que puede diseñar flujos y fijar parámetros de la empresa (decisión D9). */
export const ROL_ADMINISTRADOR = 'Administrador de la empresa';

/**
 * Nombres de los roles de la persona en la empresa activa con vigencia en `fecha` (`AAAA-MM-DD`):
 * `desde <= fecha` y `hasta` vacío o posterior. Corre dentro de la transacción de la ruta, con la
 * empresa ya fijada; la seguridad a nivel de fila y el filtro explícito repiten el aislamiento.
 */
export async function rolesVigentes(
  cliente: Transaccion,
  usuarioId: string,
  fecha: string,
): Promise<string[]> {
  const r = await cliente.query<{ nombre: string }>(
    `SELECT DISTINCT r.nombre
       FROM usuario_rol ur
       JOIN rol r ON r.id = ur.rol_id AND r.empresa_id = ur.empresa_id
      WHERE ur.usuario_id = $1 AND ur.empresa_id = empresa_actual()
        AND ur.desde <= $2::date AND (ur.hasta IS NULL OR ur.hasta > $2::date)
      ORDER BY r.nombre`,
    [usuarioId, fecha],
  );
  return r.rows.map((f) => f.nombre);
}

/** 403 si la persona no tiene hoy (La Paz) el rol «Administrador de la empresa». */
export async function exigirAdministrador(
  cliente: Transaccion,
  usuarioId: string,
  fecha: string,
): Promise<void> {
  const roles = await rolesVigentes(cliente, usuarioId, fecha);
  if (!roles.includes(ROL_ADMINISTRADOR)) {
    throw new ErrorHttp(403, 'Sin permiso', `Se requiere el rol «${ROL_ADMINISTRADOR}».`);
  }
}
