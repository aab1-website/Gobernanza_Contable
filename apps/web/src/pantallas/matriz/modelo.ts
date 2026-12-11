import { bsTextoANumero } from '../../ui/dinero';

export interface FilaTramo {
  clave: number;
  desde: string;
  /** Vacío = sin límite. */
  hasta: string;
  rol: string;
}

let contadorDeFilas = 0;

/** Clave local (no viaja a la API) de una fila de la tabla. */
export function nuevaClaveFila(): number {
  contadorDeFilas += 1;
  return contadorDeFilas;
}

export interface TramoEnvio {
  desde: number;
  hasta: number | null;
  rol: string;
}

export interface Analisis {
  errores: string[];
  /** Tramos listos para enviar; solo si no hay errores. */
  tramos: TramoEnvio[] | null;
}

/** Valida en el cliente: importes, rol, `hasta` mayor que `desde` y tramos superpuestos. */
export function analizarTramos(filas: readonly FilaTramo[]): Analisis {
  const errores: string[] = [];
  const validos: (TramoEnvio & { posicion: number })[] = [];
  filas.forEach((f, i) => {
    const posicion = i + 1;
    const desde = bsTextoANumero(f.desde);
    const hastaVacio = f.hasta.trim() === '';
    const hasta = hastaVacio ? null : bsTextoANumero(f.hasta);
    let correcto = true;
    if (desde === null) {
      errores.push(
        `Fila ${String(posicion)}: «Desde» debe ser un importe en Bs con hasta 2 decimales.`,
      );
      correcto = false;
    }
    if (!hastaVacio && hasta === null) {
      errores.push(`Fila ${String(posicion)}: «Hasta» debe ser un importe en Bs o quedar vacío.`);
      correcto = false;
    }
    if (f.rol.trim() === '') {
      errores.push(`Fila ${String(posicion)}: elija el rol que aprueba.`);
      correcto = false;
    }
    if (desde !== null && hasta !== null && hasta <= desde) {
      errores.push(`Fila ${String(posicion)}: «Hasta» debe ser mayor que «Desde».`);
      correcto = false;
    }
    if (correcto && desde !== null) {
      validos.push({ desde, hasta, rol: f.rol, posicion });
    }
  });
  const ordenados = [...validos].sort((a, b) => a.desde - b.desde);
  for (let i = 1; i < ordenados.length; i += 1) {
    const previo = ordenados[i - 1];
    const actual = ordenados[i];
    if (previo === undefined || actual === undefined) continue;
    if (previo.hasta === null || actual.desde < previo.hasta) {
      errores.push(
        `Los tramos de las filas ${String(previo.posicion)} y ${String(actual.posicion)} se superponen.`,
      );
    }
  }
  if (errores.length > 0 || filas.length === 0) return { errores, tramos: null };
  return {
    errores,
    tramos: validos.map(({ desde, hasta, rol }) => ({ desde, hasta, rol })),
  };
}
