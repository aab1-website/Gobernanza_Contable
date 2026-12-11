import type { FirebaseApp } from '@firebase/app';
import { getToken, initializeAppCheck, ReCaptchaEnterpriseProvider } from '@firebase/app-check';

/**
 * Inicia App Check con reCAPTCHA Enterprise y devuelve la función que entrega el token para la
 * cabecera `X-Firebase-AppCheck`. Si no se puede obtener (modo `observar` de la API), devuelve
 * `null` y la solicitud sigue sin la cabecera. En el modo `e2e` no se llama.
 */
export function iniciarAppCheck(
  app: FirebaseApp,
  claveSitio: string,
): () => Promise<string | null> {
  const appCheck = initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(claveSitio),
    isTokenAutoRefreshEnabled: true,
  });
  return async () => {
    try {
      return (await getToken(appCheck)).token;
    } catch {
      return null;
    }
  };
}
