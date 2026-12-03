import { exigirCentavos } from '@gobernanza/motor';
import type { Centavos } from '@gobernanza/motor';

/** Alícuotas en puntos básicos: 13 % = 1300; 12,5 % = 1250. */
export interface PuntosBasicosBo {
  iva: number;
  it: number;
  retIueBienes: number;
  retIueServicios: number;
  retIt: number;
}

export type RegimenIva = 'incluido' | 'separado';

export interface EntradaImpuestos {
  familia: 'costo' | 'ingreso';
  tratamientoFiscal: 'iva' | 'sin_iva';
  importe: Centavos;
  conFactura: boolean;
  tipoCompra: 'bien' | 'servicio' | null;
  regimenIva: RegimenIva;
  pb: PuntosBasicosBo;
}

export interface ResultadoImpuestos {
  neto: Centavos;
  iva: Centavos;
  total: Centavos;
  retencionIue: Centavos;
  retencionIt: Centavos;
  it: Centavos;
  liquido: Centavos;
}

function exigirPb(valor: number, nombre: string): void {
  if (!Number.isSafeInteger(valor) || valor < 0) {
    throw new RangeError(`La alícuota ${nombre} debe ser un entero no negativo de puntos básicos.`);
  }
}

function exigirImporte(importe: Centavos): void {
  exigirCentavos(importe);
  if (importe < 0) throw new RangeError('El importe no puede ser negativo.');
}

/**
 * Importe por alícuota, redondeado a centavos «mitad hacia arriba» (aritmética entera).
 * CG: el criterio de redondeo no está validado por un profesional local.
 */
export function porPuntosBasicos(importe: Centavos, pb: number): Centavos {
  exigirImporte(importe);
  exigirPb(pb, 'de cálculo');
  return Number((BigInt(importe) * BigInt(pb) + 5000n) / 10000n);
}

/** Neto de un total con IVA separado: round(total * 10000 / (10000 + iva)), mitad hacia arriba (CG). */
function netoDeTotal(total: Centavos, ivaPb: number): Centavos {
  const divisor = BigInt(10000 + ivaPb);
  return Number((BigInt(total) * 20000n + divisor) / (2n * divisor));
}

/** Impuestos y retenciones de una operación. Tabla de docs/02, sección 3. Importes en centavos. */
export function calcularImpuestos(e: EntradaImpuestos): ResultadoImpuestos {
  exigirImporte(e.importe);
  (Object.keys(e.pb) as (keyof PuntosBasicosBo)[]).forEach((k) => {
    exigirPb(e.pb[k], k);
  });
  const total = e.importe;
  const base: ResultadoImpuestos = {
    neto: total,
    iva: 0,
    total,
    retencionIue: 0,
    retencionIt: 0,
    it: 0,
    liquido: total,
  };
  if (e.tratamientoFiscal === 'sin_iva') return base;

  if (e.familia === 'costo' && !e.conFactura) {
    // Compra sin factura: retenciones de IUE (según bien o servicio) y de IT sobre el total.
    const retencionIue = porPuntosBasicos(
      total,
      e.tipoCompra === 'servicio' ? e.pb.retIueServicios : e.pb.retIueBienes,
    );
    const retencionIt = porPuntosBasicos(total, e.pb.retIt);
    return { ...base, retencionIue, retencionIt, liquido: total - retencionIue - retencionIt };
  }

  let iva: number;
  let neto: number;
  if (e.regimenIva === 'incluido') {
    iva = porPuntosBasicos(total, e.pb.iva);
    neto = total - iva;
  } else {
    neto = netoDeTotal(total, e.pb.iva);
    iva = total - neto;
  }
  const it = e.familia === 'ingreso' ? porPuntosBasicos(total, e.pb.it) : 0;
  return { ...base, neto, iva, it };
}
