import type { components } from '@gobernanza/contrato';
import { useEmpresa } from '../../api/contexto';
import { ErrorApi } from '../../api/errores';

export type Instancia = components['schemas']['Instancia'];
export type InstanciaResumen = components['schemas']['InstanciaResumen'];
export type Accion = components['schemas']['Accion'];
export type Paso = components['schemas']['Paso'];
export type Flujo = components['schemas']['Flujo'];
export type Evidencia = components['schemas']['Evidencia'];

export const ESTADOS = {
  en_curso: { texto: 'En curso', clase: 'p-info' },
  bloqueada: { texto: 'Bloqueada', clase: 'p-warn' },
  rechazada: { texto: 'Rechazada', clase: 'p-bad' },
  completada: { texto: 'Completada', clase: 'p-ok' },
} as const;

export function EtiquetaEstado({ estado }: { estado: keyof typeof ESTADOS }) {
  const { texto, clase } = ESTADOS[estado];
  return <span className={`pill ${clase}`}>{texto}</span>;
}

/** Huella abreviada para la vista: los 12 primeros caracteres. */
export function abreviarHuella(huella: string): string {
  return huella.length > 12 ? `${huella.slice(0, 12)}…` : huella;
}

export function formatearFecha(iso: string): string {
  const fecha = new Date(iso);
  return Number.isNaN(fecha.getTime())
    ? iso
    : fecha.toLocaleString('es-BO', { timeZone: 'America/La_Paz' });
}

/** Hoy en La Paz como `AAAA-MM-DD` (la API rechaza una fecha de documento posterior). */
export function hoyEnLaPaz(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/La_Paz',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(ahora);
}

/** Empresa elegida; las consultas de las pantallas solo corren cuando hay una. */
export function useEmpresaActiva(): string | null {
  return useEmpresa().empresaId;
}

export function SinEmpresa() {
  return <p className="mut">Elija una empresa para continuar.</p>;
}

/** Muestra el error traducido de la API (título, detalle del servidor y lista de errores). */
export function MensajeError({ error }: { error: unknown }) {
  if (error === null || error === undefined) return null;
  if (error instanceof ErrorApi) {
    return (
      <div className="msg m-bad" role="alert">
        <b>{error.traducido.titulo}.</b> {error.traducido.detalle}
        {error.traducido.errores.length > 0 && (
          <ul className="clean">
            {error.traducido.errores.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
      </div>
    );
  }
  return (
    <div className="msg m-bad" role="alert">
      No se pudo completar la solicitud. Revise la conexión e intente de nuevo.
    </div>
  );
}
