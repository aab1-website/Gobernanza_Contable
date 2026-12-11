import type { QueryClient } from '@tanstack/react-query';

export interface AlmacenEmpresa {
  obtener(): string | null;
  /** Cambia de empresa y vacía la caché del cliente: nada de una empresa sirve a la otra. */
  seleccionar(empresaId: string | null): void;
  suscribir(oyente: () => void): () => void;
}

export function crearAlmacenEmpresa(queryClient: QueryClient): AlmacenEmpresa {
  let actual: string | null = null;
  const oyentes = new Set<() => void>();
  return {
    obtener: () => actual,
    seleccionar(empresaId) {
      if (empresaId === actual) return;
      actual = empresaId;
      queryClient.clear();
      oyentes.forEach((oyente) => {
        oyente();
      });
    },
    suscribir(oyente) {
      oyentes.add(oyente);
      return () => {
        oyentes.delete(oyente);
      };
    },
  };
}
