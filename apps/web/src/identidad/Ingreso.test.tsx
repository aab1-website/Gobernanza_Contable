// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { proveedorFalso } from '../test/utiles';
import { IdentidadProvider } from './contexto';
import { Ingreso } from './Ingreso';

afterEach(cleanup);

function montar() {
  const { proveedor, fijar } = proveedorFalso();
  render(
    <IdentidadProvider proveedor={proveedor}>
      <Ingreso />
    </IdentidadProvider>,
  );
  return { proveedor, fijar };
}

describe('Ingreso', () => {
  it('pide el código si el proveedor exige el segundo factor y lo resuelve', async () => {
    const { proveedor, fijar } = montar();
    await userEvent.type(screen.getByLabelText('Correo electrónico'), 'ana@ejemplo.test');
    await userEvent.type(screen.getByLabelText('Contraseña'), 'clave-larga-1');
    proveedor.ingresarConCorreo.mockImplementationOnce(() => {
      fijar({ tipo: 'segundoFactor' });
      return Promise.resolve();
    });
    await userEvent.click(screen.getByRole('button', { name: 'Ingresar' }));

    expect(proveedor.ingresarConCorreo).toHaveBeenCalledWith('ana@ejemplo.test', 'clave-larga-1');
    const campo = await screen.findByLabelText(/Código de su aplicación/);
    await userEvent.type(campo, ' 123456 ');
    await userEvent.click(screen.getByRole('button', { name: 'Verificar' }));
    expect(proveedor.resolverTotp).toHaveBeenCalledWith('123456');
  });

  it('muestra en español el error del proveedor', async () => {
    const { proveedor } = montar();
    proveedor.ingresarConCorreo.mockRejectedValueOnce({ code: 'auth/invalid-credential' });
    await userEvent.type(screen.getByLabelText('Correo electrónico'), 'ana@ejemplo.test');
    await userEvent.click(screen.getByRole('button', { name: 'Ingresar' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'El correo o la contraseña no son correctos.',
    );
  });

  it('ingresa con Google y permite cancelar el segundo factor', async () => {
    const { proveedor, fijar } = montar();
    await userEvent.click(screen.getByRole('button', { name: 'Ingresar con Google' }));
    expect(proveedor.ingresarConGoogle).toHaveBeenCalled();
    act(() => {
      fijar({ tipo: 'segundoFactor' });
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));
    expect(proveedor.salir).toHaveBeenCalled();
  });

  it('muestra el aviso tras enrolar el segundo factor', async () => {
    const { fijar } = montar();
    act(() => {
      fijar({ tipo: 'sinSesion', aviso: 'Ingrese de nuevo con el código.' });
    });
    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toBe('Ingrese de nuevo con el código.');
    });
  });
});
