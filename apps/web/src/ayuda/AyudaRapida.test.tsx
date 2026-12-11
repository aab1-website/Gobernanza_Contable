// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { VISTAS, tituloDeVista } from '../app/rutas';
import { AYUDA, SECCIONES } from '../manual/contenido';
import { AyudaRapida } from './AyudaRapida';

afterEach(cleanup);

describe('contenido de la ayuda', () => {
  it('cada vista tiene de 3 a 5 pasos y una sección del manual que existe', () => {
    const ids = new Set(SECCIONES.map((s) => s.id));
    for (const vista of VISTAS) {
      const ayuda = AYUDA[vista.id];
      expect(ayuda.pasos.length).toBeGreaterThanOrEqual(3);
      expect(ayuda.pasos.length).toBeLessThanOrEqual(5);
      expect(ids.has(ayuda.seccion)).toBe(true);
    }
  });
});

describe('AyudaRapida', () => {
  it('abre y cierra con el botón y con Escape', async () => {
    render(<AyudaRapida vista="personas" />);
    const boton = screen.getByRole('button', { name: 'Ayuda: Personas' });
    expect(boton.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('region')).toBeNull();
    await userEvent.click(boton);
    expect(boton.getAttribute('aria-expanded')).toBe('true');
    expect(boton.getAttribute('aria-controls')).toBe('ayuda-personas');
    expect(screen.getByRole('region').id).toBe('ayuda-personas');
    await userEvent.click(boton);
    expect(screen.queryByRole('region')).toBeNull();
    await userEvent.click(boton);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('region')).toBeNull();
    expect(document.activeElement).toBe(boton);
  });

  it('enlaza a la sección del manual', async () => {
    render(<AyudaRapida vista="ejecucion" />);
    await userEvent.click(screen.getByRole('button', { name: 'Ayuda: Ejecución' }));
    const enlace = screen.getByRole('link', { name: 'Ver en el manual' });
    expect(enlace.getAttribute('href')).toBe('#/manual?seccion=ejecucion');
  });

  it('el manual no se enlaza a sí mismo', async () => {
    render(<AyudaRapida vista="manual" />);
    await userEvent.click(screen.getByRole('button', { name: 'Ayuda: Manual' }));
    expect(screen.queryByRole('link', { name: 'Ver en el manual' })).toBeNull();
  });

  it('el título accesible sale de la lista de vistas', () => {
    expect(tituloDeVista('matriz')).toBe('Matriz de autoridad');
  });
});
