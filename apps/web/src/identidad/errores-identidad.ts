// Traducción de los códigos de error de Firebase Authentication a mensajes en español formal.

/** Error propio con un código de Firebase (por ejemplo, una reautenticación imposible). */
export class ErrorIdentidad extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

const MENSAJES: Readonly<Record<string, string>> = {
  'auth/invalid-credential': 'El correo o la contraseña no son correctos.',
  'auth/wrong-password': 'El correo o la contraseña no son correctos.',
  'auth/user-not-found': 'El correo o la contraseña no son correctos.',
  'auth/invalid-email': 'El correo no tiene un formato válido.',
  'auth/missing-password': 'Escriba la contraseña.',
  'auth/user-disabled':
    'Esta cuenta está desactivada. Consulte con el administrador de su empresa.',
  'auth/too-many-requests':
    'Se hicieron demasiados intentos. Espere unos minutos antes de volver a intentar.',
  'auth/network-request-failed': 'No hay conexión con el servicio de identidad. Revise su red.',
  'auth/popup-closed-by-user': 'Se cerró la ventana de Google antes de terminar el ingreso.',
  'auth/cancelled-popup-request': 'Ya hay una ventana de ingreso abierta.',
  'auth/popup-blocked':
    'El navegador bloqueó la ventana de Google. Permita las ventanas emergentes.',
  'auth/operation-not-allowed': 'El ingreso solo es posible por invitación.',
  'auth/admin-restricted-operation': 'El ingreso solo es posible por invitación.',
  'auth/unauthorized-domain': 'Este sitio no está autorizado para el ingreso con Google.',
  'auth/invalid-verification-code': 'El código no es correcto. Verifique el de su aplicación.',
  'auth/code-expired': 'El código venció. Escriba el vigente de su aplicación.',
  'auth/requires-recent-login':
    'Por seguridad, escriba su contraseña actual o vuelva a ingresar antes de continuar.',
  'auth/multi-factor-auth-required': 'Se requiere el código de verificación en dos pasos.',
  'auth/no-current-user': 'No hay una sesión iniciada.',
};

const MENSAJE_GENERICO = 'No fue posible completar el ingreso. Intente de nuevo.';

export function codigoDeError(error: unknown): string | null {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const { code } = error;
    return typeof code === 'string' ? code : null;
  }
  return null;
}

export function traducirErrorIdentidad(error: unknown): string {
  const codigo = codigoDeError(error);
  return (codigo !== null ? MENSAJES[codigo] : undefined) ?? MENSAJE_GENERICO;
}
