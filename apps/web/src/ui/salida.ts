import { useEffect } from 'react';

// Aviso antes de salir con un borrador sin publicar. El cambio de hash no dispara `beforeunload`,
// así que los clics en enlaces internos y las salidas por código pasan por `confirmarSalida`.

export const MENSAJE_BORRADOR =
  'Tiene cambios sin publicar que se perderán al salir. ¿Desea salir?';

const borradores = new Map<symbol, string>();

/** `true` si se puede salir: no hay borradores o la persona confirma que desea perderlos. */
export function confirmarSalida(): boolean {
  const [mensaje] = borradores.values();
  return mensaje === undefined || window.confirm(mensaje) === true;
}

function alHacerClic(e: MouseEvent): void {
  if (e.defaultPrevented || e.button !== 0) return;
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  if (!(e.target instanceof Element)) return;
  const enlace = e.target.closest('a[href^="#"]');
  if (enlace === null || enlace.getAttribute('href') === window.location.hash) return;
  if (!confirmarSalida()) e.preventDefault();
}

function alDescargar(e: BeforeUnloadEvent): void {
  e.preventDefault();
  e.returnValue = '';
}

/** Mientras `activo`, registra un borrador; los escuchas existen solo si hay al menos uno. */
export function useAvisoDeSalida(activo: boolean, mensaje: string = MENSAJE_BORRADOR): void {
  useEffect(() => {
    if (!activo) return undefined;
    const id = Symbol('borrador');
    borradores.set(id, mensaje);
    if (borradores.size === 1) {
      document.addEventListener('click', alHacerClic, true);
      window.addEventListener('beforeunload', alDescargar);
    }
    return () => {
      borradores.delete(id);
      if (borradores.size === 0) {
        document.removeEventListener('click', alHacerClic, true);
        window.removeEventListener('beforeunload', alDescargar);
      }
    };
  }, [activo, mensaje]);
}
