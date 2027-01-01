// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { crearEntorno, type SolicitudVista } from '../../test/entorno';
import { respuestaJson, respuestaProblema } from '../../test/utiles';
import Pantalla from './index';

afterEach(cleanup);

const ID_ROL_ADMIN = 'a0000000-0000-4000-8000-000000000001';
const ID_ROL = 'a0000000-0000-4000-8000-000000000002';
const ID_PERSONA = 'b0000000-0000-4000-8000-000000000001';
const YO = {
  usuarioId: 'u1',
  nombre: 'Ana',
  roles: [],
  esAdministrador: true,
  segundoFactor: 'totp',
};
const ROLES = [
  { id: ID_ROL_ADMIN, nombre: 'Administrador de la empresa', reservado: true },
  { id: ID_ROL, nombre: 'Compras', reservado: false },
];
const PERSONAS = [
  {
    usuarioId: ID_PERSONA,
    nombre: 'Luis Pérez',
    activa: true,
    desde: '2026-01-05',
    roles: [{ rolId: ID_ROL, rol: 'Compras', desde: '2026-01-05', hasta: null }],
  },
];

function montar(rutas: Record<string, unknown>, esAdministrador = true) {
  const entorno = crearEntorno({
    'GET /yo': { ...YO, esAdministrador },
    'GET /roles': ROLES,
    'GET /personas': PERSONAS,
    ...rutas,
  });
  render(
    <entorno.Envoltorio>
      <Pantalla />
    </entorno.Envoltorio>,
  );
  return entorno;
}

describe('pantalla Personas', () => {
  it('un usuario que no es administrador no ve botones de escritura', async () => {
    montar({}, false);
    expect(await screen.findByText('Luis Pérez')).toBeTruthy();
    expect(
      screen.getByText(/La invitación de personas nuevas la hace el administrador/),
    ).toBeTruthy();
    // El botón «Ayuda» es de lectura; lo que no debe aparecer son los botones de escritura.
    expect(screen.queryAllByRole('button').filter((b) => b.textContent !== 'Ayuda')).toHaveLength(
      0,
    );
    expect(screen.queryByLabelText('Nuevo rol')).toBeNull();
    expect(screen.queryByText('Desactivar membresía')).toBeNull();
  });

  it('el administrador asigna y retira roles, cambia la membresía y crea un rol', async () => {
    const envios: SolicitudVista[] = [];
    const registrar =
      (cuerpo: unknown, estado = 200) =>
      (s: SolicitudVista) => {
        envios.push(s);
        return cuerpo === null
          ? new Response(null, { status: estado })
          : respuestaJson(cuerpo, estado);
      };
    montar({
      [`POST /personas/${ID_PERSONA}/roles`]: registrar(
        { rolId: ID_ROL_ADMIN, rol: 'x', desde: '2026-12-01', hasta: null },
        201,
      ),
      [`DELETE /personas/${ID_PERSONA}/roles/${ID_ROL}`]: registrar(null, 204),
      [`PATCH /personas/${ID_PERSONA}`]: registrar({ ...PERSONAS[0], activa: false }),
      'POST /roles': registrar({ id: 'n', nombre: 'Tesorería', reservado: false }, 201),
    });
    await screen.findByText('Luis Pérez');
    await userEvent.selectOptions(screen.getByLabelText('Rol por asignar'), ID_ROL_ADMIN);
    await userEvent.click(screen.getByRole('button', { name: 'Asignar' }));
    await waitFor(() => {
      expect(
        envios.some(
          (e) => e.metodo === 'POST' && e.ruta.endsWith('/roles') && e.ruta.includes('personas'),
        ),
      ).toBe(true);
    });
    await userEvent.click(screen.getByLabelText('Retirar el rol Compras a Luis Pérez'));
    await userEvent.click(screen.getByRole('button', { name: 'Desactivar membresía' }));
    await userEvent.type(screen.getByLabelText('Nuevo rol'), 'Tesorería');
    await userEvent.click(screen.getByRole('button', { name: 'Crear rol' }));
    await waitFor(() => {
      expect(envios).toHaveLength(4);
    });
    expect(envios[0]?.cuerpo).toEqual({ rolId: ID_ROL_ADMIN });
    expect(envios[1]?.metodo).toBe('DELETE');
    expect(envios[2]?.cuerpo).toEqual({ activa: false });
    expect(envios[3]?.cuerpo).toEqual({ nombre: 'Tesorería' });
  });

  it('en la fila propia no ofrece controles y explica quién los cambia', async () => {
    montar({
      'GET /personas': [
        ...PERSONAS,
        {
          usuarioId: YO.usuarioId,
          nombre: 'Ana Rojas',
          activa: true,
          desde: '2026-01-05',
          roles: [{ rolId: ID_ROL_ADMIN, rol: 'Administrador', desde: '2026-01-05', hasta: null }],
        },
      ],
    });
    const propia = within((await screen.findByText('Ana Rojas')).closest('tr') as HTMLElement);
    expect(
      await propia.findByText('Sus propios roles y su membresía los cambia otro administrador.'),
    ).toBeTruthy();
    expect(propia.queryByLabelText('Rol por asignar')).toBeNull();
    expect(propia.queryByRole('button')).toBeNull();
    const ajena = within(screen.getByText('Luis Pérez').closest('tr') as HTMLElement);
    expect(ajena.getByLabelText('Rol por asignar')).toBeTruthy();
    expect(ajena.getByLabelText('Retirar el rol Compras a Luis Pérez')).toBeTruthy();
    expect(ajena.getByRole('button', { name: 'Desactivar membresía' })).toBeTruthy();
  });

  it('muestra el error de la API, con el enlace a Cuenta si falta el segundo factor', async () => {
    montar({
      [`PATCH /personas/${ID_PERSONA}`]: () =>
        respuestaProblema(403, {
          title: 'Prohibido',
          detail: 'Se requiere verificación en dos pasos',
        }),
    });
    await screen.findByText('Luis Pérez');
    await userEvent.click(screen.getByRole('button', { name: 'Desactivar membresía' }));
    expect((await screen.findByRole('link', { name: 'Ir a Cuenta' })).getAttribute('href')).toBe(
      '#/cuenta',
    );
  });
});
