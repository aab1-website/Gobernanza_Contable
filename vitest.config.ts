import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['apps/*/src/**/*.test.ts', 'packages/*/src/**/*.test.ts'],
    // Las de integración exigen una base de datos: `pnpm pruebas:integracion`.
    exclude: ['**/node_modules/**', '**/dist/**', '**/*.integracion.test.ts'],
    passWithNoTests: false,
    coverage: {
      provider: 'v8',
      include: ['apps/*/src/**/*.ts', 'packages/*/src/**/*.ts'],
      // Fuera de la medición: las pruebas, los tipos generados del contrato y el arranque del
      // proceso (servidor.ts solo cablea configuración, base y señales; lo ejercita la prueba de
      // humo de la imagen y del despliegue).
      exclude: [
        '**/*.test.ts',
        '**/*.integracion.test.ts',
        'apps/*/src/prueba/**',
        'packages/contrato/src/esquema.ts',
        'apps/api/src/servidor.ts',
      ],
    },
  },
});
