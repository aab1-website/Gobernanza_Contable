import { expect, test, type Page } from '@playwright/test';

// Recorrido del criterio de salida de la fase 3 (plan, sección 5): lo comparten el E2E del CI
// (identidad de prueba, `criterio-fase-3.spec.ts`) y el de staging (identidad real,
// `staging/criterio-fase-3.staging.spec.ts`). Solo cambia cómo se ingresa y se enrola el TOTP,
// que cada especificación aporta en `Acceso`. Nadie corre comandos ni SQL durante el recorrido.

export const FLUJO = 'Compra menor (fase 3)';
const NORMA = 'ISO 37001:2025, 5.3.3';

export type Persona = 'ana' | 'bruno' | 'carla' | 'diego';

export interface Acceso {
  /** Razón social de la empresa que se elige en la cabecera. */
  empresa: string;
  /** Deja a la persona con la sesión iniciada y la empresa elegida (con TOTP si ya lo enroló). */
  ingresar(page: Page, persona: Persona): Promise<void>;
  /** Activa el TOTP en «Cuenta» y vuelve a ingresar con el código. */
  enrolarTotp(page: Page, persona: Persona): Promise<void>;
}

// Capturas de evidencia: solo en staging (`E2E_STAGING=1`; en el CI y en local no se toman, salvo que
// se fuerce `E2E_CAPTURAS=1` para comprobar la máscara). Van al directorio de salida de Playwright
// (`E2E_SALIDA`). Se tapan siempre la clave TOTP, su código QR, todo campo de contraseña y el código
// TOTP: en staging son credenciales reales.
const CAPTURAS = process.env['E2E_STAGING'] === '1' || process.env['E2E_CAPTURAS'] === '1';
let numeroCaptura = 0;

export async function capturar(page: Page, etiqueta: string): Promise<void> {
  if (!CAPTURAS) return;
  numeroCaptura += 1;
  const nombre = `${String(numeroCaptura).padStart(2, '0')}-${etiqueta}.png`;
  await page.screenshot({
    path: test.info().outputPath(nombre),
    mask: [
      page.locator('code.mono'),
      page.locator('canvas'),
      page.locator('input[type=password]'),
      page.locator('input[autocomplete=one-time-code]'),
    ],
  });
}

