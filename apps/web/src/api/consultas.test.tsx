// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import {
  OPCIONES_DATOS_DE_CONTROL,
  claveConsulta,
  crearQueryClient,
  reintentarSoloRed,
  useMutacionApi,
} from './consultas';

afterEach(cleanup);

describe('claves y opciones', () => {
  it('toda clave empieza por la empresa', () => {
    expect(claveConsulta('e1', 'flujos', 3)).toEqual(['e1', 'flujos', 3]);
    expect(claveConsulta(null, 'empresas')).toEqual([null, 'empresas']);
  });

  it('los datos de control no se reutilizan y se recargan al volver a la pestaña', () => {
    expect(OPCIONES_DATOS_DE_CONTROL).toEqual({
      staleTime: 0,
      gcTime: 0,
      refetchOnWindowFocus: 'always',
    });
  });

  it('la mutación se reintenta una sola vez y solo ante un error de red', () => {
    const red = new TypeError('fallo');
    expect(reintentarSoloRed(0, red)).toBe(true);
    expect(reintentarSoloRed(1, red)).toBe(false);
    expect(reintentarSoloRed(0, new Error('422'))).toBe(false);
  });
});

describe('useMutacionApi', () => {
  function Boton({ ejecutar }: { ejecutar: (v: string, clave: string) => Promise<string> }) {
    const { mutar, mutacion } = useMutacionApi(ejecutar);
    return (
      <>
        <button
          type="button"
          onClick={() => {
            mutar('datos');
          }}
        >
          Crear
        </button>
        <output>{mutacion.isSuccess ? 'listo' : mutacion.isError ? 'falló' : 'quieto'}</output>
      </>
    );
  }

  it('reutiliza la misma Idempotency-Key en el reintento por error de red', async () => {
    const claves: string[] = [];
    let intentos = 0;
    const ejecutar = (_: string, clave: string) => {
      claves.push(clave);
      intentos += 1;
      return intentos === 1 ? Promise.reject(new TypeError('red')) : Promise.resolve('ok');
    };
    render(
      <QueryClientProvider client={crearQueryClient()}>
        <Boton ejecutar={ejecutar} />
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByText('Crear'));
    await waitFor(() => {
      expect(screen.getByText('listo')).toBeTruthy();
    });
    expect(claves).toHaveLength(2);
    expect(claves[0]).toBe(claves[1]);
    expect(claves[0]).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
  });

  it('una acción nueva genera otra clave y un error de servidor no se reintenta', async () => {
    const claves: string[] = [];
    const ejecutar = (_: string, clave: string) => {
      claves.push(clave);
      return Promise.reject(new Error('422'));
    };
    render(
      <QueryClientProvider client={crearQueryClient()}>
        <Boton ejecutar={ejecutar} />
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByText('Crear'));
    await waitFor(() => {
      expect(screen.getByText('falló')).toBeTruthy();
    });
    await act(async () => {
      await userEvent.click(screen.getByText('Crear'));
    });
    await waitFor(() => {
      expect(claves).toHaveLength(2);
    });
    expect(claves[0]).not.toBe(claves[1]);
  });
});
