import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { exigirAdministrador } from '../autorizacion.js';
import type { BaseDatos, Transaccion } from '../base-datos.js';
import { NORMA_MATRIZ, registrarCambio } from '../bitacora-cambios.js';
import { bsACentavos, centavosABsTexto } from '../dinero.js';
import { ErrorHttp } from '../errores-bd.js';
import { exigirEmpresaActiva } from '../empresa-activa.js';
import { fechaHoyLaPaz } from '../fecha.js';
import { exigirSegundoFactorReciente } from '../segundo-factor.js';
import { contextoEmpresa, validar } from './comun.js';

// Matriz de autoridad: tramos de importe por familia y rol. Leer lo vigente hoy puede toda
// persona con membresía; cambiarla exige el rol «Administrador de la empresa» y un segundo factor
// reciente. Nunca se borran filas: un cambio cierra los tramos vigentes con `vigente_hasta` de
// hoy y abre los nuevos desde hoy, de modo que lo anterior queda como historia. Los tramos de una
// misma familia no pueden superponerse (lo valida la API y, como respaldo, el disparador de la
// base).

const importe = z.number().refine(
  (n) => {
    try {
      bsACentavos(n);
      return true;
    } catch {
      return false;
    }
  },
  { message: 'debe ser un importe en Bs no negativo con hasta 2 decimales' },
);

const esquemaTramo = z
  .strictObject({
    desde: importe,
    hasta: importe.nullable(),
    rol: z.string().trim().min(1).max(120),
  })
  .refine((t) => t.hasta === null || t.hasta > t.desde, {
    message: 'hasta debe ser mayor que desde',
    path: ['hasta'],
  });
const esquemaCuerpo = z.strictObject({ tramos: z.array(esquemaTramo).min(1).max(50) });
const esquemaFamilia = z.enum(['costo', 'ingreso']);

interface FilaTramo {
  id: string;
  familia: 'costo' | 'ingreso';
  desde: string;
  hasta: string | null;
  rol: string;
  vigenteDesde: string;
}

function aTramo(f: FilaTramo): Record<string, unknown> {
  return {
    id: f.id,
    familia: f.familia,
    desde: Number(f.desde),
    hasta: f.hasta === null ? null : Number(f.hasta),
    rol: f.rol,
    vigenteDesde: f.vigenteDesde,
  };
}

async function leerVigentes(
  cliente: Transaccion,
  hoy: string,
  familia: string | null,
): Promise<FilaTramo[]> {
  const r = await cliente.query<FilaTramo>(
    `SELECT ra.id, ra.familia, ra.desde::text AS desde, ra.hasta::text AS hasta, ro.nombre AS rol,
            ra.vigente_desde::text AS "vigenteDesde"
       FROM regla_autoridad ra JOIN rol ro ON ro.id = ra.rol_id AND ro.empresa_id = ra.empresa_id
      WHERE ra.empresa_id = empresa_actual() AND ($2::text IS NULL OR ra.familia::text = $2)
        AND ra.vigente_desde <= $1::date AND (ra.vigente_hasta IS NULL OR ra.vigente_hasta > $1::date)
      ORDER BY ra.familia, ra.desde, ra.id`,
    [hoy, familia],
  );
  return r.rows;
}

const texto = (centavos: number | null): string =>
  centavos === null ? 'sin límite' : centavosABsTexto(centavos);

interface TramoCentavos {
  desde: number;
  hasta: number | null;
}

const INFINITO = Number.POSITIVE_INFINITY;

/** Un error por cada par de tramos que se superponen: `[desde, hasta)` con `hasta` vacío = sin límite. */
function erroresDeSuperposicion(tramos: readonly TramoCentavos[]): string[] {
  const errores: string[] = [];
  for (let i = 0; i < tramos.length; i++) {
    for (let j = i + 1; j < tramos.length; j++) {
      const a = tramos[i];
      const b = tramos[j];
      if (a === undefined || b === undefined) continue;
      if (a.desde < (b.hasta ?? INFINITO) && b.desde < (a.hasta ?? INFINITO)) {
        errores.push(
          `El tramo de Bs ${texto(a.desde)} a ${texto(a.hasta)} se superpone con el de Bs ${texto(b.desde)} a ${texto(b.hasta)}`,
        );
      }
    }
  }
  return errores;
}

/** Vacíos de `[0, ∞)` entre los tramos (ya sin superposición). */
function avisosDeVacios(tramos: readonly TramoCentavos[]): string[] {
  const ordenados = [...tramos].sort((a, b) => a.desde - b.desde);
  const avisos: string[] = [];
  const consecuencia = 'las instancias de ese importe se bloquearán hasta que exista (decisión 8).';
  let cursor: number | null = 0;
  for (const t of ordenados) {
    if (cursor === null) break;
    if (t.desde > cursor) {
      avisos.push(
        `Entre Bs ${centavosABsTexto(cursor)} y Bs ${centavosABsTexto(t.desde)} no hay regla: ${consecuencia}`,
      );
    }
    cursor = t.hasta === null ? null : Math.max(cursor, t.hasta);
  }
  if (cursor !== null) {
    avisos.push(`Desde Bs ${centavosABsTexto(cursor)} en adelante no hay regla: ${consecuencia}`);
  }
  return avisos;
}

