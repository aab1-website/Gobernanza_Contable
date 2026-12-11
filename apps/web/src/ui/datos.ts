import { useQuery } from '@tanstack/react-query';
import { useApi, useEmpresa } from '../api/contexto';
import { claveConsulta } from '../api/consultas';
import { datosOError } from '../api/errores';

/** Cabecera explícita: el tipo del contrato exige `X-Empresa-Id` en cada llamada. */
export function cabecera(empresaId: string | null): { 'X-Empresa-Id': string } {
  return { 'X-Empresa-Id': empresaId ?? '' };
}

export function useYo() {
  const api = useApi();
  const { empresaId } = useEmpresa();
  return useQuery({
    queryKey: claveConsulta(empresaId, 'yo'),
    enabled: empresaId !== null,
    queryFn: async () =>
      datosOError(await api.GET('/yo', { params: { header: cabecera(empresaId) } })),
  });
}

export function useFlujos() {
  const api = useApi();
  const { empresaId } = useEmpresa();
  return useQuery({
    queryKey: claveConsulta(empresaId, 'flujos'),
    enabled: empresaId !== null,
    queryFn: async () =>
      datosOError(await api.GET('/flujos', { params: { header: cabecera(empresaId) } })),
  });
}

export function useRoles() {
  const api = useApi();
  const { empresaId } = useEmpresa();
  return useQuery({
    queryKey: claveConsulta(empresaId, 'roles'),
    enabled: empresaId !== null,
    queryFn: async () =>
      datosOError(await api.GET('/roles', { params: { header: cabecera(empresaId) } })),
  });
}

export function useControles() {
  const api = useApi();
  const { empresaId } = useEmpresa();
  return useQuery({
    queryKey: claveConsulta(empresaId, 'controles'),
    enabled: empresaId !== null,
    queryFn: async () =>
      datosOError(await api.GET('/controles', { params: { header: cabecera(empresaId) } })),
  });
}
