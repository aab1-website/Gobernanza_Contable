// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { crearEntorno, type SolicitudVista } from '../../test/entorno';
import { respuestaJson, respuestaProblema } from '../../test/utiles';
import Pantalla from './index';

const FLUJO = 'f0000000-0000-4000-8000-000000000001';

beforeAll(() => {
  // React Flow mide el lienzo con estas API, que jsdom no trae.
  class ObservadorFalso {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', ObservadorFalso);
  vi.stubGlobal(
    'DOMMatrixReadOnly',
    class {
      m22 = 1;
    },
  );
});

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

const CONTROLES = [
  { codigo: 'registro_final', descripcion: 'd', norma: 'n', severidad: 'error' },
  { codigo: 'decision_previa_registro', descripcion: 'd', norma: 'n', severidad: 'aviso' },
];
const ROLES = [
  { id: 'r1', nombre: 'Compras', reservado: false },
  { id: 'r2', nombre: 'Finanzas', reservado: false },
];
const PASOS = [
  {
    nombre: 'Solicitar compra',
    tipo: 'manual',
    rol: 'Compras',
    norma: 'ISO 37001:2025, 8.2',
    evidenciaExigida: 'Orden de compra',
  },
  { nombre: 'Registrar', tipo: 'registro', norma: 'NIC 1:2023, 15' },
];

function flujo(versionVigente: number | null) {
  return {
    id: FLUJO,
    nombre: 'Compra de bienes',
    familia: 'costo',
    tratamientoFiscal: 'iva',
    versionVigente,
  };
}

function rutasBase(versionVigente: number | null, extra: Record<string, unknown> = {}) {
  return {
    'GET /yo': YO,
    'GET /flujos': [flujo(versionVigente)],
    'GET /roles': ROLES,
    'GET /controles': CONTROLES,
    [`GET /flujos/${FLUJO}/versiones/1`]: {
      version: 1,
      publicadaEn: '2026-12-01T00:00:00Z',
      pasos: PASOS,
    },
    ...extra,
  };
}

function montar(rutas: Record<string, unknown>) {
  window.location.hash = `#/disenador?flujo=${FLUJO}`;
  const entorno = crearEntorno(rutas);
  render(
    <entorno.Envoltorio>
      <Pantalla />
    </entorno.Envoltorio>,
  );
  return entorno;
}

describe('pantalla Diseñador', () => {
  it('un flujo sin versión empieza vacío y muestra el error de validarFlujo (sin registro)', async () => {
    montar(rutasBase(null));
    expect(await screen.findByText(/El flujo no termina en un paso de Registro/)).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Publicar versión 1' })).toHaveProperty(
      'disabled',
      true,
    );
  });

  it('reordenar con ↓ cambia el orden y publicar envía los pasos en orden y con el formato del contrato', async () => {
    const publicaciones: SolicitudVista[] = [];
    montar(
      rutasBase(1, {
        [`POST /flujos/${FLUJO}/versiones`]: (s: SolicitudVista) => {
          publicaciones.push(s);
          return respuestaJson({ version: 2, avisos: ['Aviso de prueba'] }, 201);
        },
      }),
    );
    await screen.findByText('1. Solicitar compra');
    fireEvent.click(screen.getByLabelText('Bajar el paso 1'));
    await waitFor(() => {
      expect(screen.getByText('1. Registrar')).toBeTruthy();
    });
    expect(screen.getByText('2. Solicitar compra')).toBeTruthy();
    expect(screen.getByText('Cambios sin publicar')).toBeTruthy();

    await userEvent.click(await screen.findByRole('button', { name: 'Publicar versión 2' }));
    expect(await screen.findByText('Versión 2 publicada.')).toBeTruthy();
    expect(screen.getByText('Aviso de prueba')).toBeTruthy();
    expect(publicaciones).toHaveLength(1);
    const envio = publicaciones[0];
    expect(envio?.cuerpo).toEqual({
      pasos: [
        { nombre: 'Registrar', tipo: 'registro', norma: 'NIC 1:2023, 15' },
        {
          nombre: 'Solicitar compra',
          tipo: 'manual',
          rol: 'Compras',
          norma: 'ISO 37001:2025, 8.2',
          evidenciaExigida: 'Orden de compra',
        },
      ],
    });
    expect(envio?.cabeceras.get('Idempotency-Key')).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
    expect(envio?.cabeceras.get('X-Empresa-Id')).toBe('e0000000-0000-4000-8000-000000000001');
    // Tras publicar ya no quedan cambios pendientes y el botón ofrece la versión siguiente.
    expect(screen.queryByText('Cambios sin publicar')).toBeNull();
    expect(await screen.findByRole('button', { name: 'Publicar versión 3' })).toBeTruthy();
  });

  it('un 422 muestra la lista de errores de la API', async () => {
    montar(
      rutasBase(1, {
        [`POST /flujos/${FLUJO}/versiones`]: () =>
          respuestaProblema(422, {
            title: 'Diseño no válido',
            detail: 'El diseño incumple controles.',
            errores: ['Falta la decisión previa', 'El rol «X» no existe'],
          }),
      }),
    );
    await screen.findByText('1. Solicitar compra');
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar versión 2' }));
    const alerta = await screen.findByRole('alert');
    expect(within(alerta).getByText('Falta la decisión previa')).toBeTruthy();
    expect(within(alerta).getByText('El rol «X» no existe')).toBeTruthy();
  });

  it('los avisos del 201 y el éxito siguen visibles cuando /flujos devuelve la versión nueva', async () => {
    let vigente = 1;
    const pasosV2 = { version: 2, publicadaEn: '2026-12-02T00:00:00Z', pasos: PASOS };
    montar(
      rutasBase(1, {
        'GET /flujos': () => respuestaJson([flujo(vigente)]),
        [`GET /flujos/${FLUJO}/versiones/2`]: pasosV2,
        [`POST /flujos/${FLUJO}/versiones`]: () => {
          vigente = 2;
          return respuestaJson({ version: 2, avisos: ['Aviso de prueba'] }, 201);
        },
      }),
    );
    await screen.findByText('1. Solicitar compra');
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar versión 2' }));
    await screen.findByRole('button', { name: 'Publicar versión 3' });
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.getByText('Aviso de prueba')).toBeTruthy();
    expect(screen.getByText('Versión 2 publicada.')).toBeTruthy();
  });

  it('quien no es administrador no ve «Publicar»', async () => {
    montar(rutasBase(1, { 'GET /yo': { ...YO, esAdministrador: false } }));
    await screen.findByText('1. Solicitar compra');
    expect(screen.queryByRole('button', { name: /Publicar versión/ })).toBeNull();
  });

  it('con un borrador sin publicar, «Ir a Cuenta» pide confirmación antes de salir', async () => {
    montar(
      rutasBase(1, {
        [`POST /flujos/${FLUJO}/versiones`]: () =>
          respuestaProblema(403, {
            title: 'Prohibido',
            detail: 'Se requiere verificación en dos pasos',
          }),
      }),
    );
    await screen.findByText('1. Solicitar compra');
    await userEvent.click(screen.getByRole('button', { name: 'Automático' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar versión 2' }));
    const enlace = await screen.findByRole('link', { name: 'Ir a Cuenta' });
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const cancelado = fireEvent.click(enlace);
    expect(confirmar).toHaveBeenCalledTimes(1);
    expect(cancelado).toBe(false);
    confirmar.mockRestore();
  });

  it('con un borrador, elegir otro flujo sin confirmar no cambia de pantalla', async () => {
    const otro = { ...flujo(null), id: 'f0000000-0000-4000-8000-000000000002', nombre: 'Venta' };
    montar(rutasBase(1, { 'GET /flujos': [flujo(1), otro] }));
    await screen.findByText('1. Solicitar compra');
    await userEvent.click(screen.getByRole('button', { name: 'Automático' }));
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await userEvent.selectOptions(screen.getByLabelText('Flujo'), otro.id);
    expect(confirmar).toHaveBeenCalledTimes(1);
    expect(window.location.hash).toBe(`#/disenador?flujo=${FLUJO}`);
    confirmar.mockRestore();
  });

  it('tras publicar, salir no pide confirmación', async () => {
    montar(
      rutasBase(1, {
        [`POST /flujos/${FLUJO}/versiones`]: () => respuestaJson({ version: 2, avisos: [] }, 201),
      }),
    );
    await screen.findByText('1. Solicitar compra');
    await userEvent.click(screen.getByRole('button', { name: 'Automático' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar versión 2' }));
    await screen.findByText('Versión 2 publicada.');
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const enlace = document.body.appendChild(document.createElement('a'));
    enlace.setAttribute('href', '#/panel');
    expect(fireEvent.click(enlace)).toBe(true);
    expect(confirmar).not.toHaveBeenCalled();
    // jsdom navega de forma asíncrona: se espera para no alterar la prueba siguiente.
    await waitFor(() => {
      expect(window.location.hash).toBe('#/panel');
    });
    enlace.remove();
    confirmar.mockRestore();
  });

  it('un 403 de segundo factor lleva a la pantalla Cuenta', async () => {
    montar(
      rutasBase(1, {
        [`POST /flujos/${FLUJO}/versiones`]: () =>
          respuestaProblema(403, {
            title: 'Prohibido',
            detail: 'Se requiere verificación en dos pasos',
          }),
      }),
    );
    await screen.findByText('1. Solicitar compra');
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar versión 2' }));
    const enlace = await screen.findByRole('link', { name: 'Ir a Cuenta' });
    expect(enlace.getAttribute('href')).toBe('#/cuenta');
  });

  it('agrega pasos de los 4 tipos y edita las propiedades (norma, pago, decisión con agente)', async () => {
    montar(rutasBase(null));
    await screen.findByText(/El flujo no termina/);
    for (const tipo of ['Manual', 'Automático', 'Decisión', 'Registro']) {
      await userEvent.click(screen.getByRole('button', { name: tipo }));
    }
    expect(screen.getByText('4. Paso registro')).toBeTruthy();
    // El último paso agregado (registro) queda seleccionado: se muestran sus campos.
    expect(screen.getByLabelText('Concepto')).toBeTruthy();

    fireEvent.click(screen.getByText('3. Paso decisión'));
    await userEvent.selectOptions(screen.getByLabelText('Quién decide'), 'agente');
    await userEvent.selectOptions(screen.getByLabelText('Autonomía del agente'), 'decide');
    const limite = screen.getByLabelText('Límite de autonomía (Bs)');
    await userEvent.clear(limite);
    await userEvent.type(limite, '1,5');
    expect(
      screen.getAllByText(/el límite de autonomía debe ser un importe/).length,
    ).toBeGreaterThan(0);
    expect(await screen.findByRole('button', { name: 'Publicar versión 1' })).toHaveProperty(
      'disabled',
      true,
    );
    await userEvent.clear(limite);
    await userEvent.type(limite, '2000');
    await userEvent.type(screen.getByLabelText('Criterios de decisión'), 'Monto y contraparte');
    await userEvent.selectOptions(screen.getByLabelText('Rol que confirma'), 'Finanzas');

    fireEvent.click(screen.getByText('1. Paso manual'));
    await userEvent.click(screen.getByLabelText('Paso de pago'));
    const norma = screen.getByLabelText('Norma de respaldo');
    await userEvent.type(norma, 'sin formato');
    expect(screen.getByText('Use el formato «Norma:edición, cláusula».')).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText('Rol responsable'), 'Compras');
    // Quitar el paso automático.
    fireEvent.click(screen.getByLabelText('Quitar el paso 2'));
    expect(screen.queryByText(/Paso automático/)).toBeNull();
  });

  it('avisa que un rol no existe y registra el aviso beforeunload con cambios', async () => {
    const roles = [{ id: 'r9', nombre: 'Otro', reservado: false }];
    montar(rutasBase(1, { 'GET /roles': roles }));
    expect(await screen.findAllByText(/el rol «Compras» no existe en la empresa/)).toBeTruthy();
    const evento = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(evento);
    expect(evento.defaultPrevented).toBe(false);
    fireEvent.click(screen.getByLabelText('Quitar el paso 2'));
    const evento2 = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(evento2);
    expect(evento2.defaultPrevented).toBe(true);
  });

  it('sin flujo en el hash ofrece elegir uno', async () => {
    window.location.hash = '#/disenador';
    const entorno = crearEntorno(rutasBase(1));
    render(
      <entorno.Envoltorio>
        <Pantalla />
      </entorno.Envoltorio>,
    );
    const selector = await screen.findByLabelText('Flujo');
    await userEvent.selectOptions(selector, FLUJO);
    expect(window.location.hash).toBe(`#/disenador?flujo=${FLUJO}`);
  });
});
