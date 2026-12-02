import { exigirCentavos } from './dinero.js';
import type { Centavos, ReglaAutoridad } from './tipos.js';

/** Rol que decide según la matriz de autoridad vigente. Cada tramo cubre [desde, hasta). */
export function rolPorMatriz(
  m: readonly ReglaAutoridad[],
  familia: 'costo' | 'ingreso',
  importe: Centavos,
): { ok: true; rol: string } | { ok: false; motivo: 'sin_regla' | 'matriz_ambigua' } {
  exigirCentavos(importe);
  const aplicables = m.filter(
    (r) => r.familia === familia && importe >= r.desde && (r.hasta === null || importe < r.hasta),
  );
  const primera = aplicables[0];
  if (primera === undefined) return { ok: false, motivo: 'sin_regla' };
  if (aplicables.length > 1) return { ok: false, motivo: 'matriz_ambigua' };
  return { ok: true, rol: primera.rol };
}
