import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { crearCliente } from '../api/cliente';
import { crearQueryClient } from '../api/consultas';
import { ApiProvider } from '../api/contexto';
import { crearAlmacenEmpresa } from '../empresa/almacen';
import { respuestaJson } from '../test/utiles';

export const EMPRESA_PRUEBA = 'e0000000-0000-4000-8000-000000000001';

export interface SolicitudVista {
  metodo: string;
  ruta: string;
  cabeceras: Headers;
  cuerpo: unknown;
}

type Manejador = (solicitud: SolicitudVista) => Response | Promise<Response>;

/**
 * Entorno de las pruebas de pantalla: cliente real contra un `fetch` simulado. Las respuestas por
 * ruta (`«GET /flujos»`) se pasan en `rutas`; lo no previsto responde 404.
 */
export function crearEntorno(rutas: Record<string, Manejador | unknown>) {
  const solicitudes: SolicitudVista[] = [];
  const queryClient = crearQueryClient();
  queryClient.setDefaultOptions({
    ...queryClient.getDefaultOptions(),
    queries: { retry: false, staleTime: 0 },
  });
  const almacen = crearAlmacenEmpresa(queryClient);
  almacen.seleccionar(EMPRESA_PRUEBA);
  const cliente = crearCliente({
    baseUrl: 'http://localhost/v1',
    tokenDeId: () => Promise.resolve('t'),
    empresaId: almacen.obtener,
    fetch: async (solicitud) => {
      const url = new URL(solicitud.url);
      const texto = solicitud.method === 'GET' ? '' : await solicitud.clone().text();
      const vista: SolicitudVista = {
        metodo: solicitud.method,
        ruta: url.pathname.replace(/^\/v1/, ''),
        cabeceras: solicitud.headers,
        cuerpo: texto === '' ? undefined : (JSON.parse(texto) as unknown),
      };
      solicitudes.push(vista);
      const clave = `${vista.metodo} ${vista.ruta}`;
      const previsto = rutas[clave];
      if (previsto === undefined)
        return respuestaJson({ title: 'No encontrado', status: 404 }, 404);
      return typeof previsto === 'function'
        ? (previsto as Manejador)(vista)
        : respuestaJson(previsto);
    },
  });
  function Envoltorio({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <ApiProvider cliente={cliente} almacen={almacen}>
          {children}
        </ApiProvider>
      </QueryClientProvider>
    );
  }
  return { Envoltorio, solicitudes, queryClient };
}
