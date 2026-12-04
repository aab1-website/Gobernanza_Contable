import { createHash } from 'node:crypto';
import type { Transaccion } from './base-datos.js';
import { jsonCanonico } from './idempotencia.js';

// Cambios de gobernanza en la misma cadena de la bitácora (decisión D-b): una acción sin instancia
// (`instancia_id` nulo, migración 0005) que nombra el objeto en `datos.objeto`. La secuencia y las
// huellas las asigna el disparador `accion_encadenar`. Se registra EN LA MISMA transacción de la
// escritura: si ésta se revierte (por ejemplo, un 422), la acción también.

export type ObjetoCambio =
  | 'flujo'
  | 'flujo_version'
  | 'rol'
  | 'usuario_rol'
  | 'membresia'
  | 'regla_autoridad'
  | 'parametro_empresa';

export interface Cambio {
  readonly objeto: ObjetoCambio;
  readonly id: string;
  readonly resultado: string;
  readonly norma: string;
  readonly antes: unknown;
  readonly despues: unknown;
}

export const NORMA_DISENO = 'ISO/IEC 27001:2022, A.8.15';
export const NORMA_ACCESOS = 'ISO/IEC 27001:2022, A.5.18';
export const NORMA_MATRIZ = 'ISO 37001:2025, 5.3.3';
export const NORMA_PARAMETROS = 'ISO 37301:2021, 8.2';

export const ROL_REGISTRO_CAMBIOS = 'Administrador de la empresa';

/** SHA-256 hexadecimal del JSON canónico de `valor` (ancla un diseño publicado a la cadena). */
export function huellaDe(valor: unknown): string {
  return createHash('sha256').update(jsonCanonico(valor), 'utf8').digest('hex');
}

export async function registrarCambio(
  cliente: Transaccion,
  empresaId: string,
  usuarioId: string,
  c: Cambio,
): Promise<void> {
  // `secuencia`, `huella_previa` y `huella` son obligatorias en la tabla pero las reemplaza el
  // disparador; lo que se envíe se ignora.
  await cliente.query(
    `INSERT INTO accion (empresa_id, secuencia, instancia_id, paso_id, paso_nombre, actor_tipo,
                         usuario_id, rol_nombre, resultado, fundamento, norma, datos,
                         huella_previa, huella)
     VALUES ($1, 0, NULL, NULL, 'Cambio de gobernanza', 'persona', $2, $3, $4, NULL, $5, $6::jsonb,
             repeat('0', 64), repeat('0', 64))`,
    [
      empresaId,
      usuarioId,
      ROL_REGISTRO_CAMBIOS,
      c.resultado,
      c.norma,
      JSON.stringify({
        objeto: c.objeto,
        id: c.id,
        antes: c.antes ?? null,
        despues: c.despues ?? null,
      }),
    ],
  );
}
