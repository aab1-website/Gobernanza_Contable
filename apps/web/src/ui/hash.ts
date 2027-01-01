import { useSyncExternalStore } from 'react';
import { hashDeVista, type IdVista } from '../app/rutas';
import { confirmarSalida } from './salida';

function suscribir(oyente: () => void): () => void {
  window.addEventListener('hashchange', oyente);
  return () => {
    window.removeEventListener('hashchange', oyente);
  };
}

/** Valor del parámetro `?nombre=…` del hash actual (`#/disenador?flujo=…`), o `null`. */
export function leerParametroHash(hash: string, nombre: string): string | null {
  const consulta = hash.split('?')[1];
  return consulta === undefined ? null : new URLSearchParams(consulta).get(nombre);
}

export function useParametroHash(nombre: string): string | null {
  const hash = useSyncExternalStore(suscribir, () => window.location.hash);
  return leerParametroHash(hash, nombre);
}

/** Destino del hash de una vista con parámetros opcionales. */
export function destinoDeVista(vista: IdVista, parametros: Record<string, string> = {}): string {
  const consulta = new URLSearchParams(parametros).toString();
  return consulta === '' ? hashDeVista(vista) : `${hashDeVista(vista)}?${consulta}`;
}

export function irA(vista: IdVista, parametros: Record<string, string> = {}): void {
  if (!confirmarSalida()) return;
  window.location.hash = destinoDeVista(vista, parametros);
}
