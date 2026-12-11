// @vitest-environment jsdom
import * as auth from '@firebase/auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { crearProveedorFirebase } from './firebase';

// El SDK se simula por completo: aquí se prueba el flujo del proveedor, no a Firebase.
const estado = vi.hoisted(() => ({
  currentUser: null as null | Record<string, unknown>,
  oyente: null as null | ((usuario: unknown) => void),
}));

vi.mock('@firebase/app', () => ({ initializeApp: vi.fn(() => ({ nombre: 'app' })) }));
vi.mock('@firebase/auth', () => ({
  getAuth: vi.fn(() => estado),
  onAuthStateChanged: vi.fn((_: unknown, oyente: (usuario: unknown) => void) => {
    estado.oyente = oyente;
  }),
  signInWithEmailAndPassword: vi.fn(),
  signInWithPopup: vi.fn(),
  signOut: vi.fn(() => {
    estado.currentUser = null;
    estado.oyente?.(null);
    return Promise.resolve();
  }),
  getMultiFactorResolver: vi.fn(),
  multiFactor: vi.fn(),
  reauthenticateWithCredential: vi.fn(() => Promise.resolve()),
  reauthenticateWithPopup: vi.fn(() => Promise.resolve()),
  GoogleAuthProvider: vi.fn(),
  EmailAuthProvider: { credential: vi.fn(() => 'credencial') },
  TotpMultiFactorGenerator: {
    FACTOR_ID: 'totp',
    assertionForSignIn: vi.fn(() => 'aserto-ingreso'),
    assertionForEnrollment: vi.fn(() => 'aserto-enrolamiento'),
    generateSecret: vi.fn(),
  },
}));

const CONFIG = { proyecto: 'demo', claveApi: 'k', idApp: 'a', claveSitioRecaptcha: 's' };

function errorMfa() {
  return Object.assign(new Error('mfa'), { code: 'auth/multi-factor-auth-required' });
}

