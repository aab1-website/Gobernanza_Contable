import { vi } from 'vitest';
import { crearEstado, type EstadoIdentidad, type ProveedorIdentidad } from '../identidad/proveedor';

export function respuestaJson(
  cuerpo: unknown,
  estado = 200,
  cabeceras: HeadersInit = {},
): Response {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { 'content-type': 'application/json', ...cabeceras },
  });
}

export function respuestaProblema(
  estado: number,
  problema: { title: string; detail?: string; errores?: string[] },
  cabeceras: HeadersInit = {},
): Response {
  return new Response(JSON.stringify({ status: estado, ...problema }), {
    status: estado,
    headers: { 'content-type': 'application/problem+json', ...cabeceras },
  });
}

/** Proveedor de identidad simulado, con el estado inicial que se pida. */
export function proveedorFalso(inicial: EstadoIdentidad = { tipo: 'sinSesion' }) {
  const { estado$, fijar } = crearEstado(inicial);
  const proveedor = {
    estado$,
    ingresarConCorreo: vi.fn(() => Promise.resolve()),
    ingresarConGoogle: vi.fn(() => Promise.resolve()),
    resolverTotp: vi.fn(() => Promise.resolve()),
    enrolarTotp: vi.fn(() => Promise.resolve({ secreto: 'S', urlQr: 'otpauth://x' })),
    confirmarEnrolamiento: vi.fn(() => Promise.resolve()),
    salir: vi.fn(() => Promise.resolve()),
    tokenDeId: vi.fn(() => Promise.resolve('token-de-id')),
  } satisfies ProveedorIdentidad;
  return { proveedor, fijar };
}
