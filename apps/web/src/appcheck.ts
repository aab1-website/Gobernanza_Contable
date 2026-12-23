import type { FirebaseApp } from '@firebase/app';
import { getToken, initializeAppCheck, ReCaptchaEnterpriseProvider } from '@firebase/app-check';

/** Esperas antes del segundo y del tercer intento de obtener el token. */
export const ESPERAS_REINTENTO_MS: readonly number[] = [500, 1500];

/**
 * Inicia App Check con reCAPTCHA Enterprise y devuelve la función que entrega el token para la
 * cabecera `X-Firebase-AppCheck`. En el modo e2e no se llama.
 *
 * Si `getToken` falla, se reintenta dos veces (tras 0,5 s y 1,5 s): en staging, del 11 al 19 de
 * diciembre de 2026, las dos primeras solicitudes de algunos ingresos salieron sin el token
 * (`sin_cabecera` en el modo observar), y con `exigir` habrían dado 401 al abrir la página. Si los
 * tres intentos fallan, devuelve `null` y la solicitud sigue sin la cabecera (la API decide). En la
 * consola queda solo el código del error, nunca un token.
 */
export function iniciarAppCheck(
  app: FirebaseApp,
  claveSitio: string,
  esperar: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): () => Promise<string | null> {
  const appCheck = initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(claveSitio),
    isTokenAutoRefreshEnabled: true,
  });
  return async () => {
    let codigo = 'desconocido';
    for (let intento = 0; intento <= ESPERAS_REINTENTO_MS.length; intento++) {
      if (intento > 0) await esperar(ESPERAS_REINTENTO_MS[intento - 1] ?? 0);
      try {
        return (await getToken(appCheck)).token;
      } catch (error) {
        const c = (error as { code?: unknown } | null)?.code;
        codigo = typeof c === 'string' ? c : 'desconocido';
      }
    }
    console.warn(`App Check: no se obtuvo el token (${codigo}).`);
    return null;
  };
}
