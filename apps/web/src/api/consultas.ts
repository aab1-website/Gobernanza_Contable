import { QueryClient, useMutation } from '@tanstack/react-query';
import { esErrorDeRed } from './errores';

/** Toda clave de consulta empieza por la empresa: la caché nunca mezcla datos de dos empresas. */
export function claveConsulta(
  empresaId: string | null,
  ...partes: readonly unknown[]
): readonly unknown[] {
  return [empresaId, ...partes];
}

/**
 * Datos de control (instancias, acciones, bandeja, integridad y cambios): nunca se reutilizan
 * de la caché y se recargan al volver a la pestaña.
 */
export const OPCIONES_DATOS_DE_CONTROL = {
  staleTime: 0,
  gcTime: 0,
  refetchOnWindowFocus: 'always',
} as const;

export const RETRASO_REINTENTO_MS = 500;

/** Una mutación se reintenta una sola vez y solo ante un error de red. */
export function reintentarSoloRed(intentos: number, error: unknown): boolean {
  return intentos < 1 && esErrorDeRed(error);
}

export function crearQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      mutations: { retry: reintentarSoloRed, retryDelay: RETRASO_REINTENTO_MS },
    },
  });
}

interface AccionConClave<V> {
  variables: V;
  claveIdempotencia: string;
}

/**
 * Mutación con `Idempotency-Key`: la clave se genera una vez por acción de la persona
 * (`mutar`) y la reutilizan todos los intentos de esa acción.
 */
export function useMutacionApi<V, R>(
  ejecutar: (variables: V, claveIdempotencia: string) => Promise<R>,
) {
  const mutacion = useMutation<R, Error, AccionConClave<V>>({
    mutationFn: ({ variables, claveIdempotencia }) => ejecutar(variables, claveIdempotencia),
  });
  return {
    mutacion,
    mutar: (variables: V) => {
      mutacion.mutate({ variables, claveIdempotencia: crypto.randomUUID() });
    },
  };
}
