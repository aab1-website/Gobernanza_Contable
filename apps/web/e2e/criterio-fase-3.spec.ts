import { expect, test, type Page } from '@playwright/test';
import { capturar, irA, recorrerCriterio, type Acceso, type Persona } from './recorrido-fase-3.js';

// E2E del CI: el criterio de salida de la fase 3 con la identidad de prueba (sin Google). Las
// personas las siembra `db/pruebas/preparar_e2e.sh`; el servidor de prueba acepta cualquier código.

const EMPRESA = 'Empresa E2E';
const CODIGO_TOTP = '123456';

async function ingresar(page: Page, persona: Persona): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Correo electrónico').fill(`${persona}@e2e.invalid`);
  await page.getByLabel('Contraseña').fill('no-se-usa');
  await page.getByRole('button', { name: 'Ingresar', exact: true }).click();
  await page.getByLabel('Código de su aplicación de autenticación').fill(CODIGO_TOTP);
  await page.getByRole('button', { name: 'Verificar' }).click();
  await expect(page.getByRole('heading', { name: 'Gobernanza Contable · Bolivia' })).toBeVisible();
  await page.locator('.selector-empresa select').selectOption({ label: EMPRESA });
}

/** Activa el TOTP en «Cuenta» (la clave que muestra la pantalla) y vuelve a ingresar con el código. */
async function enrolarTotp(page: Page, persona: Persona): Promise<void> {
  await irA(page, 'Cuenta');
  await page.getByRole('button', { name: 'Activar verificación en dos pasos' }).click();
  await expect(page.locator('code.mono')).not.toBeEmpty();
  await capturar(page, `cuenta-clave-totp-${persona}`);
  await page.getByLabel('Código de 6 dígitos').fill(CODIGO_TOTP);
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.getByText('Verificación en dos pasos activada')).toBeVisible();
  await ingresar(page, persona);
  await irA(page, 'Cuenta');
  await expect(page.getByText('La sesión actual trae verificación en dos pasos.')).toBeVisible();
}

const acceso: Acceso = { empresa: EMPRESA, ingresar, enrolarTotp };

test('criterio de salida de la fase 3', async ({ page }) => {
  test.setTimeout(240_000);
  await recorrerCriterio(page, acceso);
});

// Solo del CI: en staging no se prueba la interfaz del menú ni del manual.
test('menú y manual', async ({ page }) => {
  await ingresar(page, 'ana');
  const boton = page.getByRole('button', { name: 'Menú' });
  await expect(boton).toHaveAttribute('aria-expanded', 'true');
  await boton.click();
  await expect(boton).toHaveAttribute('aria-expanded', 'false');
  await page.reload();
  // La identidad de prueba vive solo en memoria: tras recargar hay que ingresar de nuevo.
  await ingresar(page, 'ana');
  await expect(page.getByRole('button', { name: 'Menú' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await irA(page, 'Personas');
  await page.getByRole('button', { name: 'Ayuda: Personas' }).click();
  await page.getByRole('link', { name: 'Ver en el manual' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Manual' })).toBeVisible();
  await expect(page.locator('#manual-personas')).toBeFocused();
});
