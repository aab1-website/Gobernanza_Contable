import { useSyncExternalStore } from 'react';

// Enrutador por hash, sin dependencia. Las vistas son las del prototipo (prototipo/index.html).

export interface Vista {
  id: string;
  titulo: string;
  /** Vista que se muestra en la navegación pero aún no existe. */
  deshabilitada?: boolean;
}

export const VISTAS = [
  { id: 'panel', titulo: 'Panel' },
  { id: 'flujos', titulo: 'Flujos' },
  { id: 'disenador', titulo: 'Diseñador' },
  { id: 'matriz', titulo: 'Matriz de autoridad' },
  { id: 'ejecucion', titulo: 'Ejecución' },
  { id: 'tabla', titulo: 'Tabla unificada', deshabilitada: true },
  { id: 'traza', titulo: 'Trazabilidad', deshabilitada: true },
  { id: 'parametros', titulo: 'Parámetros' },
  { id: 'personas', titulo: 'Personas' },
  { id: 'cuenta', titulo: 'Cuenta' },
  { id: 'manual', titulo: 'Manual' },
] as const satisfies readonly Vista[];

export type IdVista = (typeof VISTAS)[number]['id'];

/** Título visible de una vista. */
export function tituloDeVista(id: IdVista): string {
  return VISTAS.find((vista) => vista.id === id)?.titulo ?? id;
}

export const VISTA_INICIAL: IdVista = 'panel';

/** Interpreta `#/flujos` o `#flujos`; una vista desconocida lleva al panel. */
export function vistaDeHash(hash: string): IdVista {
  const id = hash.replace(/^#\/?/, '').split(/[/?]/)[0];
  return VISTAS.find((vista) => vista.id === id)?.id ?? VISTA_INICIAL;
}

export function hashDeVista(id: IdVista): string {
  return `#/${id}`;
}

function suscribir(oyente: () => void): () => void {
  window.addEventListener('hashchange', oyente);
  return () => {
    window.removeEventListener('hashchange', oyente);
  };
}

export function useVista(): IdVista {
  const hash = useSyncExternalStore(suscribir, () => window.location.hash);
  return vistaDeHash(hash);
}
