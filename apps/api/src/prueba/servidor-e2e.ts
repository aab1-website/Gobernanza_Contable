import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { construirApp } from '../app.js';
import { crearBaseDatos } from '../base-datos.js';
import { cargarConfiguracion } from '../config.js';
import { crearVerificador } from '../identidad.js';

// Servidor del E2E del CI (bloque 25). NO es parte de la imagen: `tsconfig.build.json` excluye
// `src/prueba/`. Es la API real (`construirApp`, la base y la seguridad a nivel de fila) con una única
// diferencia: la identidad se verifica con claves de este proceso y `POST /__prueba/token` acuña el
// token de ID de una persona sembrada por `db/pruebas/preparar_e2e.sh`. Nunca contacta a Google.
//
// Arranque (desde la raíz): node --experimental-transform-types --import ./apps/api/src/prueba/registrar-cargador.mjs apps/api/src/prueba/servidor-e2e.ts
// (transform-types: los fuentes usan propiedades de parámetro, que el modo solo-borrar no admite.)
// Variables: las de la API (`.env.example`) con APP_ENV=local o test; App Check se fuerza a `apagado`.

const entorno: Record<string, string | undefined> = { ...process.env, APPCHECK_MODO: 'apagado' };
if (entorno['APP_ENV'] !== 'local' && entorno['APP_ENV'] !== 'test') {
  console.error('servidor-e2e solo arranca con APP_ENV=local o APP_ENV=test.');
  process.exit(1);
}
const config = cargarConfiguracion(entorno);

const { publicKey, privateKey } = await generateKeyPair('RS256');
const jwk = { ...(await exportJWK(publicKey)), kid: 'clave-e2e', alg: 'RS256', use: 'sig' };

async function acunarToken(sub: string, totp: boolean): Promise<string> {
  const ahora = Math.floor(Date.now() / 1000);
  return new SignJWT({
    auth_time: ahora - 5,
    firebase: {
      identities: {},
      sign_in_provider: 'password',
      ...(totp ? { sign_in_second_factor: 'totp' } : {}),
    },
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'clave-e2e' })
    .setIssuer(`https://securetoken.google.com/${config.idpProyecto}`)
    .setAudience(config.idpProyecto)
    .setIssuedAt(ahora - 5)
    .setExpirationTime(ahora + 3600)
    .setSubject(sub)
    .sign(privateKey);
}

const baseDatos = crearBaseDatos(config);
const app = construirApp({
  config,
  baseDatos,
  verificador: crearVerificador({
    proyecto: config.idpProyecto,
    jwks: createLocalJWKSet({ keys: [jwk] }),
  }),
});

// Contrato con `apps/web/src/identidad/prueba.ts`: POST /__prueba/token {sub, totp} -> {token}.
// Solo se aceptan los `sub` de las personas de prueba (`e2e-<nombre>`).
app.post(
  '/__prueba/token',
  {
    config: { publica: true },
    schema: {
      body: {
        type: 'object',
        properties: {
          sub: { type: 'string', pattern: '^e2e-[a-z]{1,32}$' },
          totp: { type: 'boolean' },
        },
        required: ['sub', 'totp'],
        additionalProperties: false,
      },
      response: {
        200: { type: 'object', properties: { token: { type: 'string' } }, required: ['token'] },
      },
    },
  },
  async (solicitud) => {
    const { sub, totp } = solicitud.body as { sub: string; totp: boolean };
    return { token: await acunarToken(sub, totp) };
  },
);

const cerrar = (): void => {
  void app.close().then(() => process.exit(0));
};
process.on('SIGTERM', cerrar);
process.on('SIGINT', cerrar);

await app.listen({ port: config.puerto, host: '127.0.0.1' });
