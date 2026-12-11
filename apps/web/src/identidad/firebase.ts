// Proveedor real sobre Firebase Authentication (SDK modular). Solo cablea el SDK; lo ejercita el
// E2E de staging (se excluye de la cobertura). La lógica de pantalla vive en el contrato.
import { initializeApp, type FirebaseApp } from '@firebase/app';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  TotpMultiFactorGenerator,
  getAuth,
  getMultiFactorResolver,
  multiFactor,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type MultiFactorError,
  type MultiFactorResolver,
  type TotpSecret,
  type User,
} from '@firebase/auth';
import type { ConfiguracionFirebase } from '../configuracion';
import { ErrorIdentidad, codigoDeError } from './errores-identidad';
import { crearEstado, type ProveedorIdentidad } from './proveedor';

const EMISOR_TOTP = 'Gobernanza Contable';
const AVISO_TRAS_ENROLAR =
  'Verificación en dos pasos activada. Ingrese de nuevo con el código de su aplicación.';

export function crearProveedorFirebase(config: ConfiguracionFirebase): {
  app: FirebaseApp;
  proveedor: ProveedorIdentidad;
} {
  const app = initializeApp({
    apiKey: config.claveApi,
    appId: config.idApp,
    projectId: config.proyecto,
    // Dominio ya autorizado en el cliente OAuth de Google.
    authDomain: `${config.proyecto}.firebaseapp.com`,
  });
  const auth = getAuth(app);
  const { estado$, fijar } = crearEstado({ tipo: 'cargando' });

  let resolver: MultiFactorResolver | null = null;
  let secretoPendiente: TotpSecret | null = null;
  let avisoPendiente: string | undefined;

  onAuthStateChanged(auth, (usuario) => {
    if (usuario) {
      resolver = null;
      fijar({ tipo: 'activo', correo: usuario.email ?? '' });
    } else if (resolver === null) {
      fijar(
        avisoPendiente === undefined
          ? { tipo: 'sinSesion' }
          : { tipo: 'sinSesion', aviso: avisoPendiente },
      );
      avisoPendiente = undefined;
    }
  });

  /** Ejecuta un ingreso; si Firebase exige el segundo factor, guarda el resolutor y lo pide. */
  async function ingresar(operacion: () => Promise<unknown>): Promise<void> {
    try {
      await operacion();
    } catch (error) {
      if (codigoDeError(error) !== 'auth/multi-factor-auth-required') throw error;
      resolver = getMultiFactorResolver(auth, error as MultiFactorError);
      fijar({ tipo: 'segundoFactor' });
    }
  }

  function usuarioActual(): User {
    if (auth.currentUser === null) throw new ErrorIdentidad('auth/no-current-user');
    return auth.currentUser;
  }

  async function reautenticar(usuario: User, clave: string | undefined): Promise<void> {
    if (usuario.providerData.some((dato) => dato.providerId === 'google.com')) {
      await reauthenticateWithPopup(usuario, new GoogleAuthProvider());
    } else if (clave !== undefined && clave !== '' && usuario.email !== null) {
      await reauthenticateWithCredential(
        usuario,
        EmailAuthProvider.credential(usuario.email, clave),
      );
    } else {
      throw new ErrorIdentidad('auth/requires-recent-login');
    }
  }

  const proveedor: ProveedorIdentidad = {
    estado$,
    ingresarConCorreo: (correo, clave) =>
      ingresar(() => signInWithEmailAndPassword(auth, correo, clave)),
    ingresarConGoogle: () => ingresar(() => signInWithPopup(auth, new GoogleAuthProvider())),
    async resolverTotp(codigo) {
      if (resolver === null) throw new ErrorIdentidad('auth/no-current-user');
      const pista = resolver.hints.find(
        (hint) => hint.factorId === TotpMultiFactorGenerator.FACTOR_ID,
      );
      if (pista === undefined) throw new ErrorIdentidad('auth/invalid-verification-code');
      const aserto = TotpMultiFactorGenerator.assertionForSignIn(pista.uid, codigo);
      await resolver.resolveSignIn(aserto);
      resolver = null;
    },
    async enrolarTotp(clave) {
      const usuario = usuarioActual();
      await reautenticar(usuario, clave);
      const sesion = await multiFactor(usuario).getSession();
      secretoPendiente = await TotpMultiFactorGenerator.generateSecret(sesion);
      return {
        secreto: secretoPendiente.secretKey,
        urlQr: secretoPendiente.generateQrCodeUrl(usuario.email ?? 'cuenta', EMISOR_TOTP),
      };
    },
    async confirmarEnrolamiento(codigo) {
      if (secretoPendiente === null) throw new ErrorIdentidad('auth/invalid-verification-code');
      const aserto = TotpMultiFactorGenerator.assertionForEnrollment(secretoPendiente, codigo);
      await multiFactor(usuarioActual()).enroll(aserto, EMISOR_TOTP);
      secretoPendiente = null;
      // El token vigente no trae `sign_in_second_factor`: se cierra la sesión y se ingresa de nuevo.
      avisoPendiente = AVISO_TRAS_ENROLAR;
      await signOut(auth);
    },
    async salir() {
      resolver = null;
      await signOut(auth);
      // Sin sesión de Firebase no hay evento: se cierra también la espera del segundo factor.
      if (auth.currentUser === null) fijar({ tipo: 'sinSesion' });
    },
    async tokenDeId() {
      return usuarioActual().getIdToken();
    },
  };
  return { app, proveedor };
}
