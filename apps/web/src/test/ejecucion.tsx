import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { ApiProvider } from '../api/contexto';
import { crearCliente } from '../api/cliente';
import { crearQueryClient } from '../api/consultas';
import { crearAlmacenEmpresa } from '../empresa/almacen';
import { IdentidadProvider } from '../identidad/contexto';
import { proveedorFalso } from './utiles';

export const EMPRESA = '11111111-1111-4111-8111-111111111111';

/** Dibuja una pantalla con la API simulada por `manejador` y la empresa `EMPRESA` elegida. */
export function dibujar(
  ui: ReactElement,
  manejador: (solicitud: Request) => Promise<Response> | Response,
  estadoIdentidad: Parameters<typeof proveedorFalso>[0] = {
    tipo: 'activo',
    correo: 'ana@ejemplo.test',
  },
) {
  const { proveedor } = proveedorFalso(estadoIdentidad);
  const queryClient = crearQueryClient();
  const almacen = crearAlmacenEmpresa(queryClient);
  almacen.seleccionar(EMPRESA);
  const solicitudes: Request[] = [];
  const cliente = crearCliente({
    tokenDeId: () => proveedor.tokenDeId(),
    empresaId: almacen.obtener,
    baseUrl: 'http://localhost/v1',
    fetch: async (solicitud) => {
      solicitudes.push(solicitud.clone());
      return manejador(solicitud);
    },
  });
  const resultado = render(
    <IdentidadProvider proveedor={proveedor}>
      <QueryClientProvider client={queryClient}>
        <ApiProvider cliente={cliente} almacen={almacen}>
          {ui}
        </ApiProvider>
      </QueryClientProvider>
    </IdentidadProvider>,
  );
  return { ...resultado, proveedor, solicitudes };
}

const HUELLA = 'a'.repeat(64);

export function instanciaDe(extra: Record<string, unknown> = {}) {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    codigo: 'CP-0001',
    estado: 'en_curso',
    pasoActual: 2,
    flujoId: '33333333-3333-4333-8333-333333333333',
    version: 1,
    esSolicitante: false,
    datos: {
      descripcion: 'Compra de insumos',
      contraparte: 'Proveedor SRL',
      importe: '100.00',
      documentoNumero: null,
      fechaDocumento: '2026-12-01',
      medioPago: null,
      conFactura: true,
      tipoCompra: null,
    },
    pendiente: {
      tipo: 'decision',
      pasoOrden: 2,
      rolExigido: 'Gerente',
      origen: 'rol',
      recomendacionAgente: null,
      bloqueo: null,
    },
    ...extra,
  };
}

export function resumenDe(extra: Record<string, unknown> = {}) {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    codigo: 'CP-0001',
    flujoId: '33333333-3333-4333-8333-333333333333',
    flujo: 'Compra de bienes',
    version: 1,
    estado: 'en_curso',
    pasoActual: 2,
    pasoNombre: 'Aprobar compra',
    descripcion: 'Compra de insumos',
    contraparte: 'Proveedor SRL',
    importe: '100.00',
    solicitante: 'Ana',
    esSolicitante: true,
    creadoEn: '2026-12-01T12:00:00.000000Z',
    pendiente: null,
    meCorresponde: true,
    ...extra,
  };
}

export const TOTALES = { enCurso: 3, bloqueadas: 1, rechazadas: 0, completadas: 4 };

export function accionDe(extra: Record<string, unknown> = {}) {
  return {
    secuencia: 1,
    paso: 'Solicitud',
    actorTipo: 'persona',
    actor: 'Ana',
    resultado: 'Iniciada',
    creadoEn: '2026-12-01T12:00:00.000000Z',
    huellaPrevia: '0'.repeat(64),
    huella: HUELLA,
    evidencias: [],
    ...extra,
  };
}
