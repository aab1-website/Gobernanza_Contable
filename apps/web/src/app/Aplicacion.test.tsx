// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { respuestaJson, proveedorFalso } from '../test/utiles';
import { Aplicacion } from './Aplicacion';
import { VISTAS } from './rutas';

beforeEach(() => {
  window.location.hash = '';
});
afterEach(cleanup);

describe('Aplicacion', () => {
  it('muestra el ingreso sin sesión y la carga mientras se resuelve', async () => {
    const { proveedor, fijar } = proveedorFalso({ tipo: 'cargando' });
    render(<Aplicacion proveedor={proveedor} />);
    expect(screen.getByText('Cargando…')).toBeTruthy();
    act(() => {
      fijar({ tipo: 'sinSesion' });
    });
    expect(await screen.findByRole('button', { name: 'Ingresar' })).toBeTruthy();
  });

  it('con sesión muestra el marco, envía las cabeceras y recorre todas las vistas', async () => {
    const { proveedor } = proveedorFalso({ tipo: 'activo', correo: 'ana@ejemplo.test' });
    const fetchApi = vi.fn<(solicitud: Request) => Promise<Response>>(() =>
      Promise.resolve(
        respuestaJson([{ id: 'e1', razonSocial: 'Empresa Uno', nit: '1', pais: 'BO' }]),
      ),
    );
    render(
      <Aplicacion
        proveedor={proveedor}
        fetchApi={fetchApi}
        baseUrl="http://localhost/v1"
        tokenAppCheck={() => Promise.resolve('ac')}
      />,
    );
    await screen.findByText('Empresa Uno');
    const solicitud = fetchApi.mock.calls[0]?.[0];
    expect(solicitud?.headers.get('Authorization')).toBe('Bearer token-de-id');
    expect(solicitud?.headers.get('X-Firebase-AppCheck')).toBe('ac');
    expect(screen.getByText('ana@ejemplo.test')).toBeTruthy();

    for (const vista of VISTAS) {
      if ('deshabilitada' in vista) continue;
      act(() => {
        window.location.hash = `#/${vista.id}`;
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
      await waitFor(() => {
        expect(screen.getByRole('heading', { level: 2, name: vista.titulo })).toBeTruthy();
      });
      expect(screen.getByRole('button', { name: `Ayuda: ${vista.titulo}` })).toBeTruthy();
    }
    for (const id of ['tabla', 'traza']) {
      act(() => {
        window.location.hash = `#/${id}`;
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
      await screen.findByText('Disponible en la fase 4.');
      expect(
        await screen.findByRole('button', {
          name: `Ayuda: ${id === 'tabla' ? 'Tabla unificada' : 'Trazabilidad'}`,
        }),
      ).toBeTruthy();
    }
    // Tabla y trazabilidad no son enlaces.
    expect(screen.getAllByTitle('Disponible en la fase 4')).toHaveLength(2);
  });

  it('salir llama al proveedor', async () => {
    const { proveedor } = proveedorFalso({ tipo: 'activo', correo: 'ana@ejemplo.test' });
    render(
      <Aplicacion
        proveedor={proveedor}
        fetchApi={() => Promise.resolve(respuestaJson([]))}
        baseUrl="http://localhost/v1"
      />,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Salir' }));
    expect(proveedor.salir).toHaveBeenCalled();
  });
});
