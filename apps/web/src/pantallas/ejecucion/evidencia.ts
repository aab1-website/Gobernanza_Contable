import { ErrorApi } from '../../api/errores';
import type { Evidencia } from './comun';

/** SHA-256 hexadecimal del contenido de un archivo; el archivo no sale del navegador. */
export async function sha256DeArchivo(archivo: Blob): Promise<string> {
  const contenido = await archivo.arrayBuffer();
  const resumen = await crypto.subtle.digest('SHA-256', contenido);
  return Array.from(new Uint8Array(resumen), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Metadatos de la evidencia: `tipo` es el que exige el paso (o el que escribe la persona) y
 * `nombre` el del archivo. Si el archivo no se puede leer, lanza `ErrorApi` (sin reintento).
 */
export async function evidenciaDeArchivo(archivo: File, tipo: string): Promise<Evidencia> {
  let sha256: string;
  try {
    sha256 = await sha256DeArchivo(archivo);
  } catch {
    throw new ErrorApi(0, {
      titulo: 'Evidencia no leída',
      detalle: `No se pudo leer el archivo «${archivo.name}» para calcular su huella. Vuelva a elegirlo e intente de nuevo.`,
      errores: [],
    });
  }
  return { tipo, nombre: archivo.name, sha256 };
}
