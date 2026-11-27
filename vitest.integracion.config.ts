import { defineConfig } from 'vitest/config';

// Pruebas que necesitan PostgreSQL con el esquema aplicado (db/pruebas/probar_api_transaccion.sh).
export default defineConfig({
  test: {
    include: ['apps/*/src/**/*.integracion.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    passWithNoTests: false,
    // Comparten una base: sin paralelismo entre archivos.
    fileParallelism: false,
  },
});
