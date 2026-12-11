import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import type { EstadoIdentidad, ProveedorIdentidad } from './proveedor';

const ContextoIdentidad = createContext<ProveedorIdentidad | null>(null);

export function IdentidadProvider({
  proveedor,
  children,
}: {
  proveedor: ProveedorIdentidad;
  children: ReactNode;
}) {
  return <ContextoIdentidad value={proveedor}>{children}</ContextoIdentidad>;
}

export function useProveedorIdentidad(): ProveedorIdentidad {
  const proveedor = useContext(ContextoIdentidad);
  if (proveedor === null) throw new Error('Falta el IdentidadProvider.');
  return proveedor;
}

export function useEstadoIdentidad(): EstadoIdentidad {
  const { estado$ } = useProveedorIdentidad();
  return useSyncExternalStore(estado$.suscribir, estado$.actual);
}
