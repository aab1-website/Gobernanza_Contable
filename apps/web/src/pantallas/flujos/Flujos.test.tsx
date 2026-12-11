// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { crearEntorno, type SolicitudVista } from '../../ui/entorno-prueba';
import { respuestaJson, respuestaProblema } from '../../test/utiles';
import Pantalla from './index';

afterEach(() => {
  cleanup();
  window.location.hash = '';
});

const YO = {
  usuarioId: 'u1',
  nombre: 'Ana',
  roles: [],
  esAdministrador: true,
  segundoFactor: 'totp',
};

const FLUJOS = [
  {
    id: 'f0000000-0000-4000-8000-000000000001',
    nombre: 'Compra de bienes',
    familia: 'costo',
    tratamientoFiscal: 'iva',
    versionVigente: 2,
  },
  {
    id: 'f0000000-0000-4000-8000-000000000002',
    nombre: 'Venta de servicios',
    familia: 'ingreso',
    tratamientoFiscal: 'sin_iva',
    versionVigente: null,
    codigoApqc: '3.5',
  },
];

describe('pantalla Flujos', () => {
  it('lista los flujos y lleva a Diseñar y a Ejecutar con el flujo elegido', async () => {
    const entorno = crearEntorno({ 'GET /yo': YO, 'GET /flujos': FLUJOS });
    render(
      <entorno.Envoltorio>
        <Pantalla />
      </entorno.Envoltorio>,
    );
    expect(await screen.findByText('Compra de bienes')).toBeTruthy();
    expect(screen.getByText('v2')).toBeTruthy();
    expect(screen.getByText('Sin publicar')).toBeTruthy();
    expect(screen.getByText('Sin IVA')).toBeTruthy();
    await userEvent.click(screen.getAllByRole('button', { name: 'Diseñar' })[1] as HTMLElement);
    expect(window.location.hash).toBe('#/disenador?flujo=f0000000-0000-4000-8000-000000000002');
    await userEvent.click(screen.getAllByRole('button', { name: 'Ejecutar' })[0] as HTMLElement);
    expect(window.location.hash).toBe('#/ejecucion?flujo=f0000000-0000-4000-8000-000000000001');
  });

  it('«Nuevo flujo» envía nombre, familia y tratamiento con clave de idempotencia', async () => {
    const envios: SolicitudVista[] = [];
    const entorno = crearEntorno({
      'GET /yo': YO,
      'GET /flujos': FLUJOS,
      'POST /flujos': (s: SolicitudVista) => {
        envios.push(s);
        return respuestaJson({ ...FLUJOS[0], id: 'f0000000-0000-4000-8000-000000000009' }, 201);
      },
    });
    render(
      <entorno.Envoltorio>
        <Pantalla />
      </entorno.Envoltorio>,
    );
    await screen.findByText('Compra de bienes');
    await userEvent.click(screen.getByRole('button', { name: 'Nuevo flujo' }));
    const crear = screen.getByRole('button', { name: 'Crear flujo' });
    expect(crear).toHaveProperty('disabled', true);
    await userEvent.type(screen.getByLabelText('Nombre'), 'Pago a proveedores');
    await userEvent.selectOptions(screen.getByLabelText('Familia'), 'ingreso');
    await userEvent.selectOptions(screen.getByLabelText('Tratamiento fiscal'), 'sin_iva');
    await userEvent.click(crear);
    await waitFor(() => {
      expect(envios).toHaveLength(1);
    });
    expect(envios[0]?.cuerpo).toEqual({
      nombre: 'Pago a proveedores',
      familia: 'ingreso',
      tratamientoFiscal: 'sin_iva',
    });
    expect(envios[0]?.cabeceras.get('Idempotency-Key')).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Crear flujo' })).toBeNull();
    });
  });

  it('quien no es administrador no ve «Nuevo flujo»', async () => {
    const entorno = crearEntorno({
      'GET /yo': { ...YO, esAdministrador: false },
      'GET /flujos': FLUJOS,
    });
    render(
      <entorno.Envoltorio>
        <Pantalla />
      </entorno.Envoltorio>,
    );
    await screen.findByText('Compra de bienes');
    expect(screen.queryByRole('button', { name: 'Nuevo flujo' })).toBeNull();
  });

  it('muestra el error de la API al crear', async () => {
    const entorno = crearEntorno({
      'GET /yo': YO,
      'GET /flujos': [],
      'POST /flujos': () =>
        respuestaProblema(403, { title: 'Prohibido', detail: 'Se requiere el rol Administrador' }),
    });
    render(
      <entorno.Envoltorio>
        <Pantalla />
      </entorno.Envoltorio>,
    );
    expect(await screen.findByText('La empresa aún no tiene flujos.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Nuevo flujo' }));
    await userEvent.type(screen.getByLabelText('Nombre'), 'Otro flujo');
    await userEvent.click(screen.getByRole('button', { name: 'Crear flujo' }));
    expect(await screen.findByText('Se requiere el rol Administrador')).toBeTruthy();
  });
});