export async function salir(page: Page): Promise<void> {
  // Una captura del estado en que termina cada tramo del recorrido, antes de cerrar la sesión.
  await capturar(page, new URL(page.url()).hash.replace(/^#\/?/, '').split('?')[0] || 'inicio');
  await page.getByRole('button', { name: 'Salir' }).click();
  await expect(page.getByRole('heading', { name: 'Ingresar' })).toBeVisible();
}

export async function irA(page: Page, vista: string): Promise<void> {
  await page.getByRole('navigation', { name: 'Vistas' }).getByRole('link', { name: vista }).click();
  await expect(page.getByRole('heading', { level: 2, name: vista })).toBeVisible();
}

async function crearRolSiFalta(page: Page, nombre: string): Promise<void> {
  const roles = page
    .locator('h3', { hasText: 'Roles de la empresa' })
    .locator('xpath=following-sibling::div[1]');
  if ((await roles.getByText(nombre, { exact: true }).count()) > 0) return;
  await page.getByLabel('Nuevo rol').fill(nombre);
  await page.getByRole('button', { name: 'Crear rol' }).click();
  await expect(roles.getByText(nombre, { exact: true })).toBeVisible();
}

async function asignarRol(page: Page, persona: string, rol: string): Promise<void> {
  // En local el nombre es «Bruno»; en staging, «Bruno (prueba de la fase 3)»: se busca por el inicio.
  const nombre = new RegExp(`^${persona}(\\s|$)`);
  const fila = page.getByRole('row').filter({ has: page.getByText(nombre) });
  await fila.getByLabel('Rol por asignar').selectOption({ label: rol });
  await fila.getByRole('button', { name: 'Asignar' }).click();
}

async function fijarTramo(
  page: Page,
  fila: number,
  desde: string,
  hasta: string,
  rol: string,
): Promise<void> {
  await page.getByLabel(`costo: desde, fila ${String(fila)}`).fill(desde);
  await page.getByLabel(`costo: hasta, fila ${String(fila)}`).fill(hasta);
  await page.getByLabel(`costo: rol, fila ${String(fila)}`).selectOption({ label: rol });
}

async function agregarPaso(
  page: Page,
  tipo: 'Manual' | 'Automático' | 'Decisión' | 'Registro',
  nombre: string,
): Promise<void> {
  await page.getByRole('button', { name: tipo, exact: true }).click();
  await page.getByLabel('Nombre del paso').fill(nombre);
  await page.getByLabel('Norma de respaldo').fill(NORMA);
}

/** «Ejecución» conserva su modo (detalle) si ya estaba abierta: vuelve a la bandeja. */
async function irABandeja(page: Page): Promise<void> {
  await irA(page, 'Ejecución');
  const volver = page.getByRole('button', { name: 'Volver a la bandeja' });
  if ((await volver.count()) > 0) await volver.click();
  await expect(page.getByRole('tab', { name: 'Todas' })).toBeVisible();
}

async function iniciarInstancia(
  page: Page,
  datos: { descripcion: string; importe: string; medio: 'transferencia' | 'efectivo' },
): Promise<void> {
  await irABandeja(page);
  await page.getByRole('button', { name: 'Nueva instancia' }).click();
  await page.getByLabel('Flujo').selectOption({ label: FLUJO });
  await page.getByLabel('Descripción').fill(datos.descripcion);
  await page.getByLabel('Contraparte', { exact: true }).fill('Proveedor E2E S.R.L.');
  await page.getByLabel('Importe (Bs)').fill(datos.importe);
  await page.getByLabel('Número de documento').fill('FAC-0001');
  await page.getByLabel('Medio de pago').selectOption(datos.medio);
  await page.getByLabel('Tipo de compra').selectOption('servicio');
  await page.getByLabel('La contraparte está verificada').check();
  await page.getByLabel('El gasto está dentro del presupuesto').check();
  await page.getByRole('button', { name: 'Iniciar instancia' }).click();
  await expect(page.getByRole('button', { name: 'Volver a la bandeja' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Registrar el paso: Solicitud/ })).toBeVisible();
}

async function registrarPasoManual(page: Page, evidencia: string): Promise<void> {
  await page.locator('input[type=file]').setInputFiles({
    name: evidencia,
    mimeType: 'text/plain',
    buffer: Buffer.from(`Evidencia de prueba: ${evidencia}`),
  });
  await page.getByLabel('Nota').fill('Registrado en el recorrido de la fase 3.');
  await page.getByRole('button', { name: 'Registrar paso' }).click();
}

async function abrirInstancia(page: Page, descripcion: string): Promise<void> {
  await irABandeja(page);
  await page.getByRole('tab', { name: 'Todas' }).click();
  await page.getByRole('button', { name: new RegExp(descripcion) }).click();
}

export async function recorrerCriterio(page: Page, acceso: Acceso): Promise<void> {
  await test.step('1. Ana ingresa y enrola el TOTP en «Cuenta»', async () => {
    await acceso.ingresar(page, 'ana');
    await acceso.enrolarTotp(page, 'ana');
  });

  await test.step('2. Ana crea roles y los asigna; no puede asignarse uno a sí misma', async () => {
    await irA(page, 'Personas');
    await expect(page.getByRole('row').filter({ hasText: 'Bruno' })).toBeVisible();
    for (const rol of ['Solicitante', 'Jefe de área', 'Gerente financiero', 'Tesorería']) {
      await crearRolSiFalta(page, rol);
    }
    await asignarRol(page, 'Bruno', 'Solicitante');
    await asignarRol(page, 'Bruno', 'Tesorería');
    await expect(
      page
        .getByRole('row')
        .filter({ hasText: 'Bruno' })
        .locator('.pill', { hasText: 'Solicitante' }),
    ).toBeVisible();
    await asignarRol(page, 'Carla', 'Jefe de área');
    await asignarRol(page, 'Carla', 'Gerente financiero');
    await asignarRol(page, 'Diego', 'Tesorería');
    await expect(
      page.getByRole('row').filter({ hasText: 'Diego' }).locator('.pill', { hasText: 'Tesorería' }),
    ).toBeVisible();
    const propia = page.getByRole('row').filter({ has: page.getByText(/^Ana(\s|$)/) });
    await expect(propia).toContainText(
      'Sus propios roles y su membresía los cambia otro administrador.',
    );
    await expect(propia.getByLabel('Rol por asignar')).toHaveCount(0);
  });

  await test.step('3. Ana carga la matriz; un tramo superpuesto se rechaza y se corrige', async () => {
    await irA(page, 'Matriz de autoridad');
    await page.getByRole('button', { name: 'Agregar tramo' }).first().click();
    await fijarTramo(page, 1, '0', '5000', 'Jefe de área');
    await page.getByRole('button', { name: 'Agregar tramo' }).first().click();
    await fijarTramo(page, 2, '4000', '', 'Gerente financiero');
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Guardar' }).first()).toBeDisabled();
    await fijarTramo(page, 2, '5000', '', 'Gerente financiero');
    await page.getByRole('button', { name: 'Guardar' }).first().click();
    await expect(page.getByText('Matriz de costo guardada.')).toBeVisible();
  });

  await test.step('4. Ana diseña «Compra menor (fase 3)» desde cero y publica la v1', async () => {
    await irA(page, 'Flujos');
    await page.getByRole('button', { name: 'Nuevo flujo' }).click();
    await page.getByLabel('Nombre', { exact: true }).fill(FLUJO);
    await page.getByRole('button', { name: 'Crear flujo' }).click();
    await page
      .getByRole('row')
      .filter({ hasText: FLUJO })
      .getByRole('button', { name: 'Diseñar' })
      .click();
    await expect(page.getByRole('heading', { level: 2, name: 'Diseñador' })).toBeVisible();

    await agregarPaso(page, 'Manual', 'Solicitud');
    await page.getByLabel('Rol responsable').selectOption({ label: 'Solicitante' });
    await page.getByLabel('Evidencia exigida').fill('Solicitud de compra');

    await agregarPaso(page, 'Automático', 'Presupuesto');
    await page
      .getByLabel('Regla que aplica el sistema')
      .selectOption({ label: 'Verificar presupuesto' });

    await agregarPaso(page, 'Decisión', 'Aprobación');
    await page
      .getByLabel('Criterios de decisión')
      .fill('Importe, proveedor y presupuesto conformes.');

    await agregarPaso(page, 'Manual', 'Pago');
    await page.getByLabel('Rol responsable').selectOption({ label: 'Tesorería' });
    await page.getByLabel('Evidencia exigida').fill('Comprobante de pago');
    await page.getByLabel('Paso de pago').check();

    // Los controles se ven mientras se diseña: aún falta la bancarización, los impuestos y el registro.
    const validacion = page.locator('.panel', {
      has: page.getByRole('heading', { name: 'Validación del diseño' }),
    });
    await expect(validacion).toContainText('Hay un pago sin regla de bancarización previa.');
    await expect(validacion).toContainText('no termina en un paso de Registro');

    await agregarPaso(page, 'Automático', 'Bancarización');
    await page
      .getByLabel('Regla que aplica el sistema')
      .selectOption({ label: 'Control de bancarización' });
    await agregarPaso(page, 'Automático', 'Impuestos');
    await page
      .getByLabel('Regla que aplica el sistema')
      .selectOption({ label: 'Calcular impuestos y retenciones' });
    await agregarPaso(page, 'Registro', 'Registro');
    await page.getByLabel('Concepto').fill('Compra menor');
    await page.getByLabel('Cuenta sugerida al debe').fill('Gastos operativos');
    await page.getByLabel('Cuenta sugerida al haber').fill('Bancos');
    // Orden final: solicitud, presupuesto, bancarización, impuestos, aprobación, pago, registro.
    await page.getByRole('button', { name: 'Subir el paso 5' }).click();
    await page.getByRole('button', { name: 'Subir el paso 4' }).click();
    await page.getByRole('button', { name: 'Subir el paso 6' }).click();
    await page.getByRole('button', { name: 'Subir el paso 5' }).click();
    await expect(validacion).toContainText('El diseño cumple los controles de referencia.');

    await page.getByRole('button', { name: 'Publicar versión 1' }).click();
    await expect(page.getByText('Versión 1 publicada.')).toBeVisible();
    // Un diseño que cumple todos los controles se publica sin avisos.
    await expect(page.getByText('Avisos de la validación')).toHaveCount(0);
    await salir(page);
  });

  await test.step('5. Bruno enrola su TOTP e inicia dos instancias; la de efectivo se bloquea y se corrige', async () => {
    await acceso.ingresar(page, 'bruno');
    await acceso.enrolarTotp(page, 'bruno');
    await iniciarInstancia(page, {
      descripcion: 'Compra menor A',
      importe: '3200',
      medio: 'transferencia',
    });
    await registrarPasoManual(page, 'solicitud-a.txt');
    await expect(page.getByRole('heading', { name: 'Decisión: Aprobación' })).toBeVisible();
    // La huella de la evidencia queda en la bitácora; el archivo no se sube.
    await expect(page.getByLabel('Bitácora')).toContainText('solicitud-a.txt');

    await iniciarInstancia(page, {
      descripcion: 'Compra mayor B',
      importe: '61200',
      medio: 'efectivo',
    });
    await registrarPasoManual(page, 'solicitud-b.txt');
    await expect(page.getByRole('heading', { name: 'Corregir y reintentar' })).toBeVisible();
    await expect(
      page.locator('h3', { hasText: /^[A-Z]+-\d+/ }).getByText('Bloqueada'),
    ).toBeVisible();
    await page.getByLabel('Medio de pago').selectOption('transferencia');
    await page.getByLabel(/Fundamento/).fill('El pago se hará por transferencia bancaria.');
    await page.getByRole('button', { name: 'Corregir y reintentar' }).click();
    await expect(page.getByRole('heading', { name: 'Decisión: Aprobación' })).toBeVisible();
    await salir(page);
  });

  await test.step('6. Carla aprueba con fundamento; Bruno no puede pagar; Diego paga', async () => {
    await acceso.ingresar(page, 'carla');
    await acceso.enrolarTotp(page, 'carla');
    // Las dos instancias le corresponden a la vez.
    await irABandeja(page);
    await expect(page.getByRole('button', { name: /Compra menor A/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Compra mayor B/ })).toBeVisible();
    for (const descripcion of ['Compra menor A', 'Compra mayor B']) {
      await irABandeja(page);
      await expect(page.getByRole('tab', { name: 'Me corresponden' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
      await page.getByRole('button', { name: new RegExp(descripcion) }).click();
      await page.getByLabel(/Fundamento/).fill('Conforme a los criterios de la aprobación.');
      await page.getByRole('button', { name: 'Aprobar' }).click();
      await expect(page.getByRole('heading', { name: /Registrar el paso: Pago/ })).toBeVisible();
    }
    await salir(page);

    // Bruno tiene el rol de pago pero solicitó la compra: el motor rechaza por segregación de funciones.
    await acceso.ingresar(page, 'bruno');
    await abrirInstancia(page, 'Compra menor A');
    await expect(page.getByRole('heading', { name: /Registrar el paso: Pago/ })).toBeVisible();
    await registrarPasoManual(page, 'pago-indebido.txt');
    await expect(page.getByRole('alert')).toContainText(
      'Segregación de funciones: quien solicita no ejecuta el pago',
    );
    await salir(page);

    await acceso.ingresar(page, 'diego');
    for (const descripcion of ['Compra menor A', 'Compra mayor B']) {
      await abrirInstancia(page, descripcion);
      await expect(page.getByRole('heading', { name: /Registrar el paso: Pago/ })).toBeVisible();
      await registrarPasoManual(page, `pago-${descripcion.slice(-1).toLowerCase()}.txt`);
      await expect(
        page.locator('h3', { hasText: /^[A-Z]+-\d+/ }).getByText('Completada'),
      ).toBeVisible();
    }
    await salir(page);
  });

  await test.step('7. Las instancias quedan completadas con su registro; la cadena es íntegra', async () => {
    await acceso.ingresar(page, 'ana');
    await irABandeja(page);
    await page.getByRole('tab', { name: 'Todas' }).click();
    await expect(page.getByText(/Completadas: 2/)).toBeVisible();
    for (const descripcion of ['Compra menor A', 'Compra mayor B']) {
      await abrirInstancia(page, descripcion);
      await expect(page.getByLabel('Bitácora')).toContainText(/R-\d{4}/);
    }
    await irA(page, 'Panel');
    await page.getByRole('button', { name: 'Verificar integridad' }).click();
    await expect(page.getByText(/Cadena íntegra: \d+ acciones verificadas/)).toBeVisible();
    await capturar(page, 'panel-integridad');
    // D-b: el panel muestra los cambios de gobernanza de Ana.
    await expect(page.getByRole('row').filter({ hasText: 'Ana' }).first()).toBeVisible();
    await salir(page);
  });

  await test.step('8. Ana publica la v2; una instancia iniciada antes conserva la v1', async () => {
    await acceso.ingresar(page, 'bruno');
    await iniciarInstancia(page, {
      descripcion: 'Compra menor C',
      importe: '1000',
      medio: 'transferencia',
    });
    await registrarPasoManual(page, 'solicitud-c.txt');
    await expect(page.getByRole('heading', { name: 'Decisión: Aprobación' })).toBeVisible();
    await salir(page);

    await acceso.ingresar(page, 'ana');
    await irA(page, 'Flujos');
    await page
      .getByRole('row')
      .filter({ hasText: FLUJO })
      .getByRole('button', { name: 'Diseñar' })
      .click();
    await page.getByText('6. Pago', { exact: true }).click();
    await page.getByLabel('Nombre del paso').fill('Pago a proveedor');
    // La v2 también quita los criterios de la aprobación: la publicación sigue, con su aviso.
    await page.getByText('5. Aprobación', { exact: true }).click();
    await page.getByLabel('Criterios de decisión').fill('');
    await page.getByRole('button', { name: 'Publicar versión 2' }).click();
    await expect(page.getByText('Versión 2 publicada.')).toBeVisible();
    await expect(page.getByText('Avisos de la validación')).toBeVisible();
    await salir(page);

    await acceso.ingresar(page, 'bruno');
    await abrirInstancia(page, 'Compra menor C');
    const recorrido = page.getByRole('list', { name: 'Recorrido' });
    await expect(recorrido.getByText('Pago', { exact: true })).toBeVisible();
    await expect(recorrido).not.toContainText('Pago a proveedor');
    await capturar(page, 'instancia-conserva-v1');
  });
}
