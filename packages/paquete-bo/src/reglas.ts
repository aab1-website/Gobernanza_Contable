import { centavosATexto } from '@gobernanza/motor';
import type {
  Centavos,
  CodigoRegla,
  ContextoRegla,
  PuertoReglas,
  ResultadoRegla,
} from '@gobernanza/motor';
import { calcularImpuestos } from './impuestos.js';
import type { ClaveParametro, ParametrosBo } from './parametros.js';

/** Texto de un importe en centavos: 1850000 -> «18.500,00». */
export function formatearBs(centavos: Centavos): string {
  return centavosATexto(centavos);
}

/** Claves de parámetros que usa cada regla para esta instancia. */
function clavesUsadas(regla: CodigoRegla, ctx: ContextoRegla): ClaveParametro[] {
  if (regla === 'bancarizacion') return ['umbral_bancarizacion'];
  if (regla !== 'impuestos' || ctx.flujo.tratamientoFiscal !== 'iva') return [];
  const { familia } = ctx.flujo;
  const d = ctx.instancia.datos;
  if (familia === 'costo' && !d.conFactura) {
    return ['ret_it', d.tipoCompra === 'servicio' ? 'ret_iue_servicios' : 'ret_iue_bienes'];
  }
  return familia === 'ingreso'
    ? ['iva_alicuota', 'regimen_iva', 'it_alicuota']
    : ['iva_alicuota', 'regimen_iva'];
}

/**
 * Las seis reglas deterministas de Bolivia. Con `exigirVerificados`, un parámetro sin validación
 * profesional (`verificado=false`) deja la regla no conforme: no se usa en producción.
 */
export function crearReglasBolivia(
  p: ParametrosBo,
  opciones: { exigirVerificados: boolean },
): PuertoReglas {
  const ok = (fundamento: string, datos?: Record<string, unknown>): ResultadoRegla =>
    datos ? { conforme: true, fundamento, datos } : { conforme: true, fundamento };
  const no = (fundamento: string, datos?: Record<string, unknown>): ResultadoRegla =>
    datos ? { conforme: false, fundamento, datos } : { conforme: false, fundamento };

  return {
    evaluar(regla, ctx) {
      if (opciones.exigirVerificados) {
        const sinValidar = clavesUsadas(regla, ctx).filter((c) => !p.verificados[c]);
        if (sinValidar.length > 0) {
          return no(
            sinValidar
              .map(
                (c) =>
                  `El parámetro ${c} no tiene validación profesional; no se usa en producción.`,
              )
              .join(' '),
            { parametrosSinValidar: sinValidar },
          );
        }
      }
      const f = ctx.flujo;
      const d = ctx.instancia.datos;
      switch (regla) {
        case 'presupuesto':
          return d.dentroPresupuesto
            ? ok('Importe dentro del presupuesto disponible (declarado por el solicitante).')
            : no(
                'No hay presupuesto disponible para el importe solicitado (declarado por el solicitante).',
              );
        case 'contraparte':
          return d.contraparteVerificada
            ? ok(
                'Contraparte verificada en el maestro, con datos bancarios vigentes (declarado por el solicitante).',
              )
            : no('La contraparte no está verificada en el maestro (declarado por el solicitante).');
        case 'documento':
          if (f.tratamientoFiscal === 'iva' && f.familia === 'costo' && !d.conFactura) {
            return ok('Operación sin factura: se aplicarán retenciones de IUE e IT.');
          }
          return d.documentoNumero
            ? ok(
                `Documento N.º ${d.documentoNumero} registrado. La validación ante el SIN llega en la fase 5.`,
              )
            : no('Falta el número del documento de respaldo.');
        case 'expediente': {
          const n = ctx.acciones.filter((a) => a.evidencias.length > 0).length;
          return n > 0
            ? ok(`${n} evidencias registradas en los pasos previos; expediente completo.`)
            : no('El expediente no tiene evidencias.');
        }
        case 'bancarizacion': {
          const u = formatearBs(p.umbralBancarizacion);
          if (d.importe >= p.umbralBancarizacion) {
            if (d.medioPago === null) {
              return no(`Falta el medio de pago; desde Bs ${u} se exige un medio bancario.`);
            }
            if (d.medioPago === 'efectivo') {
              return no(
                `Pago de Bs ${formatearBs(d.importe)} en efectivo. Desde Bs ${u} se exige un medio bancario.`,
              );
            }
            return ok(
              'Importe sobre el umbral con medio bancario; se exigirá el comprobante bancario.',
            );
          }
          return ok('Importe bajo el umbral de bancarización.');
        }
        case 'impuestos': {
          const c = calcularImpuestos({
            familia: f.familia,
            tratamientoFiscal: f.tratamientoFiscal,
            importe: d.importe,
            conFactura: d.conFactura,
            tipoCompra: d.tipoCompra,
            regimenIva: p.regimenIva,
            pb: p.pb,
          });
          const regimen =
            p.regimenIva === 'incluido' ? 'incluido en el precio' : 'separado sobre precio neto';
          return ok(
            `Neto Bs ${formatearBs(c.neto)}; IVA Bs ${formatearBs(c.iva)}; retenciones Bs ${formatearBs(
              c.retencionIue + c.retencionIt,
            )}${c.it ? `; IT Bs ${formatearBs(c.it)}` : ''}. Régimen de IVA: ${regimen}.`,
            { ...c },
          );
        }
      }
    },
  };
}
