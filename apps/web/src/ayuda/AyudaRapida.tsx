import { useEffect, useRef, useState } from 'react';
import { tituloDeVista, type IdVista } from '../app/rutas';
import { destinoDeVista } from '../ui/hash';
import { AYUDA } from '../manual/contenido';

/** Ayuda rápida de una pantalla: panel desplegable con enlace a su sección del manual. */
export function AyudaRapida({ vista }: { vista: IdVista }) {
  const [abierta, setAbierta] = useState(false);
  const boton = useRef<HTMLButtonElement>(null);
  const ayuda = AYUDA[vista];
  const titulo = tituloDeVista(vista);
  const idPanel = `ayuda-${vista}`;

  // Escape cierra la ayuda y devuelve el foco al botón; solo escucha mientras está abierta.
  useEffect(() => {
    if (!abierta) return;
    const alTeclear = (evento: KeyboardEvent) => {
      if (evento.key !== 'Escape') return;
      // Cierra solo lo más interno: el menú, que escucha en `document`, no recibe esta pulsación.
      evento.stopPropagation();
      setAbierta(false);
      boton.current?.focus();
    };
    window.addEventListener('keydown', alTeclear, true);
    return () => {
      window.removeEventListener('keydown', alTeclear, true);
    };
  }, [abierta]);

  return (
    <>
      <button
        ref={boton}
        type="button"
        className="sm"
        aria-label={`Ayuda: ${titulo}`}
        aria-expanded={abierta}
        aria-controls={idPanel}
        onClick={() => {
          setAbierta((valor) => !valor);
        }}
      >
        Ayuda
      </button>
      {abierta && (
        <section
          id={idPanel}
          role="region"
          aria-label={`Ayuda rápida: ${titulo}`}
          className="ayuda-rapida"
        >
          <h3>Qué es</h3>
          <p>{ayuda.que}</p>
          <h3>Cómo se usa</h3>
          <ol>
            {ayuda.pasos.map((paso) => (
              <li key={paso}>{paso}</li>
            ))}
          </ol>
          <h3>Quién puede usarla</h3>
          <p>{ayuda.quien}</p>
          {vista !== 'manual' && (
            <p>
              <a href={destinoDeVista('manual', { seccion: ayuda.seccion })}>Ver en el manual</a>
            </p>
          )}
        </section>
      )}
    </>
  );
}
