import type { Evidencia } from './comun';

/** SHA-256 hexadecimal del contenido de un archivo; el archivo no sale del navegador. */
export async function sha256DeArchivo(archivo: Blob): Promise<string> {
  const contenido = await archivo.arrayBuffer();
  const resumen = await crypto.subtle.digest('SHA-256', contenido);
  return Array.from(new Uint8Array(resumen), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Metadatos de la evidencia: `tipo` es el que exige el paso y `nombre` el del archivo. */
export async function evidenciaDeArchivo(archivo: File, tipo: string): Promise<Evidencia> {
  return { tipo, nombre: archivo.name, sha256: await sha256DeArchivo(archivo) };
}
