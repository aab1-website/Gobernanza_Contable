import type { ErrorMotor } from '@gobernanza/motor';
import { describe, expect, it } from 'vitest';
import { ErrorHttp } from './errores-bd.js';
import { estadoDeErrorMotor, traducirErrorMotor } from './errores-motor.js';

describe('traducción de los errores del motor', () => {
  const casos: [ErrorMotor, number][] = [
    ['estado_terminal', 409],
    ['paso_no_esperado', 409],
    ['instancia_no_bloqueada', 409],
    ['rol_no_autorizado', 403],
    ['segregacion_funciones', 403],
    ['evidencia_faltante', 422],
    ['fundamento_insuficiente', 422],
    ['correccion_no_permitida', 422],
  ];

  it.each(casos)('%s da %i', (error, estado) => {
    expect(estadoDeErrorMotor(error)).toBe(estado);
    const e = traducirErrorMotor(error, 'Mensaje para la persona.');
    expect(e).toBeInstanceOf(ErrorHttp);
    expect(e.estado).toBe(estado);
    expect(e.detalle).toBe('Mensaje para la persona.');
  });
});
