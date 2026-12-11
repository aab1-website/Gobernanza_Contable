// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { crearEntorno, type SolicitudVista } from '../../ui/entorno-prueba';
import { respuestaJson, respuestaProblema } from '../../test/utiles';
import { analizarTramos } from './modelo';
import Pantalla from './index';

afterEach(cleanup);

const YO_ADMIN = {
  usuarioId: 'u1',
  nombre: 'Ana',
  roles: ['Administrador de la empresa'],
  esAdministrador: true,
  segundoFactor: 'totp',
};
const ROLES = [
  { id: 'r1', nombre: 'Jefe de compras', reservado: false },
  { id: 'r2', nombre: 'Gerente', reservado: false },
];
const TRAMOS = [
  {
    id: 't1',
    familia: 'costo',
    desde: 0,
    hasta: 1000,
    rol: 'Jefe de compras',
    vigenteDesde: '2026-12-01',
  },
  {
    id: 't2',
    familia: 'costo',
    desde: 1000,
    hasta: null,
    rol: 'Gerente',
    vigenteDesde: '2026-12-01',
  },
];

function montar(rutas: Record<string, unknown>) {
  const entorno = crearEntorno({
    'GET /yo': YO_ADMIN,
    'GET /roles': ROLES,
    'GET /matriz': TRAMOS,
    ...rutas,
  });
  render(
    <entorno.Envoltorio>
      <Pantalla />
    </entorno.Envoltorio>,
  );
}

describe('modelo de la matriz', () => {
  it('detecta tramos superpuestos, límites inválidos y roles vacíos', () => {
    const f = (clave: number, desde: string, hasta: string, rol = 'Gerente') => ({
      clave,
      desde,
      hasta,
      rol,
    });
    expect(analizarTramos([f(1, '0', '1000'), f(2, '500', '2000')]).errores[0]).toMatch(
      /se superponen/,
    );
    expect(analizarTramos([f(1, '0', ''), f(2, '500', '2000')]).errores[0]).toMatch(
      /se superponen/,
    );
    expect(analizarTramos([f(1, '10', '10')]).errores[0]).toMatch(/mayor que «Desde»/);
    expect(analizarTramos([f(1, 'x', '')]).errores[0]).toMatch(/«Desde»/);
    expect(analizarTramos([f(1, '0', '1,5')]).errores[0]).toMatch(/«Hasta»/);
    expect(analizarTramos([f(1, '0', '', '')]).errores[0]).toMatch(/elija el rol/);
    expect(analizarTramos([]).tramos).toBeNull();
    expect(analizarTramos([f(1, '0', '100'), f(2, '100', '')]).tramos).toEqual([
      { desde: 0, hasta: 100, rol: 'Gerente' },
      { desde: 100, hasta: null, rol: 'Gerente' },
    ]);
  });
});

describe('pantalla Matriz', () => {
  it('una superposición se ve en el cliente y bloquea «Guardar»', async () => {
    montar({});
    const hasta = await screen.findByLabelText('costo: hasta, fila 1');
    await userEvent.clear(hasta);
    await userEvent.type(hasta, '2000');
    expect(await screen.findByText(/Los tramos de las filas 1 y 2 se superponen/)).toBeTruthy();
    const guardar = screen.getAllByRole('button', { name: 'Guardar' })[0];
    expect(guardar).toHaveProperty('disabled', true);
  });

  it('guarda los tramos con importes en Bs y muestra los avisos de vacíos', async () => {
    const envios: SolicitudVista[] = [];
    montar({
      'PUT /matriz/costo': (s: SolicitudVista) => {
        envios.push(s);
        return respuestaJson({
          tramos: TRAMOS,
          avisos: ['Hay un vacío entre 500 y 1000 Bs'],
        });
      },
    });
    const hasta = await screen.findByLabelText('costo: hasta, fila 1');
    await userEvent.clear(hasta);
    await userEvent.type(hasta, '500.50');
    const desde = screen.getByLabelText('costo: desde, fila 2');
    await userEvent.clear(desde);
    await userEvent.type(desde, '600');
    await userEvent.click(screen.getAllByRole('button', { name: 'Guardar' })[0] as HTMLElement);
    expect(await screen.findByText('Hay un vacío entre 500 y 1000 Bs')).toBeTruthy();
    expect(envios[0]?.cuerpo).toEqual({
      tramos: [
        { desde: 0, hasta: 500.5, rol: 'Jefe de compras' },
        { desde: 600, hasta: null, rol: 'Gerente' },
      ],
    });
  });

  it('muestra los errores del 422 y permite agregar y quitar tramos', async () => {
    montar({
      'PUT /matriz/costo': () =>
        respuestaProblema(422, {
          title: 'Matriz no válida',
          detail: 'El rol no existe',
          errores: ['El rol «Fantasma» no existe'],
        }),
    });
    await screen.findByLabelText('costo: hasta, fila 1');
    await userEvent.click(screen.getAllByRole('button', { name: 'Guardar' })[0] as HTMLElement);
    expect(await screen.findByText('El rol «Fantasma» no existe')).toBeTruthy();
    await userEvent.click(
      screen.getAllByRole('button', { name: 'Agregar tramo' })[1] as HTMLElement,
    );
    expect(await screen.findByLabelText('ingreso: desde, fila 1')).toBeTruthy();
    await userEvent.click(screen.getAllByRole('button', { name: 'Quitar' })[0] as HTMLElement);
    await waitFor(() => {
      expect(screen.queryByLabelText('costo: desde, fila 2')).toBeNull();
    });
  });

  it('sin ser administrador la tabla es de solo lectura', async () => {
    montar({ 'GET /yo': { ...YO_ADMIN, esAdministrador: false } });
    const desde = await screen.findByLabelText('costo: desde, fila 1');
    expect(desde).toHaveProperty('disabled', true);
    expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull();
  });
});
