// Dinero de la interfaz: copia del algoritmo de `apps/api/src/dinero.ts` (mismos casos de prueba).
// Los importes se escriben y viajan en Bs (como en el contrato) y la conversión se hace sobre el
// texto del número, sin aritmética de coma flotante: 0.1 + 0.2 no es un importe válido y 18.50 sí.

const FORMATO_BS = /^(\d{1,13})(?:\.(\d{1,2}))?$/;

/** Bs (número o texto, no negativo, hasta 2 decimales) a centavos enteros. Lanza RangeError si no es válido. */
export function bsACentavos(valor: number | string): number {
  const texto = typeof valor === 'number' ? String(valor) : valor;
  const m = FORMATO_BS.exec(texto);
  if (m === null) {
    throw new RangeError('El importe debe ser un número no negativo con hasta 2 decimales.');
  }
  const centavos = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  if (!Number.isSafeInteger(centavos)) {
    throw new RangeError('El importe es demasiado grande.');
  }
  return centavos;
}

/** Centavos enteros a texto de Bs con 2 decimales: 1850 -> «18.50». */
export function centavosABsTexto(centavos: number): string {
  if (!Number.isSafeInteger(centavos) || centavos < 0) {
    throw new RangeError('Los centavos deben ser un entero seguro no negativo.');
  }
  return `${String(Math.trunc(centavos / 100))}.${String(centavos % 100).padStart(2, '0')}`;
}

/** Centavos enteros a número de Bs para el contrato. */
export function centavosABs(centavos: number): number {
  return Number(centavosABsTexto(centavos));
}

/** Texto de Bs de la persona a número del contrato, o `null` si no es un importe válido. */
export function bsTextoANumero(texto: string): number | null {
  try {
    return centavosABs(bsACentavos(texto.trim()));
  } catch {
    return null;
  }
}
