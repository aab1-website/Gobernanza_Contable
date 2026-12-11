// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { ErrorIdentidad, codigoDeError, traducirErrorIdentidad } from './errores-identidad';

describe('errores de identidad', () => {
  it('traduce los códigos conocidos a español', () => {
    expect(traducirErrorIdentidad({ code: 'auth/invalid-credential' })).toBe(
      'El correo o la contraseña no son correctos.',
    );
    expect(traducirErrorIdentidad({ code: 'auth/invalid-verification-code' })).toContain('código');
    expect(traducirErrorIdentidad(new ErrorIdentidad('auth/requires-recent-login'))).toContain(
      'contraseña actual',
    );
  });

  it('usa un mensaje general ante un código desconocido o un error sin código', () => {
    const general = 'No fue posible completar el ingreso. Intente de nuevo.';
    expect(traducirErrorIdentidad({ code: 'auth/algo-nuevo' })).toBe(general);
    expect(traducirErrorIdentidad(new Error('x'))).toBe(general);
    expect(traducirErrorIdentidad(null)).toBe(general);
  });

  it('extrae el código solo si es texto', () => {
    expect(codigoDeError({ code: 'auth/x' })).toBe('auth/x');
    expect(codigoDeError({ code: 3 })).toBeNull();
    expect(codigoDeError('x')).toBeNull();
  });
});
