import { defineConfig, devices } from '@playwright/test';

// E2E del CI (bloque 25): Chromium contra `vite preview --mode e2e` (la compilación con la identidad
// de prueba) y el servidor de prueba de la API (apps/api/src/prueba/servidor-e2e.ts), al que el
// proxy de `vite preview` reenvía `/v1` y `/__prueba`. Prepare antes la base con
// `db/pruebas/preparar_e2e.sh`, levante el servidor de prueba en el puerto 8080 y compile con
// `pnpm --filter @gobernanza/web exec vite build --mode e2e`. El E2E de staging (identidad real)
// tiene su especificación y se corre con `infra/gcp/probar-criterio-fase3-staging.sh`
// (`E2E_STAGING=1`).
const PUERTO_WEB = 4173;
// E2E de staging (identidad real): sin servidor local, sin traza, video ni capturas automáticas (llevarían
// credenciales); las capturas por paso las toma el recorrido con máscara. Salida en `E2E_SALIDA`.
const staging = process.env['E2E_STAGING'] === '1';

export default defineConfig({
  testDir: './e2e',
  testMatch: staging ? /criterio-fase-3\.staging\.spec\.ts$/ : /criterio-fase-3\.spec\.ts$/,
  // Un solo recorrido secuencial: cada paso depende del anterior.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: process.env['CI'] !== undefined,
  timeout: 180_000,
  expect: { timeout: 10_000 },
  reporter: staging
    ? [['list']]
    : [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  outputDir: process.env['E2E_SALIDA'] ?? 'test-results',
  use: {
    baseURL: staging
      ? (process.env['FASE3_URL'] ?? 'https://gobernanza-contable.web.app')
      : `http://127.0.0.1:${String(PUERTO_WEB)}`,
    actionTimeout: 15_000,
    // En staging ni traza ni video: la traza guarda lo escrito (contraseñas, códigos y la clave TOTP)
    // y las respuestas de red (tokens), y el video muestra la clave TOTP en «Cuenta».
    trace: staging ? 'off' : 'on',
    video: staging ? 'off' : 'on',
    screenshot: staging ? 'off' : 'only-on-failure',
    locale: 'es-BO',
    timezoneId: 'America/La_Paz',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  ...(staging
    ? {}
    : {
        webServer: {
          command: `pnpm exec vite preview --mode e2e --host 127.0.0.1 --port ${String(PUERTO_WEB)} --strictPort`,
          url: `http://127.0.0.1:${String(PUERTO_WEB)}`,
          reuseExistingServer: process.env['CI'] === undefined,
          timeout: 60_000,
        },
      }),
});
