// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  ErrorApi,
  datosOError,
  esErrorDeRed,
  requiereSegundoFactor,
  traducirProblema,
} from './errores';
import { respuestaJson, respuestaProblema } from '../test/utiles';

describe('traducirProblema', () => {
  it('422: conserva el título, el detalle y la lista de errores', () => {
    const respuesta = respuestaProblema(422, {
      title: 'Solicitud inválida',
      detail: 'Hay campos con errores',
      errores: ['nombre: muy corto', 'familia: obligatoria'],
    });
    const error = traducirProblema(
      {
        title: 'Solicitud inválida',
        detail: 'Hay campos con errores',
        errores: ['nombre: muy corto', 'familia: obligatoria'],
      },
      respuesta,
    );
    expect(error.estado).toBe(422);
    expect(error.traducido).toEqual({
      titulo: 'Solicitud inválida',
      detalle: 'Hay campos con errores',
      errores: ['nombre: muy corto', 'familia: obligatoria'],
    });
  });

  it('422 sin cuerpo útil: mensaje por defecto', () => {
    const error = traducirProblema(undefined, respuestaProblema(422, { title: 'x' }));
    expect(error.traducido.titulo).toBe('Datos no válidos');
    expect(error.traducido.detalle).toBe('Los datos enviados no son válidos.');
    expect(error.traducido.errores).toEqual([]);
  });

  it('403 por segundo factor: lleva a «Cuenta»', () => {
    for (const detail of [
      'Se requiere verificación en dos pasos',
      'Vuelva a verificar en dos pasos',
    ]) {
      const error = traducirProblema(
        { title: 'Sin permiso', detail },
        respuestaProblema(403, { title: 'Sin permiso', detail }),
      );
      expect(error.traducido.titulo).toBe('Verificación en dos pasos');
      expect(error.traducido.detalle).toContain('«Cuenta»');
      expect(requiereSegundoFactor(error)).toBe(true);
    }
  });

  it('403 por otro motivo: no es de segundo factor', () => {
    const error = traducirProblema(
      { title: 'Sin permiso', detail: 'Falta el rol' },
      respuestaProblema(403, { title: 'Sin permiso' }),
    );
    expect(error.traducido.detalle).toBe('Falta el rol');
    expect(requiereSegundoFactor(error)).toBe(false);
    expect(requiereSegundoFactor(new Error('x'))).toBe(false);
  });

  it('429: «Demasiadas solicitudes; reintente en N s» con Retry-After', () => {
    const respuesta = respuestaProblema(
      429,
      { title: 'Demasiadas solicitudes' },
      { 'retry-after': '12' },
    );
    expect(traducirProblema({ title: 'Demasiadas solicitudes' }, respuesta).traducido.detalle).toBe(
      'Demasiadas solicitudes; reintente en 12 s',
    );
  });

  it('429 sin Retry-After usable', () => {
    const respuesta = respuestaProblema(429, { title: 't' });
    expect(traducirProblema(null, respuesta).traducido.detalle).toBe(
      'Demasiadas solicitudes; reintente en unos segundos',
    );
  });

  it('otros estados: usa el problema o un mensaje genérico', () => {
    const conProblema = traducirProblema(
      { title: 'No encontrado', detail: 'No existe' },
      respuestaProblema(404, { title: 'No encontrado' }),
    );
    expect(conProblema.traducido).toEqual({
      titulo: 'No encontrado',
      detalle: 'No existe',
      errores: [],
    });
    const sin = traducirProblema('texto', new Response(null, { status: 500 }));
    expect(sin.traducido.titulo).toBe('Error inesperado');
    expect(sin.traducido.detalle).toContain('500');
  });
});

describe('datosOError', () => {
  it('devuelve los datos de una respuesta correcta', () => {
    expect(datosOError({ data: [1], response: respuestaJson([1]) })).toEqual([1]);
  });

  it('lanza ErrorApi con un error del servidor', () => {
    const respuesta = respuestaProblema(422, { title: 'Inválido' });
    expect(() => datosOError({ error: { title: 'Inválido' }, response: respuesta })).toThrow(
      ErrorApi,
    );
  });

  it('lanza aunque no haya cuerpo si el estado no es correcto', () => {
    expect(() => datosOError({ response: new Response(null, { status: 502 }) })).toThrow(ErrorApi);
  });
});

describe('esErrorDeRed', () => {
  it('solo un TypeError (fallo de fetch) cuenta como error de red', () => {
    expect(esErrorDeRed(new TypeError('Failed to fetch'))).toBe(true);
    expect(esErrorDeRed(new Error('x'))).toBe(false);
  });
});
