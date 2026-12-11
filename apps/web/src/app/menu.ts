import { useSyncExternalStore } from 'react';

/** Estado del menú lateral en pantallas anchas. */
export type PreferenciaMenu = 'expandido' | 'iconos';

const CLAVE = 'gc.menu';
const CONSULTA_ANGOSTA = '(max-width: 860px)';

/** Lee la preferencia guardada; un valor inválido o un error del almacenamiento dan `expandido`. */
export function leerPreferencia(): PreferenciaMenu {
  try {
    return window.localStorage.getItem(CLAVE) === 'iconos' ? 'iconos' : 'expandido';
  } catch {
    return 'expandido';
  }
}

export function guardarPreferencia(preferencia: PreferenciaMenu): void {
  try {
    window.localStorage.setItem(CLAVE, preferencia);
  } catch {
    // Sin almacenamiento disponible: la preferencia vale solo para esta sesión.
  }
}

function suscribirAncho(oyente: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const consulta = window.matchMedia(CONSULTA_ANGOSTA);
  consulta.addEventListener('change', oyente);
  return () => {
    consulta.removeEventListener('change', oyente);
  };
}

function esAngosto(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(CONSULTA_ANGOSTA).matches;
}

/** Indica si la pantalla es angosta (menú superpuesto). Sin `matchMedia` devuelve `false`. */
export function useEsAngosto(): boolean {
  return useSyncExternalStore(suscribirAncho, esAngosto, () => false);
}
