// @vitest-environment jsdom
import type { FirebaseApp } from '@firebase/app';
import { getToken, initializeAppCheck, ReCaptchaEnterpriseProvider } from '@firebase/app-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { iniciarAppCheck } from './appcheck';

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

  it('entrega el token y, si falla, null', async () => {
    const obtener = iniciarAppCheck(app, 'c');
    vi.mocked(getToken).mockResolvedValueOnce({ token: 'tk' });
    expect(await obtener()).toBe('tk');
    vi.mocked(getToken).mockRejectedValueOnce(new Error('sin red'));
    expect(await obtener()).toBeNull();
  });
});
