import { useEffect } from 'react';
import { Encabezado } from '../../ayuda/Encabezado';
import { SECCIONES, type Bloque } from '../../manual/contenido';
import { destinoDeVista, useParametroHash } from '../../ui/hash';

function BloqueManual({ bloque }: { bloque: Bloque }) {
  switch (bloque.tipo) {
    case 'parrafo':
      return <p>{bloque.texto}</p>;
    case 'lista':
      return (
        <ul>
          {bloque.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      );
    case 'pasos':
      return (
        <ol>
          {bloque.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ol>
      );
  }
}

export default function Pantalla() {
  const seccion = useParametroHash('seccion');

  useEffect(() => {
    if (seccion === null) return;
    const titulo = document.getElementById(`manual-${seccion}`);
    if (titulo === null) return;
    titulo.focus();
    if (typeof titulo.scrollIntoView === 'function') titulo.scrollIntoView();
  }, [seccion]);

  return (
    <section>
      <Encabezado vista="manual" />
      <p className="lead">
        Guía de uso de la plataforma: qué hace cada pantalla, quién puede usarla y qué significan
        los mensajes.
      </p>
      <nav aria-label="Índice del manual" className="manual-indice">
        {SECCIONES.map((s) => (
          <a key={s.id} href={destinoDeVista('manual', { seccion: s.id })}>
            {s.titulo}
          </a>
        ))}
      </nav>
      {SECCIONES.map((s) => (
        <section key={s.id} className="manual-seccion" aria-labelledby={`manual-${s.id}`}>
          <h3 id={`manual-${s.id}`} tabIndex={-1}>
            {s.titulo}
          </h3>
          {s.bloques.map((bloque, i) => (
            <BloqueManual key={`${s.id}-${String(i)}`} bloque={bloque} />
          ))}
          <details>
            <summary>Fuente en el código</summary>
            <ul>
              {s.fuentes.map((f) => (
                <li key={f}>
                  <code>{f}</code>
                </li>
              ))}
            </ul>
          </details>
        </section>
      ))}
    </section>
  );
}
