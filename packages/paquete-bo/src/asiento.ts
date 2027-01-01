// Asiento propuesto de una operación concluida (decisión 2 del plan de la fase 4). Puro, sin E/S.
import type { Centavos } from '@gobernanza/motor';
import type { ResultadoImpuestos } from './impuestos.js';

export const CUENTA_POR_ASIGNAR = 'Cuenta por asignar';

/** CG: tratamiento contable tomado del prototipo, sin validar por un profesional local. */
export const CUENTAS_IMPUESTOS_BO = {
  creditoFiscalIva: 'Crédito fiscal IVA',
  debitoFiscalIva: 'Débito fiscal IVA',
  retencionIue: 'Retenciones IUE por pagar',
  retencionIt: 'Retenciones IT por pagar',
  gastoIt: 'Impuesto a las transacciones',
  itPorPagar: 'IT por pagar',
} as const;

export const ASIENTO_BO_VERIFICADO = false;

export interface LineaAsiento {
  linea: number;
  cuenta: string;
  debe: Centavos;
  haber: Centavos;
}

const cuentaO = (cuenta: string | null | undefined): string =>
  cuenta?.trim() ? cuenta : CUENTA_POR_ASIGNAR;

const alDebe = (cuenta: string, debe: Centavos) => ({ cuenta, debe, haber: 0 });
const alHaber = (cuenta: string, haber: Centavos) => ({ cuenta, debe: 0, haber });

/** Líneas del asiento, numeradas desde 1. Las líneas en cero se omiten. */
export function proponerAsiento(e: {
  familia: 'costo' | 'ingreso';
  cuentaDebe?: string | null | undefined;
  cuentaHaber?: string | null | undefined;
  impuestos: ResultadoImpuestos;
}): LineaAsiento[] {
  const i = e.impuestos;
  const debe = cuentaO(e.cuentaDebe);
  const haber = cuentaO(e.cuentaHaber);
  const c = CUENTAS_IMPUESTOS_BO;
  const lineas = (
    e.familia === 'costo'
      ? [
          alDebe(debe, i.neto),
          alDebe(c.creditoFiscalIva, i.iva),
          alHaber(haber, i.liquido),
          alHaber(c.retencionIue, i.retencionIue),
          alHaber(c.retencionIt, i.retencionIt),
        ]
      : [
          alDebe(debe, i.total),
          alHaber(haber, i.neto),
          alHaber(c.debitoFiscalIva, i.iva),
          alDebe(c.gastoIt, i.it),
          alHaber(c.itPorPagar, i.it),
        ]
  )
    .filter((l) => l.debe !== 0 || l.haber !== 0)
    .map((l, n) => ({ linea: n + 1, ...l }));

  const sumaDebe = lineas.reduce((s, l) => s + l.debe, 0);
  const sumaHaber = lineas.reduce((s, l) => s + l.haber, 0);
  if (sumaDebe !== sumaHaber) throw new Error('El asiento propuesto no cuadra');
  return lineas;
}
