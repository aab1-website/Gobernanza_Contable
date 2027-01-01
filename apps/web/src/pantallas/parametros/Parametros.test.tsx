// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { crearEntorno, type SolicitudVista } from '../../test/entorno';
import { respuestaJson, respuestaProblema } from '../../test/utiles';
import Pantalla, { hoyEnLaPaz } from './index';

afterEach(cleanup);

const PARAMETROS = [
  {
    clave: 'iva_alicuota',
    descripcion: 'Alícuota del IVA',
    personalizable: false,
    valorGlobal: 0.13,
    valorVigente: 0.13,
    baseNormativa: 'Ley 843, art. 15',
  },
  {
    clave: 'tope_efectivo',
    descripcion: 'Tope de pago en efectivo',
    personalizable: true,
    sentido: 'menor_o_igual',
    valorGlobal: 50000,
    valorEmpresa: 30000,
    valorVigente: 30000,
    baseNormativa: 'Ley 1670',
  },
];

function montar(rutas: Record<string, unknown>, esAdministrador = true) {
  const entorno = crearEntorno({
    'GET /yo': {
      usuarioId: 'u',
      nombre: 'Ana',
      roles: [],
      esAdministrador,
      segundoFactor: null,
    },
    'GET /parametros': PARAMETROS,
    ...rutas,
  });
  render(
    <entorno.Envoltorio>
      <Pantalla />
    </entorno.Envoltorio>,
  );
}

describe('pantalla Parámetros', () => {
  it('hoyEnLaPaz usa la fecha de La Paz (UTC-4)', () => {
    expect(hoyEnLaPaz(new Date('2026-12-05T02:00:00Z'))).toBe('2026-12-04');
    expect(hoyEnLaPaz(new Date('2026-12-05T05:00:00Z'))).toBe('2026-12-05');
  });

  it('muestra global, propio, vigente y base normativa, y sin ser administrador no ofrece escribir', async () => {
    montar({}, false);
    expect(await screen.findByText('Alícuota del IVA')).toBeTruthy();
    expect(screen.getByText('Ley 843, art. 15')).toBeTruthy();
    expect(screen.getByText('Solo global')).toBeTruthy();
    // El botón «Ayuda» es de lectura; lo que no debe aparecer son los botones de escritura.
    expect(screen.queryAllByRole('button').filter((b) => b.textContent !== 'Ayuda')).toHaveLength(
      0,
    );
  });

  it('fija un valor con vigencia desde hoy o posterior y lo retira', async () => {
    const envios: SolicitudVista[] = [];
    const registrar = (estado: number, cuerpo?: unknown) => (s: SolicitudVista) => {
      envios.push(s);
      return cuerpo === undefined ? new Response(null, { status: estado }) : respuestaJson(cuerpo);
    };
    montar({
      'PUT /parametros/tope_efectivo': registrar(200, PARAMETROS[1]),
      'DELETE /parametros/tope_efectivo': registrar(204),
    });
    const valor = await screen.findByLabelText('Valor propio de tope_efectivo');
    const fijar = screen.getByRole('button', { name: 'Fijar' });
    expect(fijar).toHaveProperty('disabled', true);
    await userEvent.type(valor, '20000');
    const hoy = hoyEnLaPaz();
    await userEvent.click(fijar);
    await waitFor(() => {
      expect(envios).toHaveLength(1);
    });
    expect(envios[0]?.cuerpo).toEqual({ valor: 20000, vigenteDesde: hoy });
    await userEvent.click(screen.getByRole('button', { name: 'Retirar' }));
    await waitFor(() => {
      expect(envios).toHaveLength(2);
    });
    expect(envios[1]?.metodo).toBe('DELETE');
  });

  it('rechaza la notación exponencial en el valor', async () => {
    montar({});
    const valor = await screen.findByLabelText('Valor propio de tope_efectivo');
    await userEvent.type(valor, '1e3');
    expect(screen.getByRole('button', { name: 'Fijar' })).toHaveProperty('disabled', true);
    await userEvent.clear(valor);
    await userEvent.type(valor, '1000.5');
    expect(screen.getByRole('button', { name: 'Fijar' })).toHaveProperty('disabled', false);
  });

  it('acepta hasta 2 decimales y explica el formato si hay más', async () => {
    montar({});
    const mensaje = 'Escriba un número no negativo con hasta 2 decimales, con punto decimal.';
    const valor = await screen.findByLabelText('Valor propio de tope_efectivo');
    await userEvent.type(valor, '50000.123');
    expect(screen.getByRole('button', { name: 'Fijar' })).toHaveProperty('disabled', true);
    expect(screen.getByText(mensaje)).toBeTruthy();
    await userEvent.clear(valor);
    expect(screen.queryByText(mensaje)).toBeNull();
    await userEvent.type(valor, '50000.12');
    expect(screen.getByRole('button', { name: 'Fijar' })).toHaveProperty('disabled', false);
    expect(screen.queryByText(mensaje)).toBeNull();
  });

  it('no deja fijar una vigencia pasada y muestra el mensaje de la base ante un 422', async () => {
    montar({
      'PUT /parametros/tope_efectivo': () =>
        respuestaProblema(422, {
          title: 'Valor no válido',
          detail: 'El valor es menos estricto que el global',
        }),
    });
    const valor = await screen.findByLabelText('Valor propio de tope_efectivo');
    await userEvent.type(valor, '90000');
    await userEvent.click(screen.getByRole('button', { name: 'Fijar' }));
    expect(await screen.findByText('El valor es menos estricto que el global')).toBeTruthy();

    const fecha = screen.getByLabelText('Vigente desde, tope_efectivo');
    await userEvent.clear(fecha);
    await userEvent.type(fecha, '2020-01-01');
    expect(screen.getByText('La vigencia debe ser hoy o posterior.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fijar' })).toHaveProperty('disabled', true);
  });
});
