// Cargador de módulos solo para el E2E (excluido de la imagen con el resto de src/prueba/):
// permite que Node ejecute el código fuente TypeScript sin compilarlo. Los fuentes importan con
// la extensión `.js` (NodeNext) y los paquetes del espacio de trabajo exportan `dist/`, que en el
// CI no existe: este cargador resuelve ambos al `.ts` de origen, como hacen los alias de Vitest.
import { existsSync } from 'node:fs';
import { URL, fileURLToPath, pathToFileURL } from 'node:url';

const raiz = new URL('../../../../', import.meta.url);
const PAQUETES = {
  '@gobernanza/motor': 'packages/motor/src/index.ts',
  '@gobernanza/paquete-bo': 'packages/paquete-bo/src/index.ts',
};

/** @type {import('node:module').ResolveHook} */
export async function resolve(especificador, contexto, siguiente) {
  const paquete = PAQUETES[especificador];
  if (paquete !== undefined) {
    return { url: new URL(paquete, raiz).href, shortCircuit: true };
  }
  if (
    especificador.startsWith('.') &&
    especificador.endsWith('.js') &&
    contexto.parentURL?.startsWith('file:')
  ) {
    const ts = new URL(especificador.replace(/\.js$/, '.ts'), contexto.parentURL);
    if (existsSync(fileURLToPath(ts)))
      return { url: pathToFileURL(fileURLToPath(ts)).href, shortCircuit: true };
  }
  return siguiente(especificador, contexto);
}
