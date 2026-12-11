import { expect, test, type Page } from '@playwright/test';
import { TOTP } from 'otpauth';
import { capturar, irA, recorrerCriterio, type Acceso, type Persona } from '../recorrido-fase-3.js';

// E2E de staging: el mismo recorrido del criterio de salida de la fase 3 con identidad real
// (Identity Platform). Lo corre `infra/gcp/probar-criterio-fase3-staging.sh`, que crea las cuatro
// personas `.invalid` con contraseñas en memoria y las pasa por el entorno del proceso:
//   FASE3_URL (opcional), FASE3_EMPRESA y, por persona, FASE3_CORREO_<ANA|BRUNO|CARLA|DIEGO> y
//   FASE3_CLAVE_<…>. Opcional: APPCHECK_DEBUG_TOKEN (token de depuración de App Check).
// Las contraseñas y los códigos nunca se escriben en pantalla ni en el registro. Los códigos TOTP se
// calculan con `otpauth` a partir de la clave que la pantalla «Cuenta» muestra al enrolar.

function variable(nombre: string): string {
  const valor = process.env[nombre];
  if (valor === undefined || valor === '') throw new Error(`Falta la variable ${nombre}.`);
  return valor;
}

const sufijo = (persona: Persona): string => persona.toUpperCase();
const secretos = new Map<Persona, string>();
const ultimoCodigo = new Map<Persona, string>();

/** Código vigente; si es el que ya se usó en esta ventana de 30 s, espera la siguiente. */
async function codigoNuevo(persona: Persona): Promise<string> {
  const secreto = secretos.get(persona);
  if (secreto === undefined) throw new Error(`No hay clave TOTP de ${persona}.`);
  const totp = new TOTP({ secret: secreto, digits: 6, period: 30 });
  for (;;) {
    const codigo = totp.generate();
    if (codigo !== ultimoCodigo.get(persona)) {
      ultimoCodigo.set(persona, codigo);
      return codigo;
    }
    await new Promise((resolver) => setTimeout(resolver, 1_000));
  }
}

async function ingresar(page: Page, persona: Persona): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Correo electrónico').fill(variable(`FASE3_CORREO_${sufijo(persona)}`));
  await page.getByLabel('Contraseña').fill(variable(`FASE3_CLAVE_${sufijo(persona)}`));
  await page.getByRole('button', { name: 'Ingresar', exact: true }).click();
  const campoCodigo = page.getByLabel('Código de su aplicación de autenticación');
  const cabecera = page.getByRole('heading', { name: 'Gobernanza Contable · Bolivia' });
  await expect(campoCodigo.or(cabecera)).toBeVisible({ timeout: 30_000 });
  if (await campoCodigo.isVisible()) {
    await campoCodigo.fill(await codigoNuevo(persona));
    await page.getByRole('button', { name: 'Verificar' }).click();
  }
  await expect(cabecera).toBeVisible({ timeout: 30_000 });
  await page.locator('.selector-empresa select').selectOption({ label: variable('FASE3_EMPRESA') });
}

async function enrolarTotp(page: Page, persona: Persona): Promise<void> {
  await irA(page, 'Cuenta');
  await page.getByLabel(/^Contraseña/).fill(variable(`FASE3_CLAVE_${sufijo(persona)}`));
  await page.getByRole('button', { name: 'Activar verificación en dos pasos' }).click();
  const clave = (await page.locator('code.mono').innerText()).trim();
  secretos.set(persona, clave);
  await capturar(page, `cuenta-clave-totp-${persona}`);
  await page.getByLabel('Código de 6 dígitos').fill(await codigoNuevo(persona));
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.getByText('Verificación en dos pasos activada')).toBeVisible({
    timeout: 30_000,
  });
  await ingresar(page, persona);
  await irA(page, 'Cuenta');
  await expect(page.getByText('La sesión actual trae verificación en dos pasos.')).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  const depuracion = process.env['APPCHECK_DEBUG_TOKEN'];
  if (depuracion !== undefined && depuracion !== '') {
    await page.addInitScript((token) => {
      (globalThis as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string }).FIREBASE_APPCHECK_DEBUG_TOKEN =
        token;
    }, depuracion);
  }
});

test('criterio de salida de la fase 3 en staging', async ({ page }) => {
  test.setTimeout(600_000);
  const acceso: Acceso = { empresa: variable('FASE3_EMPRESA'), ingresar, enrolarTotp };
  await recorrerCriterio(page, acceso);
});
