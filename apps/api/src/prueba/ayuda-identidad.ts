import { SignJWT, generateKeyPair, type JWTVerifyGetKey } from 'jose';

// Ayuda solo para pruebas (excluida de la imagen y de la cobertura): emite tokens de ID con claves
// RSA generadas en la prueba, sin red, con la forma de los de Identity Platform.

export const PROYECTO_PRUEBA = 'proyecto-de-prueba';

type Clave = Awaited<ReturnType<typeof generateKeyPair>>['privateKey'] | Uint8Array;

export interface OpcionesToken {
  readonly alg?: string;
  readonly clave?: Clave;
  readonly iss?: string;
  readonly aud?: string | string[];
  readonly sub?: string;
  /** Segundos desde ahora; por defecto, vence en 1 hora. */
  readonly expiraEn?: number;
  /** Segundos desde ahora; por defecto, emitido hace 10 s. */
  readonly emitidoEn?: number;
  /** Segundos desde ahora; por defecto, hace 10 s. `null` omite la reclamación. */
  readonly authTime?: number | null;
  /** Reclamación `firebase`; por defecto `{ identities: {}, sign_in_provider: 'password' }`. `null` la omite. */
  readonly firebase?: Record<string, unknown> | null;
}

export interface EmisorPrueba {
  /** Fuente de claves para `crearVerificador({ jwks })`: solo conoce la clave pública de este emisor. */
  readonly jwks: JWTVerifyGetKey;
  /** Firma un token; sin opciones, es válido para `PROYECTO_PRUEBA`. */
  firmar(opciones?: OpcionesToken): Promise<string>;
  /** Clave privada ajena, para probar firmas que no son del emisor. */
  claveAjena(): Promise<Clave>;
}

export async function crearEmisorPrueba(proyecto: string = PROYECTO_PRUEBA): Promise<EmisorPrueba> {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  return {
    jwks: async () => publicKey,
    async firmar(o = {}) {
      const ahora = Math.floor(Date.now() / 1000);
      const jwt = new SignJWT({
        ...(o.authTime === null ? {} : { auth_time: ahora + (o.authTime ?? -10) }),
        ...(o.firebase === null
          ? {}
          : { firebase: o.firebase ?? { identities: {}, sign_in_provider: 'password' } }),
      })
        .setProtectedHeader({ alg: o.alg ?? 'RS256', kid: 'clave-1' })
        .setIssuer(o.iss ?? `https://securetoken.google.com/${proyecto}`)
        .setAudience(o.aud ?? proyecto)
        .setIssuedAt(ahora + (o.emitidoEn ?? -10))
        .setExpirationTime(ahora + (o.expiraEn ?? 3600))
        .setSubject(o.sub ?? 'sub-a');
      return jwt.sign(o.clave ?? privateKey);
    },
    async claveAjena() {
      return (await generateKeyPair('RS256')).privateKey;
    },
  };
}

/** Token sin firma (`alg: none`), armado a mano porque jose se niega a emitirlo. */
export function tokenSinFirma(proyecto: string = PROYECTO_PRUEBA): string {
  const codificar = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const ahora = Math.floor(Date.now() / 1000);
  return `${codificar({ alg: 'none', typ: 'JWT' })}.${codificar({
    iss: `https://securetoken.google.com/${proyecto}`,
    aud: proyecto,
    sub: 'sub-a',
    iat: ahora - 10,
    auth_time: ahora - 10,
    exp: ahora + 3600,
  })}.`;
}
