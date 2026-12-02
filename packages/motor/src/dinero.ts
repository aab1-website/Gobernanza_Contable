import type { Centavos } from './tipos.js';

/** Un importe válido es un entero seguro de centavos. */
export function esCentavos(valor: unknown): valor is Centavos {
  return typeof valor === 'number' && Number.isSafeInteger(valor);
}

/** Rechaza (RangeError) un importe que no sea un entero seguro de centavos. */
export function exigirCentavos(valor: unknown, nombre = 'importe'): asserts valor is Centavos {
  if (!esCentavos(valor)) {
    throw new RangeError(`El ${nombre} debe ser un entero seguro de centavos.`);
  }
}

/** Texto de un importe en centavos con separador de miles y coma decimal: 1850000 -> «18.500,00». */
export function centavosATexto(centavos: Centavos): string {
  exigirCentavos(centavos);
  const signo = centavos < 0 ? '-' : '';
  const abs = Math.abs(centavos);
  const entero = Math.trunc(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const decimales = (abs % 100).toString().padStart(2, '0');
  return `${signo}${entero},${decimales}`;
}
