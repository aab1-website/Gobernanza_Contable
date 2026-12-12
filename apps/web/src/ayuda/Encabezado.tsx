import { tituloDeVista, type IdVista } from '../app/rutas';
import { AyudaRapida } from './AyudaRapida';

/** Título de la pantalla con su ayuda rápida; reemplaza al `h2` suelto de cada pantalla. */
export function Encabezado({ vista }: { vista: IdVista }) {
  return (
    <div className="encabezado-pantalla">
      <h2>{tituloDeVista(vista)}</h2>
      <AyudaRapida vista={vista} />
    </div>
  );
}
