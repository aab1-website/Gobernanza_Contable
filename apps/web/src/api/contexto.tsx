import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import type { AlmacenEmpresa } from '../empresa/almacen';
import type { ClienteApi } from './cliente';

interface ValorApi {
  cliente: ClienteApi;
  almacen: AlmacenEmpresa;
}

/** Empresa elegida, o `null` si no hay proveedor (usado por las mutaciones). */
export function useEmpresaIdOpcional(): () => string | null {
  const valor = useContext(ContextoApi);
  return valor === null ? () => null : valor.almacen.obtener;
}

const ContextoApi = createContext<ValorApi | null>(null);

export function ApiProvider({ cliente, almacen, children }: ValorApi & { children: ReactNode }) {
  return <ContextoApi value={{ cliente, almacen }}>{children}</ContextoApi>;
}

function useValorApi(): ValorApi {
  const valor = useContext(ContextoApi);
  if (valor === null) throw new Error('Falta el ApiProvider.');
  return valor;
}

export function useApi(): ClienteApi {
  return useValorApi().cliente;
}

/** Empresa elegida y la función para cambiarla (vacía la caché). */
export function useEmpresa(): {
  empresaId: string | null;
  seleccionar: (empresaId: string | null) => void;
} {
  const { almacen } = useValorApi();
  const empresaId = useSyncExternalStore(almacen.suscribir, almacen.obtener);
  return { empresaId, seleccionar: almacen.seleccionar };
}
