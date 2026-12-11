// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { leerConfiguracion } from './configuracion';

describe('leerConfiguracion', () => {
  it('lee las cuatro variables', () => {
    expect(
      leerConfiguracion({
        VITE_FIREBASE_PROJECT_ID: 'proyecto',
        VITE_FIREBASE_API_KEY: 'api',
        VITE_FIREBASE_APP_ID: 'app',
        VITE_RECAPTCHA_SITE_KEY: 'sitio',
      }),
    ).toEqual({
      proyecto: 'proyecto',
      claveApi: 'api',
      idApp: 'app',
      claveSitioRecaptcha: 'sitio',
    });
  });

  it('nombra las variables que faltan, sin valores', () => {
    expect(() =>
      leerConfiguracion({ VITE_FIREBASE_PROJECT_ID: 'p', VITE_FIREBASE_API_KEY: '' }),
    ).toThrow(
      'Falta configurar: VITE_FIREBASE_API_KEY, VITE_FIREBASE_APP_ID, VITE_RECAPTCHA_SITE_KEY.',
    );
  });
});
