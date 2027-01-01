import type { paths } from '@gobernanza/contrato';
import createClient from 'openapi-fetch';

export interface DependenciasCliente {
  /** Token de ID de la persona (`Authorization: Bearer`). */
  tokenDeId: () => Promise<string>;
  /** Empresa elegida o `null` (la cabecera `X-Empresa-Id` solo se envía si hay una). */
  empresaId: () => string | null;
  /** Token de App Check; `null` si no hay (por ejemplo, en el modo e2e). */
  tokenAppCheck?: () => Promise<string | null>;
  baseUrl?: string;
  fetch?: (solicitud: Request) => Promise<Response>;
}

/**
 * Cliente tipado del contrato. Un middleware agrega `Authorization`, `X-Empresa-Id` y
 * `X-Firebase-AppCheck`. La `Idempotency-Key` NO se genera aquí: la fija quien dispara la acción
 * (ver `useMutacionApi`) para que el reintento use la misma clave.
 */
export function crearCliente(dependencias: DependenciasCliente) {
  const opciones = {
    baseUrl: dependencias.baseUrl ?? '/v1',
    ...(dependencias.fetch ? { fetch: dependencias.fetch } : {}),
  };
  const cliente = createClient<paths>(opciones);
  cliente.use({
    async onRequest({ request }) {
      // La empresa se lee ANTES de cualquier `await`; si la acción ya trae la suya (cabecera
      // explícita), esa gana: un reintento nunca sale hacia otra empresa.
      // Una cabecera explícita vacía se quita y no se reemplaza por la empresa actual.
      const explicita = request.headers.get('X-Empresa-Id');
      if (explicita === null) {
        const empresa = dependencias.empresaId();
        if (empresa !== null) request.headers.set('X-Empresa-Id', empresa);
      } else if (explicita === '') {
        request.headers.delete('X-Empresa-Id');
      }
      request.headers.set('Authorization', `Bearer ${await dependencias.tokenDeId()}`);
      const appCheck = (await dependencias.tokenAppCheck?.()) ?? null;
      if (appCheck !== null) request.headers.set('X-Firebase-AppCheck', appCheck);
      return request;
    },
  });
  return cliente;
}

export type ClienteApi = ReturnType<typeof crearCliente>;
