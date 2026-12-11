// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { proveedorFalso, respuestaJson } from '../test/utiles';
import { Aplicacion } from './Aplicacion';

function simularAncho(angosto: boolean): void {
  window.matchMedia = vi.fn((consulta: string) => ({
    matches: angosto,
    media: consulta,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

function montar() {
  const { proveedor } = proveedorFalso({ tipo: 'activo', correo: 'ana@ejemplo.test' });
  return render(
    <Aplicacion
      proveedor={proveedor}
      fetchApi={() => Promise.resolve(respuestaJson([]))}
      baseUrl="http://localhost/v1"
    />,
  );
}

const botonMenu = () => screen.getByRole('button', { name: 'Menú' });
const cuerpo = () => document.querySelector('.cuerpo');

beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '';
  simularAncho(false);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('menú lateral en pantalla ancha', () => {
  it('empieza expandido', async () => {
    montar();
    await screen.findByText('ana@ejemplo.test');
    expect(botonMenu().getAttribute('aria-expanded')).toBe('true');
    expect(botonMenu().getAttribute('aria-controls')).toBe('menu-lateral');
    expect(cuerpo()?.getAttribute('data-menu')).toBe('expandido');
  });

  it('el botón alterna a íconos, lo guarda y lo recuerda al volver a montar', async () => {
    montar();
    await userEvent.click(botonMenu());
    expect(botonMenu().getAttribute('aria-expanded')).toBe('false');
    expect(cuerpo()?.getAttribute('data-menu')).toBe('iconos');
    expect(window.localStorage.getItem('gc.menu')).toBe('iconos');
    cleanup();
    montar();
    await screen.findByText('ana@ejemplo.test');
    expect(cuerpo()?.getAttribute('data-menu')).toBe('iconos');
    expect(botonMenu().getAttribute('aria-expanded')).toBe('false');
  });

  it('un valor inválido guardado da expandido', async () => {
    window.localStorage.setItem('gc.menu', 'cualquier-cosa');
    montar();
    await screen.findByText('ana@ejemplo.test');
    expect(cuerpo()?.getAttribute('data-menu')).toBe('expandido');
  });

  it('un error del almacenamiento da expandido y no rompe el botón', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('bloqueado');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('bloqueado');
    });
    montar();
    await screen.findByText('ana@ejemplo.test');
    expect(cuerpo()?.getAttribute('data-menu')).toBe('expandido');
    await userEvent.click(botonMenu());
    expect(cuerpo()?.getAttribute('data-menu')).toBe('iconos');
  });

  it('en modo íconos las vistas siguen siendo enlaces con su nombre', async () => {
    window.localStorage.setItem('gc.menu', 'iconos');
    montar();
    const enlace = await screen.findByRole('link', { name: 'Personas' });
    expect(enlace.getAttribute('title')).toBe('Personas');
  });

  it('tabla y trazabilidad no son enlaces', async () => {
    montar();
    await screen.findByRole('link', { name: 'Panel' });
    expect(screen.queryByRole('link', { name: 'Tabla unificada' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Trazabilidad' })).toBeNull();
    expect(screen.getAllByTitle('Disponible en la fase 4')).toHaveLength(2);
  });
});

describe('menú lateral en pantalla angosta', () => {
  beforeEach(() => {
    simularAncho(true);
  });

  it('empieza cerrado, abre sobre la pantalla y Escape lo cierra devolviendo el foco', async () => {
    montar();
    await screen.findByText('ana@ejemplo.test');
    expect(botonMenu().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('link', { name: 'Personas' })).toBeNull();
    await userEvent.click(botonMenu());
    expect(botonMenu().getAttribute('aria-expanded')).toBe('true');
    expect(cuerpo()?.getAttribute('data-movil-abierto')).toBe('true');
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Panel' }));
    await userEvent.keyboard('{Escape}');
    expect(botonMenu().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(botonMenu());
    // No se guarda: el estado angosto no cambia la preferencia de escritorio.
    expect(window.localStorage.getItem('gc.menu')).toBeNull();
  });

  it('Escape con la ayuda abierta cierra solo la ayuda y no el menú', async () => {
    montar();
    await userEvent.click(await screen.findByRole('button', { name: 'Menú' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Ayuda: Panel' }));
    expect(screen.getByRole('region')).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('region')).toBeNull();
    expect(botonMenu().getAttribute('aria-expanded')).toBe('true');
    await userEvent.keyboard('{Escape}');
    expect(botonMenu().getAttribute('aria-expanded')).toBe('false');
  });

  it('elegir una vista cierra el panel', async () => {
    montar();
    await userEvent.click(await screen.findByRole('button', { name: 'Menú' }));
    await userEvent.click(screen.getByRole('link', { name: 'Flujos' }));
    expect(botonMenu().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('link', { name: 'Flujos' })).toBeNull();
  });
});