describe('proveedor de Firebase (SDK simulado)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    estado.currentUser = null;
  });

  it('el estado sigue a Firebase: activo con sesión, sin sesión sin ella', () => {
    const { proveedor } = crearProveedorFirebase(CONFIG);
    expect(proveedor.estado$.actual().tipo).toBe('cargando');
    estado.oyente?.({ email: 'ana@ejemplo.test' });
    expect(proveedor.estado$.actual()).toEqual({ tipo: 'activo', correo: 'ana@ejemplo.test' });
    estado.oyente?.(null);
    expect(proveedor.estado$.actual()).toEqual({ tipo: 'sinSesion' });
  });

  it('el ingreso pide el código si Firebase exige el segundo factor y lo resuelve', async () => {
    const resolveSignIn = vi.fn(() => Promise.resolve());
    vi.mocked(auth.signInWithEmailAndPassword).mockRejectedValueOnce(errorMfa());
    vi.mocked(auth.getMultiFactorResolver).mockReturnValueOnce({
      hints: [
        { factorId: 'otro', uid: 'x' },
        { factorId: 'totp', uid: 'huella-1' },
      ],
      resolveSignIn,
    } as never);
    const { proveedor } = crearProveedorFirebase(CONFIG);

    await proveedor.ingresarConCorreo('ana@ejemplo.test', 'clave');
    expect(proveedor.estado$.actual()).toEqual({ tipo: 'segundoFactor' });

    await proveedor.resolverTotp('123456');
    expect(auth.TotpMultiFactorGenerator.assertionForSignIn).toHaveBeenCalledWith(
      'huella-1',
      '123456',
    );
    expect(resolveSignIn).toHaveBeenCalledWith('aserto-ingreso');
  });

  it('el ingreso con Google también pasa por el segundo factor; otros errores se propagan', async () => {
    vi.mocked(auth.signInWithPopup).mockRejectedValueOnce(errorMfa());
    vi.mocked(auth.getMultiFactorResolver).mockReturnValueOnce({
      hints: [],
      resolveSignIn: vi.fn(),
    } as never);
    const { proveedor } = crearProveedorFirebase(CONFIG);
    await proveedor.ingresarConGoogle();
    expect(proveedor.estado$.actual().tipo).toBe('segundoFactor');
    // Sin pista TOTP no se puede resolver.
    await expect(proveedor.resolverTotp('1')).rejects.toMatchObject({
      code: 'auth/invalid-verification-code',
    });

    const malo = Object.assign(new Error('x'), { code: 'auth/invalid-credential' });
    vi.mocked(auth.signInWithEmailAndPassword).mockRejectedValueOnce(malo);
    await expect(proveedor.ingresarConCorreo('a@b.c', 'x')).rejects.toBe(malo);
  });

  it('sin segundo factor pendiente no hay nada que resolver', async () => {
    const { proveedor } = crearProveedorFirebase(CONFIG);
    await expect(proveedor.resolverTotp('1')).rejects.toMatchObject({
      code: 'auth/no-current-user',
    });
  });

  it('enrolar: reautentica, genera el secreto y el QR; confirmar cierra la sesión', async () => {
    const enroll = vi.fn(() => Promise.resolve());
    const usuario = {
      email: 'ana@ejemplo.test',
      providerData: [{ providerId: 'password' }],
      getIdToken: vi.fn(() => Promise.resolve('tk')),
    };
    estado.currentUser = usuario;
    vi.mocked(auth.multiFactor).mockReturnValue({
      getSession: () => Promise.resolve('sesion'),
      enroll,
    } as never);
    const secreto = {
      secretKey: 'CLAVESECRETA',
      generateQrCodeUrl: vi.fn(() => 'otpauth://totp/x'),
    };
    vi.mocked(auth.TotpMultiFactorGenerator.generateSecret).mockResolvedValueOnce(secreto as never);
    const { proveedor } = crearProveedorFirebase(CONFIG);

    expect(await proveedor.tokenDeId()).toBe('tk');
    const datos = await proveedor.enrolarTotp('clave-actual');
    expect(auth.EmailAuthProvider.credential).toHaveBeenCalledWith(
      'ana@ejemplo.test',
      'clave-actual',
    );
    expect(auth.reauthenticateWithCredential).toHaveBeenCalled();
    expect(secreto.generateQrCodeUrl).toHaveBeenCalledWith(
      'ana@ejemplo.test',
      'Gobernanza Contable',
    );
    expect(datos).toEqual({ secreto: 'CLAVESECRETA', urlQr: 'otpauth://totp/x' });

    await proveedor.confirmarEnrolamiento('654321');
    expect(auth.TotpMultiFactorGenerator.assertionForEnrollment).toHaveBeenCalledWith(
      secreto,
      '654321',
    );
    expect(enroll).toHaveBeenCalledWith('aserto-enrolamiento', 'Gobernanza Contable');
    expect(auth.signOut).toHaveBeenCalled();
    const final = proveedor.estado$.actual();
    expect(final.tipo).toBe('sinSesion');
    expect(final.tipo === 'sinSesion' && final.aviso).toContain('Ingrese de nuevo');
  });

  it('enrolar con Google reautentica con la ventana; sin contraseña pide ingresar de nuevo', async () => {
    estado.currentUser = { email: 'g@ejemplo.test', providerData: [{ providerId: 'google.com' }] };
    vi.mocked(auth.multiFactor).mockReturnValue({
      getSession: () => Promise.resolve('s'),
    } as never);
    vi.mocked(auth.TotpMultiFactorGenerator.generateSecret).mockResolvedValueOnce({
      secretKey: 'K',
      generateQrCodeUrl: () => 'u',
    } as never);
    const { proveedor } = crearProveedorFirebase(CONFIG);
    await proveedor.enrolarTotp();
    expect(auth.reauthenticateWithPopup).toHaveBeenCalled();

    estado.currentUser = { email: 'p@ejemplo.test', providerData: [{ providerId: 'password' }] };
    await expect(proveedor.enrolarTotp()).rejects.toMatchObject({
      code: 'auth/requires-recent-login',
    });
  });

  it('confirmar sin enrolar y enrolar sin sesión fallan; salir cierra la espera', async () => {
    const { proveedor } = crearProveedorFirebase(CONFIG);
    await expect(proveedor.confirmarEnrolamiento('1')).rejects.toMatchObject({
      code: 'auth/invalid-verification-code',
    });
    await expect(proveedor.enrolarTotp()).rejects.toMatchObject({ code: 'auth/no-current-user' });
    await expect(proveedor.tokenDeId()).rejects.toMatchObject({ code: 'auth/no-current-user' });

    vi.mocked(auth.signInWithPopup).mockRejectedValueOnce(errorMfa());
    vi.mocked(auth.getMultiFactorResolver).mockReturnValueOnce({ hints: [] } as never);
    await proveedor.ingresarConGoogle();
    await proveedor.salir();
    expect(proveedor.estado$.actual().tipo).toBe('sinSesion');
  });
});
