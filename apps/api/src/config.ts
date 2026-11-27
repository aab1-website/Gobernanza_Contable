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
});

export type Ambiente = (typeof ambientes)[number];

export interface Configuracion {
  readonly ambiente: Ambiente;
  readonly version: string;
  readonly commit: string;
  readonly puerto: number;
  readonly nivelRegistro: string;
  /** Proyecto de Identity Platform (`IDP_PROYECTO`). */
  readonly idpProyecto: string;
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
  return {
    ambiente: e.APP_ENV,
    version: e.APP_VERSION,
    commit: e.COMMIT_SHA,
    puerto: e.PORT,
    nivelRegistro: e.LOG_LEVEL,
    idpProyecto: e.IDP_PROYECTO,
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
