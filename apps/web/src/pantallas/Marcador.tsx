import { Encabezado } from '../ayuda/Encabezado';

export function Marcador({ vista, texto }: { vista: 'tabla' | 'traza'; texto: string }) {
  return (
    <section>
      <Encabezado vista={vista} />
      <p className="lead">{texto}</p>
    </section>
  );
}
