import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { validarFlujo, type CodigoControl, type FlujoDef, type PasoDef } from '@gobernanza/motor';
import { pasoAContrato } from '@gobernanza/paquete-bo';
import { exigirAdministrador } from '../autorizacion.js';
import { NORMA_DISENO, huellaDe, registrarCambio } from '../bitacora-cambios.js';
import { exigirSegundoFactorReciente } from '../segundo-factor.js';
import type { BaseDatos, Transaccion } from '../base-datos.js';
import { bsACentavos, centavosABsTexto } from '../dinero.js';
import { ErrorHttp } from '../errores-bd.js';
import { exigirEmpresaActiva } from '../empresa-activa.js';
import { fechaHoyLaPaz } from '../fecha.js';
import { buscarClave, guardarClave, leerIdempotencia } from '../idempotencia.js';
import { contextoEmpresa, esquemaUuid, validar } from './comun.js';

// Diseño de flujos: listar, crear en borrador y publicar versiones. Crear y publicar exigen el rol
// «Administrador de la empresa». Una versión publicada es inmutable (la base lo impone): publicar
// es crear la versión max+1 con sus pasos y marcarla publicada en la misma transacción.

const esquemaFlujo = z.object({
  nombre: z.string().trim().min(3).max(120),
  familia: z.enum(['costo', 'ingreso']),
  tratamientoFiscal: z.enum(['iva', 'sin_iva']),
  codigoApqc: z.string().trim().min(1).max(30).optional(),
});

const texto = (max: number) => z.string().trim().min(1).max(max);

const esquemaPaso = z.object({
  nombre: texto(200),
  tipo: z.enum(['manual', 'automatico', 'decision', 'registro']),
  rol: texto(120).optional(),
  norma: z.string().trim().max(300).optional(),
  evidenciaExigida: texto(300).optional(),
  regla: z
    .enum(['presupuesto', 'contraparte', 'documento', 'expediente', 'bancarizacion', 'impuestos'])
    .optional(),
  modo: z.enum(['matriz', 'humano', 'agente']).optional(),
  // Bs, no negativo, hasta 2 decimales; se convierte a centavos sin coma flotante.
  autonomiaLimite: z
    .number()
    .refine(
      (n) => {
        try {
          bsACentavos(n);
          return true;
        } catch {
          return false;
        }
      },
      { message: 'debe ser un importe en Bs no negativo con hasta 2 decimales' },
    )
    .optional(),
  criterios: texto(1000).optional(),
  configuracion: z
    .strictObject({
      concepto: texto(200).optional(),
      debe: texto(120).optional(),
      haber: texto(120).optional(),
      pago: z.boolean().optional(),
      autonomia: z.enum(['recomienda', 'decide']).optional(),
    })
    .optional(),
});

const esquemaVersion = z.object({ pasos: z.array(esquemaPaso).min(2).max(100) });
type PasoEntrada = z.output<typeof esquemaPaso>;

interface FilaFlujo {
  id: string;
  nombre: string;
  familia: 'costo' | 'ingreso';
  tratamientoFiscal: 'iva' | 'sin_iva';
  codigoApqc: string | null;
  versionVigente: number | null;
}

const SQL_FLUJOS = `
  SELECT f.id, f.nombre, f.familia, f.tratamiento_fiscal AS "tratamientoFiscal",
         f.codigo_apqc AS "codigoApqc",
         (SELECT max(v.version) FROM flujo_version v
           WHERE v.flujo_id = f.id AND v.empresa_id = empresa_actual()
              AND v.publicada_en IS NOT NULL)::int AS "versionVigente"
    FROM flujo f
   WHERE f.empresa_id = empresa_actual() AND ($1::uuid IS NULL OR f.id = $1)
   ORDER BY f.nombre, f.id`;

function aFlujo(f: FilaFlujo): Record<string, unknown> {
  const salida: Record<string, unknown> = {
    id: f.id,
    nombre: f.nombre,
    familia: f.familia,
    tratamientoFiscal: f.tratamientoFiscal,
    versionVigente: f.versionVigente,
  };
  if (f.codigoApqc !== null) salida.codigoApqc = f.codigoApqc;
  return salida;
}

async function leerFlujos(cliente: Transaccion, id: string | null): Promise<FilaFlujo[]> {
  return (await cliente.query<FilaFlujo>(SQL_FLUJOS, [id])).rows;
}

