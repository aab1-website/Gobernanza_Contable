// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { irA } from './hash';
import { MENSAJE_BORRADOR, confirmarSalida, useAvisoDeSalida } from './salida';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.location.hash = '';
});

function Prueba({ activo }: { activo: boolean }) {
  useAvisoDeSalida(activo);
  return <a href="#/panel">Panel</a>;
}

function descargar(): boolean {
  const evento = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(evento);
  return evento.defaultPrevented;
}

describe('aviso de salida', () => {
  it('sin borrador se sale sin preguntar', () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<Prueba activo={false} />);
    expect(confirmarSalida()).toBe(true);
    expect(fireEvent.click(screen.getByText('Panel'))).toBe(true);
    expect(descargar()).toBe(false);
    expect(confirmar).not.toHaveBeenCalled();
  });

  it('con borrador, el clic en un enlace interno se cancela si no se confirma', () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<Prueba activo />);
    expect(fireEvent.click(screen.getByText('Panel'))).toBe(false);
    expect(confirmar).toHaveBeenCalledWith(MENSAJE_BORRADOR);
    expect(descargar()).toBe(true);
  });

  it('con borrador, el clic sigue si se confirma', () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<Prueba activo />);
    expect(fireEvent.click(screen.getByText('Panel'))).toBe(true);
    expect(confirmar).toHaveBeenCalledTimes(1);
  });

  it('no pregunta ante el mismo hash ni ante Ctrl+clic', () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<Prueba activo />);
    fireEvent.click(screen.getByText('Panel'), { ctrlKey: true });
    window.location.hash = '#/panel';
    fireEvent.click(screen.getByText('Panel'));
    expect(confirmar).not.toHaveBeenCalled();
  });

  it('`irA` no cambia el hash si no se confirma', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    window.location.hash = '#/flujos';
    render(<Prueba activo />);
    irA('panel');
    expect(window.location.hash).toBe('#/flujos');
  });

  it('al desmontar deja de preguntar', () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { unmount } = render(<Prueba activo />);
    unmount();
    const enlace = document.body.appendChild(document.createElement('a'));
    enlace.setAttribute('href', '#/panel');
    expect(fireEvent.click(enlace)).toBe(true);
    expect(descargar()).toBe(false);
    expect(confirmar).not.toHaveBeenCalled();
    enlace.remove();
  });
});
