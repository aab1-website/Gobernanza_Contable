import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { exigirAdministrador } from '../autorizacion.js';
import { NORMA_PARAMETROS, registrarCambio } from '../bitacora-cambios.js';
import { exigirSegundoFactorReciente } from '../segundo-factor.js';
import type { BaseDatos, Transaccion } from '../base-datos.js';
import { ErrorHttp } from '../errores-bd.js';
import { exigirEmpresaActiva } from '../empresa-activa.js';
import { fechaHoyLaPaz } from '../fecha.js';
import { contextoEmpresa, esquemaFecha, validar } from './comun.js';

// Parámetros de la empresa: global (por país) y propio, que solo puede ser más estricto (lo impone
// el disparador de la base y su mensaje sale como 422). Leer lo puede toda persona con membresía;
// fijar o quitar un valor propio exige el rol «Administrador de la empresa».

interface FilaParametro {
  clave: string;
  descripcion: string;
  personalizable: boolean;
  sentido: 'menor_o_igual' | 'mayor_o_igual' | null;
  valorGlobal: unknown;
  baseNormativa: string | null;
  valorEmpresa: unknown;
  valorVigente: unknown;
}

const SQL_PARAMETROS = `
  SELECT d.clave, d.descripcion, d.personalizable, d.sentido,
         g.valor -> 'v' AS "valorGlobal", g.base_normativa AS "baseNormativa",
         pe.valor -> 'v' AS "valorEmpresa", vd.valor -> 'v' AS "valorVigente"
    FROM parametro_def d
    LEFT JOIN LATERAL (
      SELECT pp.valor, pp.base_normativa
        FROM parametro_pais pp JOIN empresa e ON e.pais = pp.pais
       WHERE e.id = empresa_actual() AND pp.clave = d.clave
         AND pp.vigente_desde <= $1::date AND (pp.vigente_hasta IS NULL OR pp.vigente_hasta > $1::date)
       ORDER BY pp.vigente_desde DESC LIMIT 1) g ON true
    LEFT JOIN LATERAL (
      SELECT p.valor
        FROM parametro_empresa p
       WHERE p.empresa_id = empresa_actual() AND p.clave = d.clave
         AND p.vigente_desde <= $1::date AND (p.vigente_hasta IS NULL OR p.vigente_hasta > $1::date)
       ORDER BY p.vigente_desde DESC LIMIT 1) pe ON true
    LEFT JOIN LATERAL parametro_vigente_detalle(d.clave, $1::date) vd ON true
   WHERE ($2::text IS NULL OR d.clave = $2)
   ORDER BY d.clave`;

function aParametro(f: FilaParametro): Record<string, unknown> {
  const salida: Record<string, unknown> = {
    clave: f.clave,
    descripcion: f.descripcion,
    personalizable: f.personalizable,
    sentido: f.sentido,
    valorGlobal: f.valorGlobal ?? null,
    valorVigente: f.valorVigente ?? null,
  };
  if (f.valorEmpresa !== null) salida.valorEmpresa = f.valorEmpresa;
  if (f.baseNormativa !== null) salida.baseNormativa = f.baseNormativa;
  return salida;
}

async function leerParametros(
  cliente: Transaccion,
  fecha: string,
  clave: string | null,
): Promise<Record<string, unknown>[]> {
  const r = await cliente.query<FilaParametro>(SQL_PARAMETROS, [fecha, clave]);
  return r.rows.map(aParametro);
}

const MENSAJE_SOLO_DESDE_HOY =
  'Un parámetro propio solo puede regir desde hoy; el pasado no se modifica.';

const esquemaConsulta = z.object({ fecha: esquemaFecha.optional() });
const esquemaClave = z.string().min(1).max(80);
const esquemaValor = z.object({
  valor: z.number().finite().min(0),
  vigenteDesde: esquemaFecha.optional(),
});

