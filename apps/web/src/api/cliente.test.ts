// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { crearCliente } from './cliente';
import { respuestaJson } from '../test/utiles';

const BASE = 'http://localhost/v1';

describe('crearCliente', () => {
  it('agrega Authorization, X-Empresa-Id y X-Firebase-AppCheck', async () => {
    const fetchSimulado = vi.fn<(solicitud: Request) => Promise<Response>>(() =>
      Promise.resolve(respuestaJson([])),
    );
    const cliente = crearCliente({
      baseUrl: BASE,
      fetch: fetchSimulado,
      tokenDeId: () => Promise.resolve('id-123'),
      empresaId: () => 'e0000000-0000-4000-8000-000000000001',
      tokenAppCheck: () => Promise.resolve('ac-456'),
    });
    await cliente.GET('/empresas');
    const solicitud = fetchSimulado.mock.calls[0]?.[0];
    expect(solicitud?.url).toBe(`${BASE}/empresas`);
    expect(solicitud?.headers.get('Authorization')).toBe('Bearer id-123');
    expect(solicitud?.headers.get('X-Empresa-Id')).toBe('e0000000-0000-4000-8000-000000000001');
    expect(solicitud?.headers.get('X-Firebase-AppCheck')).toBe('ac-456');
  });

  it('omite X-Empresa-Id sin empresa elegida y X-Firebase-AppCheck sin token', async () => {
    const fetchSimulado = vi.fn<(solicitud: Request) => Promise<Response>>(() =>
      Promise.resolve(respuestaJson([])),
    );
    const cliente = crearCliente({
      baseUrl: BASE,
      fetch: fetchSimulado,
      tokenDeId: () => Promise.resolve('id-123'),
      empresaId: () => null,
      tokenAppCheck: () => Promise.resolve(null),
    });
    await cliente.GET('/empresas');
    const solicitud = fetchSimulado.mock.calls[0]?.[0];
    expect(solicitud?.headers.has('X-Empresa-Id')).toBe(false);
    expect(solicitud?.headers.has('X-Firebase-AppCheck')).toBe(false);
    expect(solicitud?.headers.get('Authorization')).toBe('Bearer id-123');
  });

  it('quita una cabecera X-Empresa-Id explícita vacía y no pone la empresa actual', async () => {
    const fetchSimulado = vi.fn<(solicitud: Request) => Promise<Response>>(() =>
      Promise.resolve(respuestaJson([])),
    );
    const cliente = crearCliente({
      baseUrl: BASE,
      fetch: fetchSimulado,
      tokenDeId: () => Promise.resolve('t'),
      empresaId: () => 'e0000000-0000-4000-8000-000000000001',
    });
    await cliente.GET('/parametros', {
      params: { header: { 'X-Empresa-Id': '' }, query: {} },
    });
    expect(fetchSimulado.mock.calls[0]?.[0].headers.has('X-Empresa-Id')).toBe(false);
  });

  it('funciona sin función de App Check (modo e2e) y con la base por defecto', async () => {
    const fetchSimulado = vi.fn<(solicitud: Request) => Promise<Response>>(() =>
      Promise.resolve(respuestaJson([])),
    );
    const cliente = crearCliente({
      baseUrl: BASE,
      fetch: fetchSimulado,
      tokenDeId: () => Promise.resolve('t'),
      empresaId: () => null,
    });
    await cliente.GET('/empresas');
    expect(fetchSimulado.mock.calls[0]?.[0].headers.has('X-Firebase-AppCheck')).toBe(false);
    // Sin `baseUrl` se usa `/v1`; una URL relativa no es válida fuera del navegador, así que solo
    // se comprueba que el cliente se construye.
    expect(() =>
      crearCliente({ tokenDeId: () => Promise.resolve('t'), empresaId: () => null }),
    ).not.toThrow();
  });
});
