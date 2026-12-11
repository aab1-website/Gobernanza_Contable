import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import type { IdVista } from '../app/rutas';

/** Cada pantalla se carga bajo demanda desde `src/pantallas/<vista>/index.tsx`. */
export const PANTALLAS: Readonly<Record<IdVista, LazyExoticComponent<ComponentType>>> = {
  panel: lazy(() => import('./panel/index')),
  flujos: lazy(() => import('./flujos/index')),
  disenador: lazy(() => import('./disenador/index')),
  matriz: lazy(() => import('./matriz/index')),
  ejecucion: lazy(() => import('./ejecucion/index')),
  tabla: lazy(() => import('./tabla/index')),
  traza: lazy(() => import('./traza/index')),
  parametros: lazy(() => import('./parametros/index')),
  personas: lazy(() => import('./personas/index')),
  cuenta: lazy(() => import('./cuenta/index')),
  manual: lazy(() => import('./manual/index')),
};
