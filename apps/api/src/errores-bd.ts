// Errores de las rutas. `ErrorHttp` es un error de negocio con su estado; `traducirErrorBd` convierte
// los errores de PostgreSQL que son una respuesta del esquema (un control del disparador, una
// restricción) en 422 con un mensaje útil, sin filtrar nombres de tablas, columnas ni valores.

export class ErrorHttp extends Error {
  constructor(
    readonly estado: number,
    readonly titulo: string,
    readonly detalle?: string,
    readonly errores?: readonly string[],
  ) {
    super(detalle ?? titulo);
    this.name = 'ErrorHttp';
  }
}

/**
 * P0001 (RAISE EXCEPTION de un disparador o función): 422 con el mensaje, que está escrito para la
 * persona. 23505 (unicidad) y 23503 (clave foránea): 422 genérico. Cualquier otro: `null` (500).
 */
export function traducirErrorBd(error: unknown): ErrorHttp | null {
  if (typeof error !== 'object' || error === null) return null;
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (code === 'P0001' && typeof message === 'string') {
    return new ErrorHttp(422, 'Solicitud no válida', message);
  }
  // 22007 y 22008: fecha con formato o valor inválido (por ejemplo, un año fuera del rango).
  if (code === '22007' || code === '22008') {
    return new ErrorHttp(422, 'Solicitud no válida', 'La fecha indicada no es válida.');
  }
  if (code === '23505') {
    return new ErrorHttp(422, 'Solicitud no válida', 'Ya existe un registro con esos datos.');
  }
  if (code === '23503') {
    return new ErrorHttp(
      422,
      'Solicitud no válida',
      'El dato hace referencia a algo que no existe.',
    );
  }
  // 40P01 (interbloqueo) y 40001 (fallo de serialización): dos solicitudes simultáneas se cruzaron;
  // la base ya revirtió ésta y la persona puede repetirla.
  if (code === '40P01' || code === '40001') {
    return new ErrorHttp(
      409,
      'Conflicto',
      'Otra operación simultánea afectó el mismo dato; vuelva a intentarlo.',
    );
  }
  return null;
}