async function severidades(cliente: Transaccion): Promise<Map<CodigoControl, 'error' | 'aviso'>> {
  const r = await cliente.query<{ codigo: CodigoControl; severidad: 'error' | 'aviso' }>(
    'SELECT codigo, severidad FROM control_obligatorio',
  );
  return new Map(r.rows.map((f) => [f.codigo, f.severidad]));
}

function aPasoDef(p: PasoEntrada, orden: number): PasoDef {
  const c = p.configuracion ?? {};
  const configuracion: PasoDef['configuracion'] = {};
  if (c.concepto !== undefined) configuracion.concepto = c.concepto;
  if (c.debe !== undefined) configuracion.debe = c.debe;
  if (c.haber !== undefined) configuracion.haber = c.haber;
  if (c.pago !== undefined) configuracion.pago = c.pago;
  return {
    orden,
    nombre: p.nombre,
    tipo: p.tipo,
    rol: p.rol ?? null,
    norma: p.norma ?? '',
    evidenciaExigida: p.evidenciaExigida ?? null,
    regla: p.regla ?? null,
    modo: p.modo ?? null,
    autonomia: c.autonomia ?? null,
    autonomiaLimite: p.autonomiaLimite === undefined ? null : bsACentavos(p.autonomiaLimite),
    criterios: p.criterios ?? null,
    configuracion,
  };
}

export interface FilaPaso {
  orden: number;
  nombre: string;
  tipo: PasoDef['tipo'];
  rol: string | null;
  norma: string | null;
  evidenciaExigida: string | null;
  regla: PasoDef['regla'];
  modo: PasoDef['modo'];
  autonomiaLimite: string | null;
  criterios: string | null;
  configuracion: Record<string, unknown>;
}

export function filaAPasoDef(f: FilaPaso): PasoDef {
  const { autonomia, concepto, debe, haber, pago } = f.configuracion as {
    autonomia?: PasoDef['autonomia'];
    concepto?: string;
    debe?: string;
    haber?: string;
    pago?: boolean;
  };
  const configuracion: PasoDef['configuracion'] = {};
  if (concepto !== undefined) configuracion.concepto = concepto;
  if (debe !== undefined) configuracion.debe = debe;
  if (haber !== undefined) configuracion.haber = haber;
  if (pago !== undefined) configuracion.pago = pago;
  return {
    orden: f.orden,
    nombre: f.nombre,
    tipo: f.tipo,
    rol: f.rol,
    norma: f.norma ?? '',
    evidenciaExigida: f.evidenciaExigida,
    regla: f.regla,
    modo: f.modo,
    autonomia: autonomia ?? null,
    autonomiaLimite: f.autonomiaLimite === null ? null : bsACentavos(f.autonomiaLimite),
    criterios: f.criterios,
    configuracion,
  };
}

/** Resultado de validar un diseño: los errores impiden publicar; los avisos se informan. */
function separar(flujo: FlujoDef, mapa: Map<CodigoControl, 'error' | 'aviso'>) {
  const hallazgos = validarFlujo(flujo, mapa);
  return {
    errores: hallazgos.filter((h) => h.severidad === 'error').map((h) => h.mensaje),
    avisos: hallazgos.filter((h) => h.severidad === 'aviso').map((h) => h.mensaje),
  };
}

