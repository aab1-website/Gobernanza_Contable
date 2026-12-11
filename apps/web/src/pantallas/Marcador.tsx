export function Marcador({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <section>
      <h2>{titulo}</h2>
      <p className="lead">{texto}</p>
    </section>
  );
}
