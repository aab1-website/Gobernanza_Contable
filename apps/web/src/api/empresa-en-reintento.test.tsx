// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { crearAlmacenEmpresa } from '../empresa/almacen';
import { respuestaJson } from '../test/utiles';
import { crearCliente } from './cliente';
import { crearQueryClient, useMutacionApi } from './consultas';
import { ApiProvider, useApi } from './contexto';

afterEach(cleanup);

const E1 = 'e0000000-0000-4000-8000-000000000001';
const E2 = 'e0000000-0000-4000-8000-000000000002';

describe('la empresa queda atada a la acción', () => {
  it('el reintento sigue con la empresa original aunque se cambie entre intentos', async () => {
    const queryClient = crearQueryClient();
    const almacen = crearAlmacenEmpresa(queryClient);
    almacen.seleccionar(E1);
    const solicitudes: Request[] = [];
    const fetchSimulado = vi.fn<(solicitud: Request) => Promise<Response>>((solicitud) => {
      solicitudes.push(solicitud);
      if (solicitudes.length === 1) {
        // Entre el primer intento y el reintento la persona cambia de empresa.
        almacen.seleccionar(E2);
        return Promise.reject(new TypeError('red'));
      }
      return Promise.resolve(respuestaJson([]));
    });
    const cliente = crearCliente({
      baseUrl: 'http://localhost/v1',
      fetch: fetchSimulado,
      tokenDeId: () => Promise.resolve('t'),
      empresaId: almacen.obtener,
    });

    function Boton() {
      const api = useApi();
      const { mutar, mutacion } = useMutacionApi(
        async (_: null, clave: string, empresaId: string | null) =>
          api.GET('/parametros', {
            params: {
              header: { 'X-Empresa-Id': empresaId ?? '', 'Idempotency-Key': clave },
              query: {},
            },
          }),
      );
      return (
        <>
          <button
            type="button"
            onClick={() => {
              mutar(null);
            }}
          >
            Enviar
          </button>
          <output>{mutacion.isSuccess ? 'listo' : 'quieto'}</output>
        </>
      );
    }

    render(
      <QueryClientProvider client={queryClient}>
        <ApiProvider cliente={cliente} almacen={almacen}>
          <Boton />
        </ApiProvider>
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByText('Enviar'));
    await waitFor(() => {
      expect(screen.getByText('listo')).toBeTruthy();
    });
    expect(solicitudes).toHaveLength(2);
    expect(solicitudes[0]?.headers.get('X-Empresa-Id')).toBe(E1);
    expect(solicitudes[1]?.headers.get('X-Empresa-Id')).toBe(E1);
    expect(almacen.obtener()).toBe(E2);
    expect(solicitudes[1]?.headers.get('Idempotency-Key')).toBe(
      solicitudes[0]?.headers.get('Idempotency-Key'),
    );
  });
});
