import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Pruebas que necesitan PostgreSQL con el esquema aplicado (db/pruebas/probar_api_transaccion.sh).
// Los paquetes del espacio de trabajo se resuelven a su código fuente, como en vitest.config.ts.
const alias = {
  '@gobernanza/motor': fileURLToPath(new URL('./packages/motor/src/index.ts', import.meta.url)),
  '@gobernanza/paquete-bo': fileURLToPath(
    new URL('./packages/paquete-bo/src/index.ts', import.meta.url),
  ),
};

export default defineConfig({
  resolve: { alias },
  test: {
    include: ['apps/*/src/**/*.integracion.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    passWithNoTests: false,
    // Comparten una base: sin paralelismo entre archivos.
    fileParallelism: false,
  },
});
