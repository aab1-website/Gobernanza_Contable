import { QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiProvider } from '../api/contexto';
import { crearCliente } from '../api/cliente';
import { crearQueryClient } from '../api/consultas';
import { crearAlmacenEmpresa } from '../empresa/almacen';
import { IdentidadProvider, useEstadoIdentidad } from '../identidad/contexto';
import { Ingreso } from '../identidad/Ingreso';
import type { ProveedorIdentidad } from '../identidad/proveedor';
import { Marco } from './Marco';

interface Props {
  proveedor: ProveedorIdentidad;
  tokenAppCheck?: () => Promise<string | null>;
  /** Solo para las pruebas: `fetch` y base de la API. */
  fetchApi?: (solicitud: Request) => Promise<Response>;
  baseUrl?: string;
}

function SesionActiva({
  proveedor,
  correo,
  tokenAppCheck,
  fetchApi,
  baseUrl,
}: Props & { correo: string }) {
  // Una sesión activa tiene su propia caché y su propio almacén de empresa: al salir se descartan.
  const [{ queryClient, almacen, cliente }] = useState(() => {
    const queryClient = crearQueryClient();
    const almacen = crearAlmacenEmpresa(queryClient);
    const cliente = crearCliente({
      tokenDeId: () => proveedor.tokenDeId(),
      empresaId: almacen.obtener,
      ...(tokenAppCheck ? { tokenAppCheck } : {}),
      ...(fetchApi ? { fetch: fetchApi } : {}),
      ...(baseUrl ? { baseUrl } : {}),
    });
    return { queryClient, almacen, cliente };
  });
  return (
    <QueryClientProvider client={queryClient}>
      <ApiProvider cliente={cliente} almacen={almacen}>
        <Marco correo={correo} />
      </ApiProvider>
    </QueryClientProvider>
  );
}

function Puerta(props: Props) {
  const estado = useEstadoIdentidad();
  if (estado.tipo === 'cargando') return <p className="wrap mut">Cargando…</p>;
  if (estado.tipo === 'activo') {
    return <SesionActiva {...props} correo={estado.correo} />;
  }
  return <Ingreso />;
}

export function Aplicacion(props: Props) {
  return (
    <IdentidadProvider proveedor={props.proveedor}>
      <Puerta {...props} />
    </IdentidadProvider>
  );
}