export function registrarRutasDiseno(
  v1: FastifyInstance,
  { baseDatos }: { baseDatos: BaseDatos },
): void {
  v1.get('/flujos', { preHandler: exigirEmpresaActiva }, async (solicitud) => {
    const { usuarioId, empresaId } = contextoEmpresa(solicitud);
    return baseDatos.enTransaccionDeEmpresa(empresaId, usuarioId, async (cliente) =>
      (await leerFlujos(cliente, null)).map(aFlujo),
    );
  });

  v1.post('/flujos', { preHandler: exigirEmpresaActiva }, async (solicitud, respuesta) => {
    exigirSegundoFactorReciente(solicitud);
    const { usuarioId, empresaId } = contextoEmpresa(solicitud);
    const hoy = fechaHoyLaPaz();
    const cuerpo = await baseDatos.enTransaccionDeEmpresa(empresaId, usuarioId, async (cliente) => {
      await exigirAdministrador(cliente, usuarioId, hoy);
      const entrada = validar(esquemaFlujo, solicitud.body);
      const idem = leerIdempotencia(solicitud, 'crearFlujo', entrada);
      if (idem !== null) {
        const previa = await buscarClave(cliente, idem);
        if (previa?.recursoId != null) {
          const [flujo] = await leerFlujos(cliente, previa.recursoId);
          if (flujo !== undefined) return aFlujo(flujo);
        }
      }
      const r = await cliente.query<{ id: string }>(
        `INSERT INTO flujo (empresa_id, nombre, familia, tratamiento_fiscal, codigo_apqc)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [
          empresaId,
          entrada.nombre,
          entrada.familia,
          entrada.tratamientoFiscal,
          entrada.codigoApqc ?? null,
        ],
      );
      const id = r.rows[0]?.id;
      if (id === undefined) throw new Error('el flujo creado no devolvió su id');
      await registrarCambio(cliente, empresaId, usuarioId, {
        objeto: 'flujo',
        id,
        resultado: 'Flujo creado',
        norma: NORMA_DISENO,
        antes: null,
        despues: {
          nombre: entrada.nombre,
          familia: entrada.familia,
          tratamientoFiscal: entrada.tratamientoFiscal,
          codigoApqc: entrada.codigoApqc ?? null,
        },
      });
      if (idem !== null) await guardarClave(cliente, empresaId, usuarioId, idem, 201, 'flujo', id);
      const [flujo] = await leerFlujos(cliente, id);
      if (flujo === undefined) throw new Error('el flujo creado no se pudo leer');
      return aFlujo(flujo);
    });
    return respuesta.code(201).send(cuerpo);
  });

  v1.post(
    '/flujos/:flujoId/versiones',
    { preHandler: exigirEmpresaActiva },
    async (solicitud, respuesta) => {
      exigirSegundoFactorReciente(solicitud);
      const { usuarioId, empresaId } = contextoEmpresa(solicitud);
      const hoy = fechaHoyLaPaz();
      const cuerpo = await baseDatos.enTransaccionDeEmpresa(
        empresaId,
        usuarioId,
        async (cliente) => {
          await exigirAdministrador(cliente, usuarioId, hoy);
          const parsed = esquemaUuid.safeParse((solicitud.params as { flujoId?: unknown }).flujoId);
          if (!parsed.success) throw new ErrorHttp(404, 'No encontrado');
          const flujoId = parsed.data;
          const entrada = validar(esquemaVersion, solicitud.body);
          const idem = leerIdempotencia(solicitud, 'publicarVersion', { flujoId, ...entrada });

          // El flujo se bloquea hasta el final: dos publicaciones simultáneas se turnan y cada una
          // toma su propio número de versión.
          const f = await cliente.query<{
            nombre: string;
            familia: 'costo' | 'ingreso';
            tratamientoFiscal: 'iva' | 'sin_iva';
          }>(
            `SELECT nombre, familia, tratamiento_fiscal AS "tratamientoFiscal"
             FROM flujo WHERE id = $1 AND empresa_id = empresa_actual() FOR UPDATE`,
            [flujoId],
          );
          const flujo = f.rows[0];
          if (flujo === undefined) throw new ErrorHttp(404, 'No encontrado');

          if (idem !== null) {
            const previa = await buscarClave(cliente, idem);
            if (previa?.recursoId != null) return releerVersion(cliente, previa.recursoId, flujo);
          }

          const nombresRol = [...new Set(entrada.pasos.flatMap((p) => (p.rol ? [p.rol] : [])))];
          const roles = await cliente.query<{ id: string; nombre: string }>(
            'SELECT id, nombre FROM rol WHERE empresa_id = empresa_actual() AND nombre = ANY($1::text[])',
            [nombresRol],
          );
          const idRol = new Map(roles.rows.map((r) => [r.nombre, r.id]));
          for (const nombre of nombresRol) {
            if (!idRol.has(nombre)) {
              throw new ErrorHttp(
                422,
                'Solicitud no válida',
                `El rol «${nombre}» no existe en la empresa`,
                [`El rol «${nombre}» no existe en la empresa`],
              );
            }
          }

          const ultima = await cliente.query<{ ultima: number }>(
            'SELECT coalesce(max(version), 0)::int AS ultima FROM flujo_version WHERE flujo_id = $1 AND empresa_id = empresa_actual()',
            [flujoId],
          );
          const version = (ultima.rows[0]?.ultima ?? 0) + 1;
          const def: FlujoDef = {
            nombre: flujo.nombre,
            version,
            familia: flujo.familia,
            tratamientoFiscal: flujo.tratamientoFiscal,
            pasos: entrada.pasos.map((p, i) => aPasoDef(p, i + 1)),
          };
          const { errores, avisos } = separar(def, await severidades(cliente));
          if (errores.length > 0) {
            throw new ErrorHttp(
              422,
              'Solicitud no válida',
              'El diseño no cumple los controles obligatorios.',
              errores,
            );
          }

          const v = await cliente.query<{ id: string }>(
            'INSERT INTO flujo_version (empresa_id, flujo_id, version) VALUES ($1, $2, $3) RETURNING id',
            [empresaId, flujoId, version],
          );
          const versionId = v.rows[0]?.id;
          if (versionId === undefined) throw new Error('la versión creada no devolvió su id');
          for (const p of def.pasos) {
            await cliente.query(
              `INSERT INTO paso (empresa_id, flujo_version_id, orden, nombre, tipo, rol_id, norma,
                               evidencia_exigida, regla, modo, autonomia_limite, criterios, configuracion)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb)`,
              [
                empresaId,
                versionId,
                p.orden,
                p.nombre,
                p.tipo,
                p.rol === null ? null : (idRol.get(p.rol) ?? null),
                p.norma === '' ? null : p.norma,
                p.evidenciaExigida,
                p.regla,
                p.modo,
                p.autonomiaLimite === null ? null : centavosABsTexto(p.autonomiaLimite),
                p.criterios,
                // `autonomia` y `pago` viajan dentro de `configuracion` (migración 0004).
                JSON.stringify({
                  ...p.configuracion,
                  ...(p.autonomia === null ? {} : { autonomia: p.autonomia }),
                }),
              ],
            );
          }
          await cliente.query(
            'UPDATE flujo_version SET publicada_en = now(), publicada_por = $2 WHERE id = $1 AND empresa_id = empresa_actual()',
            [versionId, usuarioId],
          );
          await registrarCambio(cliente, empresaId, usuarioId, {
            objeto: 'flujo_version',
            id: versionId,
            resultado: `Versión ${String(version)} publicada`,
            norma: NORMA_DISENO,
            antes: null,
            // El diseño publicado queda anclado a la cadena por la huella de sus pasos.
            despues: { flujoId, version, huellaDiseno: huellaDe(def.pasos.map(pasoAContrato)) },
          });
          if (idem !== null) {
            await guardarClave(
              cliente,
              empresaId,
              usuarioId,
              idem,
              201,
              'flujo_version',
              versionId,
            );
          }
          return { version, avisos };
        },
      );
      return respuesta.code(201).send(cuerpo);
    },
  );
}

/** Lee otra vez una versión ya publicada (repetición con la misma clave de idempotencia). */
async function releerVersion(
  cliente: Transaccion,
  versionId: string,
  flujo: { nombre: string; familia: 'costo' | 'ingreso'; tratamientoFiscal: 'iva' | 'sin_iva' },
): Promise<{ version: number; avisos: string[] }> {
  const v = await cliente.query<{ version: number }>(
    'SELECT version FROM flujo_version WHERE id = $1 AND empresa_id = empresa_actual()',
    [versionId],
  );
  const version = v.rows[0]?.version;
  if (version === undefined) throw new ErrorHttp(404, 'No encontrado');
  const p = await cliente.query<FilaPaso>(
    `SELECT p.orden, p.nombre, p.tipo, r.nombre AS rol, p.norma,
            p.evidencia_exigida AS "evidenciaExigida", p.regla, p.modo,
            p.autonomia_limite::text AS "autonomiaLimite", p.criterios, p.configuracion
       FROM paso p LEFT JOIN rol r ON r.id = p.rol_id AND r.empresa_id = p.empresa_id
      WHERE p.flujo_version_id = $1 AND p.empresa_id = empresa_actual() ORDER BY p.orden`,
    [versionId],
  );
  const def: FlujoDef = { ...flujo, version, pasos: p.rows.map(filaAPasoDef) };
  return { version, avisos: separar(def, await severidades(cliente)).avisos };
}
