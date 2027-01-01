import type { components } from '@gobernanza/contrato';
import {
  useInfiniteQuery,
  type InfiniteData,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useApi } from '../../api/contexto';
import { OPCIONES_DATOS_DE_CONTROL, claveConsulta } from '../../api/consultas';
import { datosOError } from '../../api/errores';

type PaginaInstancias = components['schemas']['PaginaInstancias'];
export type VistaBandeja = 'pendientes' | 'todas';
export type FiltroEstado = '' | 'en_curso' | 'bloqueada' | 'rechazada' | 'completada';

/** Bandeja paginada con el cursor opaco del servidor. Datos de control: sin caché. */
export function useBandeja(
  empresaId: string | null,
  vista: VistaBandeja,
  estado: FiltroEstado,
  limite = 20,
) {
  const api = useApi();
  return useInfiniteQuery<
    PaginaInstancias,
    Error,
    InfiniteData<PaginaInstancias, string>,
    readonly unknown[],
    string
  >({
    ...OPCIONES_DATOS_DE_CONTROL,
    queryKey: claveConsulta(empresaId, 'instancias', vista, estado, limite),
    enabled: empresaId !== null,
    initialPageParam: '' as string,
    getNextPageParam: (pagina) => pagina.siguienteCursor ?? undefined,
    queryFn: async ({ pageParam }): Promise<PaginaInstancias> =>
      datosOError(
        await api.GET('/instancias', {
          params: {
            header: { 'X-Empresa-Id': empresaId ?? '' },
            query: {
              vista,
              limite,
              ...(vista === 'todas' && estado !== '' ? { estado } : {}),
              ...(pageParam !== '' ? { cursor: pageParam } : {}),
            },
          },
        }),
      ),
  });
}

export function useFlujos(empresaId: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: claveConsulta(empresaId, 'flujos'),
    enabled: empresaId !== null,
    queryFn: async () =>
      datosOError(
        await api.GET('/flujos', { params: { header: { 'X-Empresa-Id': empresaId ?? '' } } }),
      ),
  });
}

export function useInstancia(empresaId: string | null, id: string) {
  const api = useApi();
  return useQuery({
    ...OPCIONES_DATOS_DE_CONTROL,
    queryKey: claveConsulta(empresaId, 'instancia', id),
    enabled: empresaId !== null,
    queryFn: async () =>
      datosOError(
        await api.GET('/instancias/{instanciaId}', {
          params: { header: { 'X-Empresa-Id': empresaId ?? '' }, path: { instanciaId: id } },
        }),
      ),
  });
}

export function useAcciones(empresaId: string | null, id: string) {
  const api = useApi();
  return useQuery({
    ...OPCIONES_DATOS_DE_CONTROL,
    queryKey: claveConsulta(empresaId, 'instancia', id, 'acciones'),
    enabled: empresaId !== null,
    queryFn: async () =>
      datosOError(
        await api.GET('/instancias/{instanciaId}/acciones', {
          params: { header: { 'X-Empresa-Id': empresaId ?? '' }, path: { instanciaId: id } },
        }),
      ),
  });
}

/** Recorrido de la versión con la que nació la instancia (el diseño publicado no cambia). */
export function useVersion(
  empresaId: string | null,
  flujoId: string | undefined,
  version?: number,
) {
  const api = useApi();
  return useQuery({
    queryKey: claveConsulta(empresaId, 'flujo', flujoId, 'version', version),
    enabled: empresaId !== null && flujoId !== undefined && version !== undefined,
    queryFn: async () =>
      datosOError(
        await api.GET('/flujos/{flujoId}/versiones/{version}', {
          params: {
            header: { 'X-Empresa-Id': empresaId ?? '' },
            path: { flujoId: flujoId ?? '', version: version ?? 0 },
          },
        }),
      ),
  });
}

/** Tras cualquier acción sobre una instancia se recargan la bandeja y el detalle. */
export function useRecargarInstancias() {
  const cliente = useQueryClient();
  // La empresa es la capturada al iniciar la acción, no la elegida al terminar.
  return (empresaId: string | null) =>
    cliente
      .invalidateQueries({ queryKey: [empresaId, 'instancias'] })
      .then(() => cliente.invalidateQueries({ queryKey: [empresaId, 'instancia'] }));
}
