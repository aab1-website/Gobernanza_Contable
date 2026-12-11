// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AYUDA, SECCIONES } from '../../manual/contenido';
import Manual from './index';

// Lo que `scripts/verificar-dist.mjs` prohíbe en la compilación.
const PROHIBIDAS = ['__prueba', 'VITE_IDENTIDAD'];

beforeEach(() => {
  window.location.hash = '';
});
afterEach(cleanup);

describe('pantalla del manual', () => {
  it('muestra el índice y todas las secciones con su fuente', () => {
    render(<Manual />);
    const indice = screen.getByRole('navigation', { name: 'Índice del manual' });
    for (const s of SECCIONES) {
      expect(indice.querySelector(`a[href="#/manual?seccion=${s.id}"]`)).not.toBeNull();
      expect(screen.getByRole('heading', { level: 3, name: s.titulo }).id).toBe(`manual-${s.id}`);
    }
    expect(screen.getAllByText('Fuente en el código')).toHaveLength(SECCIONES.length);
  });

  it('con #/manual?seccion=errores enfoca el título de esa sección', () => {
    window.location.hash = '#/manual?seccion=errores';
    render(<Manual />);
    expect(document.activeElement?.id).toBe('manual-errores');
  });

  it('cambiar la sección en el hash mueve el foco', () => {
    render(<Manual />);
    act(() => {
      window.location.hash = '#/manual?seccion=cuenta';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(document.activeElement?.id).toBe('manual-cuenta');
  });

  it('ninguna cadena del contenido contiene lo que verificar-dist prohíbe', () => {
    const texto = JSON.stringify({ SECCIONES, AYUDA });
    for (const prohibida of PROHIBIDAS) expect(texto).not.toContain(prohibida);
  });
});
