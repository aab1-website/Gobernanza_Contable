import { ErrorApi, requiereSegundoFactor } from '../api/errores';
import { destinoDeVista } from './hash';

/**
 * Error de la API en español. Un 403 de segundo factor (D-e3) lleva a la pantalla «Cuenta»; un 422
 * lista los `errores` que devuelve la API.
 */
export function MensajeError({
  error,
  confirmarSalida = false,
}: {
  error: unknown;
  /** Con cambios sin guardar, «Ir a Cuenta» pide confirmación (el hash no dispara `beforeunload`). */
  confirmarSalida?: boolean;
}) {
  if (error === null || error === undefined) return null;
  if (!(error instanceof ErrorApi)) {
    return (
      <div className="msg m-bad" role="alert">
        No se pudo completar la acción. Revise su conexión e intente de nuevo.
      </div>
    );
  }
  const { titulo, detalle, errores } = error.traducido;
  return (
    <div className="msg m-bad" role="alert">
      <b>{titulo}</b>
      <div>{detalle}</div>
      {errores.length > 0 && (
        <ul className="clean">
          {errores.map((e, i) => (
            <li key={`${String(i)}-${e}`}>{e}</li>
          ))}
        </ul>
      )}
      {requiereSegundoFactor(error) && (
        <div>
          <a
            href={destinoDeVista('cuenta')}
            onClick={(e) => {
              if (
                confirmarSalida &&
                !window.confirm(
                  'Tiene cambios sin publicar que se perderán al salir. ¿Desea salir?',
                )
              ) {
                e.preventDefault();
              }
            }}
          >
            Ir a Cuenta
          </a>
        </div>
      )}
    </div>
  );
}

/** Lista de avisos (no bloqueantes) devueltos por la API. */
export function ListaAvisos({ avisos, titulo }: { avisos: readonly string[]; titulo: string }) {
  if (avisos.length === 0) return null;
  return (
    <div className="msg m-warn">
      <b>{titulo}</b>
      <ul className="clean">
        {avisos.map((a, i) => (
          <li key={`${String(i)}-${a}`}>{a}</li>
        ))}
      </ul>
    </div>
  );
}
