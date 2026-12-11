// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { respuestaJson } from '../../test/utiles';
import { TOTALES, dibujar, resumenDe } from '../ejecucion/utiles-prueba';
import Panel, { mensajeIntegridad } from './index';

afterEach(cleanup);

function manejador(integridad: unknown) {
  return (s: Request) => {
    const url = new URL(s.url);
    if (url.pathname.endsWith('/integridad/verificaciones')) return respuestaJson(integridad);
    if (url.pathname.endsWith('/cambios')) {
      return respuestaJson({
        elementos: [
          {
            secuencia: 7,
            objeto: 'flujo',
            resultado: 'Publicado',
            actor: 'Sistema',
            creadoEn: '2026-12-01T12:00:00Z',
            datos: { objeto: 'flujo', id: 'x' },
          },
        ],
        siguienteCursor: null,
      });
    }
    if (url.pathname.endsWith('/flujos')) return respuestaJson([{ id: 'f' }, { id: 'g' }]);
    return respuestaJson({
      elementos: [
        resumenDe({ codigo: 'CP-0001' }),
        resumenDe({ id: 'z', codigo: 'CP-0009', meCorresponde: false }),
      ],
      siguienteCursor: null,
      totales: TOTALES,
    });
  };
}

describe('panel', () => {
  it('muestra totales, flujos, mis instancias y los últimos cambios', async () => {
    const { solicitudes } = dibujar(<Panel />, manejador({ integra: true, acciones: 12 }));
    expect(await screen.findByText('CP-0001 · Compra de bienes')).toBeTruthy();
    expect(screen.queryByText(/CP-0009/)).toBeNull();
    expect(screen.getByText('3')).toBeTruthy();
    expect(screen.getByText('Flujos').previousSibling?.textContent).toBe('2');
    expect(await screen.findByText('Publicado')).toBeTruthy();
    const cambios = solicitudes.find((s) => s.url.includes('/cambios'));
    expect(new URL(cambios?.url ?? '').searchParams.get('limite')).toBe('20');
  });

  it('verifica la integridad y muestra el mensaje del prototipo', async () => {
    dibujar(<Panel />, manejador({ integra: true, acciones: 12 }));
    await userEvent.click(await screen.findByRole('button', { name: 'Verificar integridad' }));
    expect(await screen.findByText('Cadena íntegra: 12 acciones verificadas')).toBeTruthy();
  });

  it('avisa de una cadena alterada', () => {
    expect(mensajeIntegridad({ integra: false, acciones: 5, primeraAlterada: 3 })).toBe(
      'Cadena alterada desde la acción 3',
    );
  });
});
