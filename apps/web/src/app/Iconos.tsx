import type { ReactNode } from 'react';
import type { IdVista } from './rutas';

const TRAZOS: Record<IdVista, ReactNode> = {
  panel: <path d="M3 3h5v6H3zM10 3h5v3h-5zM10 8h5v7h-5zM3 11h5v4H3z" />,
  flujos: <path d="M3 4h4v3H3zM11 4h4v3h-4zM7 5.5h4M7 12h4M5 7v5h2M13 7v5h-2M7 10.5h4v3H7z" />,
  disenador: <path d="M3 15l1-4 8-8 3 3-8 8zM11 5l3 3" />,
  matriz: <path d="M3 3h12v12H3zM3 7h12M3 11h12M7 3v12M11 3v12" />,
  ejecucion: <path d="M5 3l10 6-10 6z" />,
  tabla: <path d="M3 4h12v10H3zM3 8h12M7 8v6" />,
  traza: <path d="M4 14a2 2 0 100-.01M14 4a2 2 0 100-.01M5.5 12.5l7-7" />,
  parametros: <path d="M3 5h12M3 9h12M3 13h12M6 3v4M12 7v4M8 11v4" />,
  personas: <path d="M9 8a3 3 0 100-.01M3 15c0-3 2.5-5 6-5s6 2 6 5" />,
  cuenta: <path d="M9 2l6 2v5c0 3.5-2.5 5.5-6 7-3.5-1.5-6-3.5-6-7V4z" />,
  manual: <path d="M3 3h5a2 2 0 012 2v10a2 2 0 00-2-2H3zM15 3h-5a2 2 0 00-2 2v10a2 2 0 012-2h5z" />,
};

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg
      className="icono"
      width="18"
      height="18"
      viewBox="0 0 18 18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/** Ícono de una vista, decorativo. */
export function Icono({ vista }: { vista: IdVista }) {
  return <Svg>{TRAZOS[vista]}</Svg>;
}

/** Ícono del botón del menú (tres rayas). */
export function IconoMenu() {
  return (
    <Svg>
      <path d="M3 5h12M3 9h12M3 13h12" />
    </Svg>
  );
}
