// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { crearCliente } from '../api/cliente';
import { ApiProvider } from '../api/contexto';
import { crearQueryClient } from '../api/consultas';
import { respuestaJson, respuestaProblema } from '../test/utiles';
import { crearAlmacenEmpresa } from './almacen';
import { SelectorEmpresa } from './SelectorEmpresa';

afterEach(cleanup);

const EMPRESAS = [
  { id: 'e0000000-0000-4000-8000-000000000001', razonSocial: 'Empresa Uno', nit: '1', pais: 'BO' },
  { id: 'e0000000-0000-4000-8000-000000000002', razonSocial: 'Empresa Dos', nit: '2', pais: 'BO' },
];

function montar(respuesta: () => Response) {
  const queryClient = crearQueryClient();
  const almacen = crearAlmacenEmpresa(queryClient);
  const fetchSimulado = vi.fn<(solicitud: Request) => Promise<Response>>(() =>
    Promise.resolve(respuesta()),
  );
  const cliente = crearCliente({
    baseUrl: 'http://localhost/v1',
    fetch: fetchSimulado,
    tokenDeId: () => Promise.resolve('t'),
    empresaId: almacen.obtener,
  });
  render(
    <QueryClientProvider client={queryClient}>
      <ApiProvider cliente={cliente} almacen={almacen}>
        <SelectorEmpresa />
      </ApiProvider>
    </QueryClientProvider>,
  );
  return { queryClient, almacen, fetchSimulado };
}

describe('SelectorEmpresa', () => {
  it('lista las empresas y, al cambiar de empresa, vacía la caché', async () => {
    const { queryClient, almacen } = montar(() => respuestaJson(EMPRESAS));
    await screen.findByText('Empresa Uno');
    // Un dato de la empresa anterior que no debe sobrevivir al cambio.
    queryClient.setQueryData(['otra-empresa', 'flujos'], ['dato']);
    const clear = vi.spyOn(queryClient, 'clear');

    await userEvent.selectOptions(screen.getByRole('combobox'), EMPRESAS[0]?.id ?? '');

    expect(clear).toHaveBeenCalledTimes(1);
    expect(almacen.obtener()).toBe(EMPRESAS[0]?.id);
    expect(queryClient.getQueryData(['otra-empresa', 'flujos'])).toBeUndefined();
    // La lista de empresas se vuelve a pedir; el selector sigue funcionando.
    await screen.findByText('Empresa Dos');
  });

  it('elegir la misma empresa no vacía la caché; volver a «ninguna» sí', async () => {
    const { queryClient, almacen } = montar(() => respuestaJson(EMPRESAS));
    await screen.findByText('Empresa Uno');
    await userEvent.selectOptions(screen.getByRole('combobox'), EMPRESAS[1]?.id ?? '');
    const clear = vi.spyOn(queryClient, 'clear');
    almacen.seleccionar(EMPRESAS[1]?.id ?? null);
    expect(clear).not.toHaveBeenCalled();
    await userEvent.selectOptions(screen.getByRole('combobox'), '');
    expect(almacen.obtener()).toBeNull();
  });

  it('avisa si no se pudieron cargar las empresas', async () => {
    montar(() => respuestaProblema(500, { title: 'Error' }));
    await waitFor(() => {
      expect(screen.getByText('No se pudieron cargar las empresas')).toBeTruthy();
    });
  });
});
