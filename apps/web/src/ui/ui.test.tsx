// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ErrorApi } from '../api/errores';
import { destinoDeVista, irA, leerParametroHash } from './hash';
import { ListaAvisos, MensajeError } from './MensajeError';

afterEach(() => {
  cleanup();
  window.location.hash = '';
});

describe('hash', () => {
  it('lee y arma parámetros del hash', () => {
    expect(leerParametroHash('#/disenador?flujo=abc', 'flujo')).toBe('abc');
    expect(leerParametroHash('#/disenador', 'flujo')).toBeNull();
    expect(destinoDeVista('flujos')).toBe('#/flujos');
    expect(destinoDeVista('disenador', { flujo: 'x' })).toBe('#/disenador?flujo=x');
    irA('cuenta');
    expect(window.location.hash).toBe('#/cuenta');
  });
});

describe('MensajeError', () => {
  it('no muestra nada sin error y da un mensaje genérico ante un error de red', () => {
    const { container, rerender } = render(<MensajeError error={null} />);
    expect(container.textContent).toBe('');
    rerender(<MensajeError error={new TypeError('red')} />);
    expect(screen.getByRole('alert').textContent).toMatch(/No se pudo completar la acción/);
  });

  it('lista los errores de un 422 y no ofrece Cuenta si no es de segundo factor', () => {
    const error = new ErrorApi(422, {
      titulo: 'Datos no válidos',
      detalle: 'Revise el diseño.',
      errores: ['Uno', 'Dos'],
    });
    render(<MensajeError error={error} />);
    expect(screen.getByText('Uno')).toBeTruthy();
    expect(screen.getByText('Dos')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('ListaAvisos no pinta nada si no hay avisos', () => {
    const { container } = render(<ListaAvisos titulo="Avisos" avisos={[]} />);
    expect(container.textContent).toBe('');
  });
});
