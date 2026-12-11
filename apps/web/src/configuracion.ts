// Configuración pública de Firebase, tomada de las variables VITE_* al compilar. Ningún valor
// real vive en el código: se documentan en `apps/web/.env.example`.

export interface ConfiguracionFirebase {
  proyecto: string;
  claveApi: string;
  idApp: string;
  claveSitioRecaptcha: string;
}

type Entorno = Readonly<Record<string, string | undefined>>;

const VARIABLES = {
  proyecto: 'VITE_FIREBASE_PROJECT_ID',
  claveApi: 'VITE_FIREBASE_API_KEY',
  idApp: 'VITE_FIREBASE_APP_ID',
  claveSitioRecaptcha: 'VITE_RECAPTCHA_SITE_KEY',
} as const;

/** Lee la configuración; lanza un error que nombra las variables que faltan (nunca sus valores). */
export function leerConfiguracion(entorno: Entorno): ConfiguracionFirebase {
  const faltan = Object.values(VARIABLES).filter((nombre) => !entorno[nombre]);
  if (faltan.length > 0) {
    throw new Error(`Falta configurar: ${faltan.join(', ')}.`);
  }
  const valor = (nombre: string): string => entorno[nombre] ?? '';
  return {
    proyecto: valor(VARIABLES.proyecto),
    claveApi: valor(VARIABLES.claveApi),
    idApp: valor(VARIABLES.idApp),
    claveSitioRecaptcha: valor(VARIABLES.claveSitioRecaptcha),
  };
}