export function registrarRutasMatriz(
  v1: FastifyInstance,
  { baseDatos }: { baseDatos: BaseDatos },
): void {
  v1.get('/matriz', { preHandler: exigirEmpresaActiva }, async (solicitud) => {
    const { usuarioId, empresaId } = contextoEmpresa(solicitud);
    return baseDatos.enTransaccionDeEmpresa(empresaId, usuarioId, async (cliente) =>
      (await leerVigentes(cliente, fechaHoyLaPaz(), null)).map(aTramo),
    );
  });

  v1.put('/matriz/:familia', { preHandler: exigirEmpresaActiva }, async (solicitud) => {
    exigirSegundoFactorReciente(solicitud);
    const { usuarioId, empresaId } = contextoEmpresa(solicitud);
    const hoy = fechaHoyLaPaz();
    return baseDatos.enTransaccionDeEmpresa(empresaId, usuarioId, async (cliente) => {
      await exigirAdministrador(cliente, usuarioId, hoy);
      const f = esquemaFamilia.safeParse((solicitud.params as { familia?: unknown }).familia);
      if (!f.success) throw new ErrorHttp(404, 'No encontrado');
      const familia = f.data;
      const { tramos } = validar(esquemaCuerpo, solicitud.body);

      const nombres = [...new Set(tramos.map((t) => t.rol))];
      const roles = await cliente.query<{ id: string; nombre: string }>(
        'SELECT id, nombre FROM rol WHERE empresa_id = empresa_actual() AND nombre = ANY($1::text[])',
        [nombres],
      );
      const idRol = new Map(roles.rows.map((r) => [r.nombre, r.id]));
      const faltantes = nombres
        .filter((n) => !idRol.has(n))
        .map((n) => `El rol «${n}» no existe en la empresa`);
      if (faltantes.length > 0) {
        throw new ErrorHttp(422, 'Solicitud no válida', faltantes[0], faltantes);
      }

      const enCentavos = tramos.map((t) => ({
        desde: bsACentavos(t.desde),
        hasta: t.hasta === null ? null : bsACentavos(t.hasta),
      }));
      const superpuestos = erroresDeSuperposicion(enCentavos);
      if (superpuestos.length > 0) {
        throw new ErrorHttp(
          422,
          'Solicitud no válida',
          'Los tramos de la matriz se superponen.',
          superpuestos,
        );
      }

      // Misma clave que el disparador de la base: dos PUT válidos simultáneos se turnan y el
      // segundo lee la matriz que dejó el primero, en vez de chocar con un 422 confuso.
      await cliente.query('SELECT pg_advisory_xact_lock(7306, hashtext($1::text || $2::text))', [
        empresaId,
        `:${familia}`,
      ]);
      const antes = await leerVigentes(cliente, hoy, familia);
      // Se cierran los tramos vigentes y se abren los nuevos desde hoy; nada se borra. Un tramo
      // que empezaba hoy queda con vigencia vacía (`vigente_hasta = vigente_desde`).
      await cliente.query(
        `UPDATE regla_autoridad SET vigente_hasta = GREATEST(vigente_desde, $2::date)
          WHERE empresa_id = empresa_actual() AND familia = $1::familia_flujo
            AND (vigente_hasta IS NULL OR vigente_hasta > $2::date)`,
        [familia, hoy],
      );
      for (const t of tramos) {
        await cliente.query(
          `INSERT INTO regla_autoridad (empresa_id, familia, desde, hasta, rol_id, vigente_desde)
           VALUES ($1, $2::familia_flujo, $3::numeric, $4::numeric, $5, $6::date)`,
          [
            empresaId,
            familia,
            centavosABsTexto(bsACentavos(t.desde)),
            t.hasta === null ? null : centavosABsTexto(bsACentavos(t.hasta)),
            idRol.get(t.rol),
            hoy,
          ],
        );
      }
      const despues = await leerVigentes(cliente, hoy, familia);
      await registrarCambio(cliente, empresaId, usuarioId, {
        objeto: 'regla_autoridad',
        id: familia,
        resultado: 'Matriz de autoridad cambiada',
        norma: NORMA_MATRIZ,
        antes: antes.map(aTramo),
        despues: despues.map(aTramo),
      });
      return {
        tramos: despues.map(aTramo),
        avisos: avisosDeVacios(enCentavos),
      };
    });
  });
}