export function registrarRutasParametros(
  v1: FastifyInstance,
  { baseDatos }: { baseDatos: BaseDatos },
): void {
  v1.get('/parametros', { preHandler: exigirEmpresaActiva }, async (solicitud) => {
    const { usuarioId, empresaId } = contextoEmpresa(solicitud);
    const { fecha } = validar(esquemaConsulta, solicitud.query);
    return baseDatos.enTransaccionDeEmpresa(empresaId, usuarioId, (cliente) =>
      leerParametros(cliente, fecha ?? fechaHoyLaPaz(), null),
    );
  });

  v1.put('/parametros/:clave', { preHandler: exigirEmpresaActiva }, async (solicitud) => {
    exigirSegundoFactorReciente(solicitud);
    const { usuarioId, empresaId } = contextoEmpresa(solicitud);
    const hoy = fechaHoyLaPaz();
    return baseDatos.enTransaccionDeEmpresa(empresaId, usuarioId, async (cliente) => {
      await exigirAdministrador(cliente, usuarioId, hoy);
      const clave = validar(esquemaClave, (solicitud.params as { clave?: unknown }).clave);
      const cuerpo = validar(esquemaValor, solicitud.body);
      const existe = await cliente.query('SELECT 1 FROM parametro_def WHERE clave = $1', [clave]);
      if (existe.rowCount === 0) throw new ErrorHttp(404, 'No encontrado');
      const [anterior] = await leerParametros(cliente, hoy, clave);
      const desde = cuerpo.vigenteDesde ?? hoy;
      // El pasado no se modifica: un valor propio solo puede regir desde hoy (La Paz) en adelante.
      if (desde < hoy) throw new ErrorHttp(422, 'Solicitud no válida', MENSAJE_SOLO_DESDE_HOY);
      // Si la vigencia ya existe se reemplaza el valor, pero solo una que no sea del pasado. Los
      // dos caminos pasan por el disparador `parametro_empresa_control`: un valor menos estricto
      // que el global, o de un parámetro solo global, lo rechaza la base y sale como 422.
      const fijado = await cliente.query(
        `INSERT INTO parametro_empresa (empresa_id, clave, valor, vigente_desde, definido_por)
         VALUES ($1, $2, $3::jsonb, $4::date, $5)
         ON CONFLICT (empresa_id, clave, vigente_desde)
         DO UPDATE SET valor = EXCLUDED.valor, vigente_hasta = NULL, definido_por = EXCLUDED.definido_por
         WHERE parametro_empresa.vigente_desde >= $6::date
         RETURNING id`,
        [empresaId, clave, JSON.stringify({ v: cuerpo.valor }), desde, usuarioId, hoy],
      );
      if (fijado.rowCount === 0) {
        throw new ErrorHttp(422, 'Solicitud no válida', MENSAJE_SOLO_DESDE_HOY);
      }
      // El valor anterior que siga abierto se cierra donde empieza el nuevo: nunca dos vigentes.
      await cliente.query(
        `UPDATE parametro_empresa SET vigente_hasta = $3::date
          WHERE empresa_id = $1 AND clave = $2
            AND vigente_desde < $3::date AND (vigente_hasta IS NULL OR vigente_hasta > $3::date)`,
        [empresaId, clave, desde],
      );
      await registrarCambio(cliente, empresaId, usuarioId, {
        objeto: 'parametro_empresa',
        id: clave,
        resultado: 'Parámetro fijado',
        norma: NORMA_PARAMETROS,
        antes: { valor: anterior?.valorEmpresa ?? null },
        despues: { valor: cuerpo.valor, vigenteDesde: desde },
      });
      const [parametro] = await leerParametros(cliente, hoy, clave);
      if (parametro === undefined) throw new Error('el parámetro fijado no se pudo leer');
      return parametro;
    });
  });

  v1.delete(
    '/parametros/:clave',
    { preHandler: exigirEmpresaActiva },
    async (solicitud, respuesta) => {
      exigirSegundoFactorReciente(solicitud);
      const { usuarioId, empresaId } = contextoEmpresa(solicitud);
      const hoy = fechaHoyLaPaz();
      await baseDatos.enTransaccionDeEmpresa(empresaId, usuarioId, async (cliente) => {
        await exigirAdministrador(cliente, usuarioId, hoy);
        const clave = validar(esquemaClave, (solicitud.params as { clave?: unknown }).clave);
        const [anterior] = await leerParametros(cliente, hoy, clave);
        // Los valores que empiezan hoy o después se borran (no queda una vigencia vacía ni futura,
        // y el global se restituye por completo); el anterior se cierra hoy.
        const borrados = await cliente.query(
          `DELETE FROM parametro_empresa
          WHERE empresa_id = $1 AND clave = $2 AND vigente_desde >= $3::date`,
          [empresaId, clave, hoy],
        );
        const cerrados = await cliente.query(
          `UPDATE parametro_empresa SET vigente_hasta = $3::date
          WHERE empresa_id = $1 AND clave = $2
            AND vigente_desde < $3::date AND (vigente_hasta IS NULL OR vigente_hasta > $3::date)`,
          [empresaId, clave, hoy],
        );
        // Solo deja huella si de verdad había un valor propio que retirar.
        if ((borrados.rowCount ?? 0) + (cerrados.rowCount ?? 0) > 0) {
          await registrarCambio(cliente, empresaId, usuarioId, {
            objeto: 'parametro_empresa',
            id: clave,
            resultado: 'Parámetro retirado',
            norma: NORMA_PARAMETROS,
            antes: { valor: anterior?.valorEmpresa ?? null },
            despues: null,
          });
        }
      });
      return respuesta.code(204).send();
    },
  );
}
