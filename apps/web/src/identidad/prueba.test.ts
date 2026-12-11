// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { respuestaJson } from '../test/utiles';
import { PERSONAS_DE_PRUEBA, crearProveedorPrueba } from './prueba';

function crear(respuesta: Response = respuestaJson({ token: 'tk' })) {
  const llamar = vi.fn(() => Promise.resolve(respuesta));
  return { proveedor: crearProveedorPrueba(PERSONAS_DE_PRUEBA, llamar as typeof fetch), llamar };
}

describe('identidad de prueba', () => {
  it('ingresa con una persona sembrada, pide el código y obtiene el token del servidor', async () => {
    const { proveedor, llamar } = crear();
    await proveedor.ingresarConCorreo('ana@e2e.invalid', 'x');
    expect(proveedor.estado$.actual()).toEqual({ tipo: 'segundoFactor' });
    await proveedor.resolverTotp('000000');
    expect(llamar).toHaveBeenCalledWith(
      '/__prueba/token',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ sub: 'e2e-ana', totp: true }),
      }),
    );
    expect(proveedor.estado$.actual()).toEqual({ tipo: 'activo', correo: 'ana@e2e.invalid' });
    expect(await proveedor.tokenDeId()).toBe('tk');
  });

  it('rechaza una persona desconocida y Google', async () => {
    const { proveedor } = crear();
    await expect(proveedor.ingresarConCorreo('nadie@e2e.invalid', 'x')).rejects.toMatchObject({
      code: 'auth/user-not-found',
    });
    await expect(proveedor.ingresarConGoogle()).rejects.toMatchObject({
      code: 'auth/operation-not-allowed',
    });
  });

  it('sin ingreso previo no hay código ni token; una respuesta mala falla', async () => {
    const { proveedor } = crear();
    await expect(proveedor.resolverTotp('1')).rejects.toMatchObject({
      code: 'auth/no-current-user',
    });
    await expect(proveedor.tokenDeId()).rejects.toMatchObject({ code: 'auth/no-current-user' });
    const malo = crear(respuestaJson({}, 500));
    await malo.proveedor.ingresarConCorreo('bruno@e2e.invalid', 'x');
    await expect(malo.proveedor.resolverTotp('1')).rejects.toMatchObject({
      code: 'auth/internal-error',
    });
    const sinToken = crear(respuestaJson({ otro: 1 }));
    await sinToken.proveedor.ingresarConCorreo('bruno@e2e.invalid', 'x');
    await expect(sinToken.proveedor.resolverTotp('1')).rejects.toMatchObject({
      code: 'auth/internal-error',
    });
  });

  it('enrolar, confirmar y salir devuelven a sin sesión', async () => {
    const { proveedor } = crear();
    expect((await proveedor.enrolarTotp()).urlQr).toMatch(/^otpauth:\/\/totp\//);
    await proveedor.confirmarEnrolamiento('123456');
    expect(proveedor.estado$.actual().tipo).toBe('sinSesion');
    await proveedor.ingresarConCorreo('carla@e2e.invalid', 'x');
    await proveedor.salir();
    expect(proveedor.estado$.actual()).toEqual({ tipo: 'sinSesion' });
  });

  it('notifica a los suscriptores y permite darse de baja', async () => {
    const { proveedor } = crear();
    const oyente = vi.fn();
    const baja = proveedor.estado$.suscribir(oyente);
    await proveedor.ingresarConCorreo('diego@e2e.invalid', 'x');
    expect(oyente).toHaveBeenCalledTimes(1);
    baja();
    await proveedor.salir();
    expect(oyente).toHaveBeenCalledTimes(1);
  });
});
