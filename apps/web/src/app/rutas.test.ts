// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { VISTAS, hashDeVista, vistaDeHash } from './rutas';

describe('rutas por hash', () => {
  it('reconoce las vistas con o sin barra', () => {
    expect(vistaDeHash('#/flujos')).toBe('flujos');
    expect(vistaDeHash('#cuenta')).toBe('cuenta');
    expect(vistaDeHash('#/disenador/abc?x=1')).toBe('disenador');
    expect(vistaDeHash('#/manual?seccion=ejecucion')).toBe('manual');
  });

  it('una vista desconocida o vacía lleva al panel', () => {
    expect(vistaDeHash('')).toBe('panel');
    expect(vistaDeHash('#/nada')).toBe('panel');
  });

  it('hashDeVista es la inversa de vistaDeHash', () => {
    for (const vista of VISTAS) expect(vistaDeHash(hashDeVista(vista.id))).toBe(vista.id);
  });

  it('declara las once vistas, con tabla y traza deshabilitadas', () => {
    expect(VISTAS.map((v) => v.id)).toEqual([
      'panel',
      'flujos',
      'disenador',
      'matriz',
      'ejecucion',
      'tabla',
      'traza',
      'parametros',
      'personas',
      'cuenta',
      'manual',
    ]);
    expect(VISTAS.filter((v) => 'deshabilitada' in v).map((v) => v.id)).toEqual(['tabla', 'traza']);
  });
});
