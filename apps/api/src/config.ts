import { z } from 'zod';

// Configuración por variables de entorno (CLAUDE.md: nunca por archivos con credenciales).
// `.env.example` documenta cada variable sin valores reales.

const ambientes = ['local', 'test', 'staging', 'production'] as const;

const esquema = z.object({
  APP_ENV: z.enum(ambientes).default('local'),
  APP_VERSION: z.string().min(1).default('desconocida'),
  COMMIT_SHA: z.string().min(1).default('desconocido'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  // Proyecto de Identity Platform: de él salen el emisor y la audiencia de los tokens de ID
  // (src/identidad.ts). Formato de los identificadores de proyecto de Google Cloud.
  IDP_PROYECTO: z.string().regex(/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/),
  PGHOST: z.string().min(1),
  PGPORT: z.coerce.number().int().min(1).max(65535).default(5432),
  PGDATABASE: z.string().min(1),
  PGUSER: z.string().min(1),
  PGPASSWORD: z.string().min(1),
  // Solo para desarrollo y pruebas: «disable» se rechaza en staging y producción.
  PGSSLMODE: z.enum(['require', 'disable']).default('require'),
  // App Check (bloque 20, src/app-check.ts): `apagado` no verifica; `observar` verifica y registra el
  // resultado sin bloquear; `exigir` rechaza con 401 lo que no traiga un token válido. En
  // producción no se admite `apagado`.
  APPCHECK_MODO: z.enum(['apagado', 'observar', 'exigir']).default('apagado'),
  // Número (no el identificador) del proyecto de Google Cloud: de él salen el emisor y la audiencia.
  APPCHECK_PROYECTO_NUMERO: z
    .string()
    .regex(/^[0-9]{1,20}$/)
    .optional(),
  // Identificadores de las apps web admitidas (la reclamación `sub` del token), separados por comas.
  APPCHECK_APP_IDS: z.string().min(1).max(2000).optional(),
  // Límites de tasa (src/limites.ts): por IP en memoria y por persona, empresa y decisiones en la base.
  LIMITES_TASA: z.enum(['activo', 'apagado']).default('activo'),
  // Entradas de `X-Forwarded-For` que añade infraestructura propia (Cloud Run directo: 1).
  IP_SALTOS_PROXY: z.coerce.number().int().min(0).max(3).default(1),
});

export type Ambiente = (typeof ambientes)[number];

export type ModoAppCheck = 'apagado' | 'observar' | 'exigir';

export interface Configuracion {
  readonly ambiente: Ambiente;
  readonly version: string;
  readonly commit: string;
  readonly puerto: number;
  readonly nivelRegistro: string;
  /** Proyecto de Identity Platform (`IDP_PROYECTO`). */
  readonly idpProyecto: string;
  readonly appCheck: {
    readonly modo: ModoAppCheck;
    /** Número del proyecto; `null` solo con el modo `apagado`. */
    readonly proyectoNumero: string | null;
    readonly appIds: readonly string[];
  };
  /** `LIMITES_TASA=activo`. */
  readonly limitesTasa: boolean;
  readonly ipSaltosProxy: number;
  readonly baseDatos: {
    readonly host: string;
    readonly puerto: number;
    readonly base: string;
    readonly usuario: string;
    readonly contrasena: string;
    readonly tls: boolean;
  };
}

/**
 * Valida el entorno y devuelve la configuración. Ante un error informa solo los nombres de
 * las variables inválidas, nunca sus valores (la contraseña no debe llegar al registro).
 */
export function cargarConfiguracion(entorno: Record<string, string | undefined>): Configuracion {
  const resultado = esquema.safeParse(entorno);
  if (!resultado.success) {
    const variables = [...new Set(resultado.error.issues.map((i) => String(i.path[0])))];
    throw new Error(`Configuración inválida; revise las variables: ${variables.join(', ')}`);
  }
  const e = resultado.data;
  const tls = e.PGSSLMODE === 'require';
  if (!tls && (e.APP_ENV === 'staging' || e.APP_ENV === 'production')) {
    throw new Error('Configuración inválida; revise las variables: PGSSLMODE');
  }
  // Con App Check activo hacen falta el número del proyecto y al menos una app admitida.
  const appIds = (e.APPCHECK_APP_IDS ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter((id) => id !== '');
  const problemas: string[] = [];
  if (e.APPCHECK_MODO === 'apagado' && e.APP_ENV === 'production') problemas.push('APPCHECK_MODO');
  if (e.APPCHECK_MODO !== 'apagado') {
    if (e.APPCHECK_PROYECTO_NUMERO === undefined) problemas.push('APPCHECK_PROYECTO_NUMERO');
    if (appIds.length === 0 || appIds.some((id) => !/^[A-Za-z0-9:_-]{1,128}$/.test(id))) {
      problemas.push('APPCHECK_APP_IDS');
    }
  }
  if (problemas.length > 0) {
    throw new Error(`Configuración inválida; revise las variables: ${problemas.join(', ')}`);
  }
  return {
    ambiente: e.APP_ENV,
    version: e.APP_VERSION,
    commit: e.COMMIT_SHA,
    puerto: e.PORT,
    nivelRegistro: e.LOG_LEVEL,
    idpProyecto: e.IDP_PROYECTO,
    appCheck: {
      modo: e.APPCHECK_MODO,
      proyectoNumero: e.APPCHECK_PROYECTO_NUMERO ?? null,
      appIds,
    },
    limitesTasa: e.LIMITES_TASA === 'activo',
    ipSaltosProxy: e.IP_SALTOS_PROXY,
    baseDatos: {
      host: e.PGHOST,
      puerto: e.PGPORT,
      base: e.PGDATABASE,
      usuario: e.PGUSER,
      contrasena: e.PGPASSWORD,
      tls,
    },
  };
}
