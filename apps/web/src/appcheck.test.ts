// @vitest-environment jsdom
import type { FirebaseApp } from '@firebase/app';
import { getToken, initializeAppCheck, ReCaptchaEnterpriseProvider } from '@firebase/app-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ESPERAS_REINTENTO_MS, iniciarAppCheck } from './appcheck';

vi.mock('@firebase/app-check', () => ({
  initializeAppCheck: vi.fn(() => ({ marca: 'app-check' })),
  getToken: vi.fn(),
  ReCaptchaEnterpriseProvider: vi.fn(),
}));

const app = {} as FirebaseApp;

describe('iniciarAppCheck', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('inicia App Check con reCAPTCHA Enterprise y renovación automática', () => {
    iniciarAppCheck(app, 'clave-del-sitio');
    expect(ReCaptchaEnterpriseProvider).toHaveBeenCalledWith('clave-del-sitio');
    expect(initializeAppCheck).toHaveBeenCalledWith(
      app,
      expect.objectContaining({ isTokenAutoRefreshEnabled: true }),
    );
  });

  it('entrega el token al primer intento', async () => {
    const esperar = vi.fn<(ms: number) => Promise<void>>(() => Promise.resolve());
    const obtener = iniciarAppCheck(app, 'c', esperar);
    vi.mocked(getToken).mockResolvedValueOnce({ token: 'tk' });
    expect(await obtener()).toBe('tk');
    expect(esperar).not.toHaveBeenCalled();
  });

  it('reintenta si falla y entrega el token del segundo intento', async () => {
    const esperar = vi.fn<(ms: number) => Promise<void>>(() => Promise.resolve());
    const obtener = iniciarAppCheck(app, 'c', esperar);
    vi.mocked(getToken)
      .mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'appCheck/recaptcha-error' }))
      .mockResolvedValueOnce({ token: 'tk2' });
    expect(await obtener()).toBe('tk2');
    expect(esperar).toHaveBeenCalledTimes(1);
    expect(esperar).toHaveBeenCalledWith(ESPERAS_REINTENTO_MS[0]);
  });

  it('tras tres fallos devuelve null y deja en la consola solo el código', async () => {
    const esperar = vi.fn<(ms: number) => Promise<void>>(() => Promise.resolve());
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const obtener = iniciarAppCheck(app, 'c', esperar);
    vi.mocked(getToken).mockRejectedValue(
      Object.assign(new Error('sin red'), { code: 'appCheck/fetch-network-error' }),
    );
    expect(await obtener()).toBeNull();
    expect(getToken).toHaveBeenCalledTimes(3);
    expect(esperar.mock.calls.map((c) => c[0])).toEqual([...ESPERAS_REINTENTO_MS]);
    expect(aviso).toHaveBeenCalledWith(
      'App Check: no se obtuvo el token (appCheck/fetch-network-error).',
    );
    aviso.mockRestore();
  });
});
