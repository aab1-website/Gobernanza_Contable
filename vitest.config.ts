import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Los paquetes del espacio de trabajo exportan `dist/`, que no existe en un clon limpio cuando el
// CI corre las pruebas antes de compilar. Las pruebas resuelven el código fuente directamente.
const alias = {
  '@gobernanza/motor': fileURLToPath(new URL('./packages/motor/src/index.ts', import.meta.url)),
  '@gobernanza/paquete-bo': fileURLToPath(
    new URL('./packages/paquete-bo/src/index.ts', import.meta.url),
  ),
};

export default defineConfig({
  resolve: { alias },
  test: {
    include: ['apps/*/src/**/*.test.ts', 'apps/*/src/**/*.test.tsx', 'packages/*/src/**/*.test.ts'],
    // Las de integración exigen una base de datos: `pnpm pruebas:integracion`.
    exclude: ['**/node_modules/**', '**/dist/**', '**/*.integracion.test.ts'],
    passWithNoTests: false,
    coverage: {
      provider: 'v8',
      include: ['apps/*/src/**/*.ts', 'apps/*/src/**/*.tsx', 'packages/*/src/**/*.ts'],
      // Fuera de la medición: las pruebas, los tipos generados del contrato y el arranque del
      // proceso (servidor.ts solo cablea configuración, base y señales; lo ejercita la prueba de
      // humo de la imagen y del despliegue).
      exclude: [
        '**/*.test.ts',
        '**/*.test.tsx',
        '**/*.integracion.test.ts',
        'apps/*/src/prueba/**',
        'packages/contrato/src/esquema.ts',
        'apps/api/src/servidor.ts',
        // Solo cablean el SDK de Firebase y el arranque; los ejercita el E2E de staging.
        'apps/web/src/main.tsx',
        'apps/web/src/identidad/firebase.ts',
        'apps/web/src/vite-env.d.ts',
        'apps/web/src/test/**',
      ],
    },
  },
});
