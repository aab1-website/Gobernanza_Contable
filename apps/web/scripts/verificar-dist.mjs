// Falla si la compilación (dist/) contiene el modo de prueba de la identidad: el servidor y la
// rama de prueba nunca deben llegar al navegador de una persona real.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { URL, fileURLToPath } from 'node:url';

export const PROHIBIDAS = ['__prueba', 'VITE_IDENTIDAD'];

/** @param {string} dir @returns {string[]} */
function archivos(dir) {
  return readdirSync(dir).flatMap((nombre) => {
    const ruta = join(dir, nombre);
    return statSync(ruta).isDirectory() ? archivos(ruta) : [ruta];
  });
}

/**
 * Devuelve las coincidencias «archivo: texto prohibido»; lanza si la carpeta no existe.
 * @param {string} dir @returns {string[]}
 */
export function verificarDist(dir) {
  const hallazgos = [];
  for (const archivo of archivos(dir)) {
    const contenido = readFileSync(archivo, 'utf8');
    for (const texto of PROHIBIDAS) {
      if (contenido.includes(texto)) hallazgos.push(`${archivo}: ${texto}`);
    }
  }
  return hallazgos;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = resolve(process.argv[2] ?? fileURLToPath(new URL('../../../dist', import.meta.url)));
  let hallazgos;
  try {
    hallazgos = verificarDist(dir);
  } catch {
    process.stderr.write(`No se pudo leer ${dir}; compile primero con «pnpm build».\n`);
    process.exit(1);
  }
  if (hallazgos.length > 0) {
    process.stderr.write(`dist contaminado:\n${hallazgos.join('\n')}\n`);
    process.exit(1);
  }
  process.stdout.write(`dist limpio: ${dir}\n`);
}
