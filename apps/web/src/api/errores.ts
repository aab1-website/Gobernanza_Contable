// Conversión de las respuestas de error de la API (application/problem+json) a mensajes de
// interfaz en español formal.

export interface ErrorTraducido {
  titulo: string;
  detalle: string;
  errores: string[];
}

/** Detalles con los que la API exige un segundo factor (apps/api/src/segundo-factor.ts). */
export const DETALLES_SEGUNDO_FACTOR: readonly string[] = [
  'Se requiere verificación en dos pasos',
  'Vuelva a verificar en dos pasos',
];

export class ErrorApi extends Error {
  /** `estado` 0: el cliente no envió la solicitud (sin empresa, archivo ilegible). */
  readonly estado: number;
  readonly traducido: ErrorTraducido;
  readonly detalleOriginal: string | undefined;
  constructor(estado: number, traducido: ErrorTraducido, detalleOriginal?: string) {
    super(traducido.detalle);
    this.estado = estado;
    this.traducido = traducido;
    this.detalleOriginal = detalleOriginal;
  }
}

/** `true` si el error es el 403 que lleva a la pantalla «Cuenta» (TOTP ausente o vencido). */
export function requiereSegundoFactor(error: unknown): boolean {
  return (
    error instanceof ErrorApi &&
    error.estado === 403 &&
    error.detalleOriginal !== undefined &&
    DETALLES_SEGUNDO_FACTOR.includes(error.detalleOriginal)
  );
}

/** Un fallo de `fetch` por red (sin respuesta) llega como `TypeError`. */
export function esErrorDeRed(error: unknown): boolean {
  return error instanceof TypeError;
}

interface ProblemaLeido {
  title?: string;
  detail?: string;
  errores: string[];
}

function leerProblema(problema: unknown): ProblemaLeido {
  const resultado: ProblemaLeido = { errores: [] };
  if (typeof problema !== 'object' || problema === null) return resultado;
  const { title, detail, errores } = problema as Record<string, unknown>;
  if (typeof title === 'string') resultado.title = title;
  if (typeof detail === 'string') resultado.detail = detail;
  if (Array.isArray(errores)) {
    resultado.errores = errores.filter((e): e is string => typeof e === 'string');
  }
  return resultado;
}

export function traducirProblema(problema: unknown, respuesta: Response): ErrorApi {
  const { title, detail, errores } = leerProblema(problema);
  const estado = respuesta.status;
  if (estado === 429) {
    const segundos = Number(respuesta.headers.get('retry-after'));
    const espera =
      Number.isFinite(segundos) && segundos > 0 ? `${Math.ceil(segundos)} s` : 'unos segundos';
    return new ErrorApi(estado, {
      titulo: 'Demasiadas solicitudes',
      detalle: `Demasiadas solicitudes; reintente en ${espera}`,
      errores: [],
    });
  }
  if (estado === 403 && detail !== undefined && DETALLES_SEGUNDO_FACTOR.includes(detail)) {
    return new ErrorApi(
      estado,
      {
        titulo: 'Verificación en dos pasos',
        detalle:
          'Esta acción exige verificación en dos pasos reciente. Ingrese de nuevo con el código de su aplicación desde «Cuenta».',
        errores: [],
      },
      detail,
    );
  }
  if (estado === 422) {
    return new ErrorApi(
      estado,
      {
        titulo: title ?? 'Datos no válidos',
        detalle: detail ?? 'Los datos enviados no son válidos.',
        errores,
      },
      detail,
    );
  }
  return new ErrorApi(
    estado,
    {
      titulo: title ?? 'Error inesperado',
      detalle: detail ?? `La solicitud no se pudo completar (código ${String(estado)}).`,
      errores,
    },
    detail,
  );
}

interface RespuestaApi<T> {
  data?: T;
  error?: unknown;
  response: Response;
}

/** Devuelve `data` o lanza el `ErrorApi` traducido. En un 204 no hay cuerpo y devuelve `undefined`. */
export function datosOError<T>(respuesta: RespuestaApi<T>): T {
  if (respuesta.error !== undefined || !respuesta.response.ok) {
    throw traducirProblema(respuesta.error, respuesta.response);
  }
  return respuesta.data as T;
}
