// @vitest-environment jsdom
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { respuestaJson } from '../../test/utiles';
import { dibujar } from '../ejecucion/utiles-prueba';
import Cuenta from './index';

const { toCanvas } = vi.hoisted(() => ({ toCanvas: vi.fn(() => Promise.resolve()) }));
vi.mock('qrcode', () => ({ default: { toCanvas } }));

afterEach(cleanup);

const yo = (segundoFactor: string | null) =>
  respuestaJson({
    usuarioId: '66666666-6666-4666-8666-666666666666',
    nombre: 'Ana',
    roles: [],
    esAdministrador: false,
    segundoFactor,
  });

describe('cuenta', () => {
  it('indica si el token actual trae el segundo factor', async () => {
    dibujar(<Cuenta />, () => yo('totp'));
    expect(await screen.findByText(/trae verificación en dos pasos\./)).toBeTruthy();
    cleanup();
    dibujar(<Cuenta />, () => yo(null));
    expect(await screen.findByText(/no trae verificación en dos pasos/)).toBeTruthy();
  });

  it('enrola el TOTP: QR en el canvas, clave en texto y confirmación', async () => {
    const { proveedor } = dibujar(<Cuenta />, () => yo(null));
    proveedor.enrolarTotp.mockResolvedValue({ secreto: 'ABCD EFGH', urlQr: 'otpauth://totp/x' });
    await userEvent.type(screen.getByLabelText(/Contraseña/), 'secreta');
    await userEvent.click(
      screen.getByRole('button', { name: 'Activar verificación en dos pasos' }),
    );
    expect(await screen.findByText('ABCD EFGH')).toBeTruthy();
    expect(proveedor.enrolarTotp).toHaveBeenCalledWith('secreta');
    await waitFor(() => {
      expect(toCanvas).toHaveBeenCalledWith(expect.anything(), 'otpauth://totp/x', { width: 200 });
    });
    await userEvent.type(screen.getByLabelText('Código de 6 dígitos'), '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    expect(proveedor.confirmarEnrolamiento).toHaveBeenCalledWith('123456');
  });

  it('muestra el error del enrolamiento', async () => {
    const { proveedor } = dibujar(<Cuenta />, () => yo(null));
    proveedor.enrolarTotp.mockRejectedValue(new Error('Contraseña incorrecta.'));
    await userEvent.click(
      screen.getByRole('button', { name: 'Activar verificación en dos pasos' }),
    );
    expect(await screen.findByText('Contraseña incorrecta.')).toBeTruthy();
  });
});
