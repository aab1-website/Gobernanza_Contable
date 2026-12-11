// Se carga con `node --import ./registrar-cargador.mjs`: activa el cargador de TypeScript del E2E.
import { register } from 'node:module';

register('./cargador-ts.mjs', import.meta.url);
