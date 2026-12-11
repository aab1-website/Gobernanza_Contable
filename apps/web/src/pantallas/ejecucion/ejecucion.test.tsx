// @vitest-environment jsdom
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { respuestaJson, respuestaProblema } from '../../test/utiles';
import { claveCorregible } from './Acciones';
import { Bandeja } from './Bandeja';
import { Detalle } from './Detalle';
import { NuevaInstancia, leerImporte } from './NuevaInstancia';
import { evidenciaDeArchivo, sha256DeArchivo } from './evidencia';
import { EMPRESA, TOTALES, accionDe, dibujar, instanciaDe, resumenDe } from './utiles-prueba';

afterEach(cleanup);

const FLUJO_ID = '33333333-3333-4333-8333-333333333333';

function version(pasos: Record<string, unknown>[]) {
  return { version: 1, publicadaEn: '2026-11-01T00:00:00Z', pasos };
}

describe('evidencia', () => {
  it('calcula el SHA-256 de un archivo conocido y arma los metadatos', async () => {
    const archivo = new File(['abc'], 'factura.pdf', { type: 'application/pdf' });
    expect(await sha256DeArchivo(archivo)).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(await evidenciaDeArchivo(archivo, 'Factura')).toEqual({
      tipo: 'Factura',
      nombre: 'factura.pdf',
      sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    });
  });
});

describe('corrección según la regla', () => {
  it('cada regla corrige solo su dato', () => {
    expect(claveCorregible({ nombre: 'x', tipo: 'automatico', regla: 'documento' })).toBe(
      'documentoNumero',
    );
    expect(claveCorregible({ nombre: 'x', tipo: 'automatico', regla: 'bancarizacion' })).toBe(
      'medioPago',
    );
    expect(claveCorregible({ nombre: 'x', tipo: 'automatico', regla: 'contraparte' })).toBe(
      'contraparteVerificada',
    );
    expect(claveCorregible({ nombre: 'x', tipo: 'automatico', regla: 'presupuesto' })).toBe(
      'dentroPresupuesto',
    );
    expect(
      claveCorregible({ nombre: 'x', tipo: 'automatico', regla: 'impuestos' }),
    ).toBeUndefined();
    expect(claveCorregible({ nombre: 'x', tipo: 'automatico' })).toBeUndefined();
  });

  it('el detalle bloqueado muestra el campo de la regla y envía la corrección', async () => {
    const bloqueada = instanciaDe({
      estado: 'bloqueada',
      pasoActual: 1,
      pendiente: null,
    });
    const { solicitudes } = dibujar(
      <Detalle id={bloqueada.id} esSolicitante onVolver={() => undefined} />,
      (s) => {
        const url = new URL(s.url);
        if (s.method === 'POST' && url.pathname.endsWith('/correcciones')) {
          return respuestaJson(accionDe(), 201);
        }
        if (url.pathname.endsWith('/acciones')) return respuestaJson([accionDe()]);
        if (url.pathname.includes('/versiones/')) {
          return respuestaJson(
            version([{ nombre: 'Validar documento', tipo: 'automatico', regla: 'documento' }]),
          );
        }
        return respuestaJson(bloqueada);
      },
    );
    await userEvent.type(await screen.findByLabelText('Número de documento'), 'F-100');
    await userEvent.type(screen.getByLabelText(/Fundamento/), 'Se obtuvo la factura');
    await userEvent.click(screen.getByRole('button', { name: 'Corregir y reintentar' }));
    await waitFor(() => {
      expect(solicitudes.some((s) => s.method === 'POST')).toBe(true);
    });
    const envio = solicitudes.find((s) => s.method === 'POST');
    expect(await envio?.json()).toEqual({
      cambios: { documentoNumero: 'F-100' },
      fundamento: 'Se obtuvo la factura',
    });
    expect(envio?.headers.get('X-Empresa-Id')).toBe(EMPRESA);
    expect(envio?.headers.get('Idempotency-Key')).toBeTruthy();
  });

  it('el estado de un paso no pasa al siguiente', async () => {
    let paso = 2;
    const nueva = () =>
      instanciaDe({
        pasoActual: paso,
        pendiente: { ...instanciaDe().pendiente, pasoOrden: paso },
      });
    dibujar(
      <Detalle
        id="22222222-2222-4222-8222-222222222222"
        esSolicitante={false}
        onVolver={() => undefined}
      />,
      (s) => {
        const url = new URL(s.url);
        if (s.method === 'POST') {
          paso = 3;
          return respuestaJson(accionDe(), 201);
        }
        if (url.pathname.endsWith('/acciones')) return respuestaJson([]);
        if (url.pathname.includes('/versiones/')) {
          return respuestaJson(
            version([
              { nombre: 'A', tipo: 'manual' },
              { nombre: 'B', tipo: 'decision' },
              { nombre: 'C', tipo: 'decision' },
            ]),
          );
        }
        return respuestaJson(nueva());
      },
    );
    const campo = await screen.findByLabelText(/Fundamento/);
    await userEvent.type(campo, 'Cumple los criterios');
    await userEvent.click(screen.getByRole('button', { name: 'Aprobar' }));
    await waitFor(() => {
      expect((screen.getByLabelText(/Fundamento/) as HTMLTextAreaElement).value).toBe('');
    });
  });

  it('quien no es el solicitante no ve el formulario de corrección', async () => {
    const bloqueada = instanciaDe({
      estado: 'bloqueada',
      pendiente: null,
    });
    dibujar(<Detalle id={bloqueada.id} esSolicitante={false} onVolver={() => undefined} />, (s) => {
      const url = new URL(s.url);
      if (url.pathname.endsWith('/acciones')) return respuestaJson([]);
      if (url.pathname.includes('/versiones/')) return respuestaJson(version([]));
      return respuestaJson(bloqueada);
    });
    expect(await screen.findByText(/Solo el solicitante puede corregirla/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Corregir y reintentar' })).toBeNull();
  });
});

describe('decisión', () => {
  const pasos = [
    { nombre: 'Solicitud', tipo: 'manual' },
    { nombre: 'Aprobar compra', tipo: 'decision', criterios: 'Monto y proveedor' },
  ];
  function manejador(respuestaDecision: () => Response) {
    return (s: Request) => {
      const url = new URL(s.url);
      if (s.method === 'POST') return respuestaDecision();
      if (url.pathname.endsWith('/acciones')) {
        return respuestaJson([accionDe({ huella: 'b'.repeat(64) })]);
      }
      if (url.pathname.includes('/versiones/')) return respuestaJson(version(pasos));
      return respuestaJson(instanciaDe());
    };
  }

  it('un 403 por falta de TOTP lleva a «Cuenta»', async () => {
    dibujar(
      <Detalle
        id="22222222-2222-4222-8222-222222222222"
        esSolicitante={false}
        onVolver={() => undefined}
      />,
      manejador(() =>
        respuestaProblema(403, {
          title: 'Prohibido',
          detail: 'Se requiere verificación en dos pasos',
        }),
      ),
    );
    expect(await screen.findByText(/Monto y proveedor/)).toBeTruthy();
    expect(screen.getByText('bbbbbbbbbbbb…', { exact: false })).toBeTruthy();
    await userEvent.type(screen.getByLabelText(/Fundamento/), 'Cumple los criterios');
    await userEvent.click(screen.getByRole('button', { name: 'Aprobar' }));
    const enlace = await screen.findByRole('link', { name: /Cuenta/ });
    expect(enlace.getAttribute('href')).toBe('#/cuenta');
  });

  it('un TOTP vencido pide ingresar de nuevo', async () => {
    const { proveedor } = dibujar(
      <Detalle
        id="22222222-2222-4222-8222-222222222222"
        esSolicitante={false}
        onVolver={() => undefined}
      />,
      manejador(() =>
        respuestaProblema(403, { title: 'Prohibido', detail: 'Vuelva a verificar en dos pasos' }),
      ),
    );
    await userEvent.type(await screen.findByLabelText(/Fundamento/), 'Cumple los criterios');
    await userEvent.click(screen.getByRole('button', { name: 'Rechazar' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Ingresar de nuevo' }));
    expect(proveedor.salir).toHaveBeenCalled();
  });

  it('exige un fundamento de 10 caracteres o más', async () => {
    dibujar(
      <Detalle
        id="22222222-2222-4222-8222-222222222222"
        esSolicitante={false}
        onVolver={() => undefined}
      />,
      manejador(() => respuestaJson(accionDe(), 201)),
    );
    const aprobar = await screen.findByRole('button', { name: 'Aprobar' });
    await userEvent.type(screen.getByLabelText(/Fundamento/), 'corto');
    expect((aprobar as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('paso manual', () => {
  it('envía la huella de la evidencia con el tipo del paso y el nombre del archivo', async () => {
    const manual = instanciaDe({
      pasoActual: 1,
      pendiente: {
        tipo: 'manual',
        pasoOrden: 1,
        rolExigido: 'Compras',
        origen: 'rol',
        recomendacionAgente: null,
        bloqueo: null,
      },
    });
    const { solicitudes, container } = dibujar(
      <Detalle id={manual.id} esSolicitante onVolver={() => undefined} />,
      (s) => {
        const url = new URL(s.url);
        if (s.method === 'POST') return respuestaJson(accionDe(), 201);
        if (url.pathname.endsWith('/acciones')) return respuestaJson([]);
        if (url.pathname.includes('/versiones/')) {
          return respuestaJson(
            version([{ nombre: 'Solicitud', tipo: 'manual', evidenciaExigida: 'Cotización' }]),
          );
        }
        return respuestaJson(manual);
      },
    );
    expect(await screen.findByText(/El archivo no se sube; se registra su huella/)).toBeTruthy();
    const entrada = container.querySelector('input[type="file"]');
    if (entrada === null) throw new Error('falta el campo de archivos');
    await userEvent.upload(entrada as HTMLInputElement, new File(['abc'], 'cot.pdf'));
    await userEvent.click(screen.getByRole('button', { name: 'Registrar paso' }));
    await waitFor(() => {
      expect(solicitudes.some((s) => s.method === 'POST')).toBe(true);
    });
    const envio = solicitudes.find((s) => s.method === 'POST');
    expect(await envio?.json()).toEqual({
      evidencias: [
        {
          tipo: 'Cotización',
          nombre: 'cot.pdf',
          sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
        },
      ],
    });
  });
});

describe('bandeja', () => {
  it('pagina con el cursor del servidor', async () => {
    const { solicitudes } = dibujar(
      <Bandeja onAbrir={() => undefined} onNueva={() => undefined} />,
      (s) => {
        const cursor = new URL(s.url).searchParams.get('cursor');
        return respuestaJson(
          cursor === null
            ? {
                elementos: [resumenDe({ id: 'a1', codigo: 'CP-0001' })],
                siguienteCursor: 'cursor_2',
                totales: TOTALES,
              }
            : {
                elementos: [resumenDe({ id: 'a2', codigo: 'CP-0002' })],
                siguienteCursor: null,
                totales: TOTALES,
              },
        );
      },
    );
    expect(await screen.findByText(/CP-0001/)).toBeTruthy();
    expect(new URL(solicitudes[0]?.url ?? '').searchParams.get('vista')).toBe('pendientes');
    await userEvent.click(screen.getByRole('button', { name: 'Cargar más' }));
    expect(await screen.findByText(/CP-0002/)).toBeTruthy();
    expect(screen.getByText(/CP-0001/)).toBeTruthy();
    expect(new URL(solicitudes[1]?.url ?? '').searchParams.get('cursor')).toBe('cursor_2');
    expect(screen.queryByRole('button', { name: 'Cargar más' })).toBeNull();
  });

  it('«Todas» filtra por estado', async () => {
    const { solicitudes } = dibujar(
      <Bandeja onAbrir={() => undefined} onNueva={() => undefined} />,
      () => respuestaJson({ elementos: [], siguienteCursor: null, totales: TOTALES }),
    );
    await screen.findByText('No hay instancias para mostrar.');
    await userEvent.click(screen.getByRole('tab', { name: 'Todas' }));
    await userEvent.selectOptions(await screen.findByLabelText('Estado'), 'bloqueada');
    await waitFor(() => {
      const ultima = new URL(solicitudes[solicitudes.length - 1]?.url ?? '');
      expect(ultima.searchParams.get('vista')).toBe('todas');
      expect(ultima.searchParams.get('estado')).toBe('bloqueada');
    });
  });
});

describe('nueva instancia', () => {
  it('lee el importe con hasta 2 decimales', () => {
    expect(leerImporte('1250,50')).toBe(1250.5);
    expect(leerImporte('10')).toBe(10);
    expect(leerImporte('10.999')).toBeNull();
    expect(leerImporte('0')).toBeNull();
    expect(leerImporte('abc')).toBeNull();
  });

  const flujos = [
    {
      id: FLUJO_ID,
      nombre: 'Compra de bienes',
      familia: 'costo',
      tratamientoFiscal: 'iva',
      versionVigente: 1,
    },
    {
      id: '44444444-4444-4444-8444-444444444444',
      nombre: 'Borrador',
      familia: 'costo',
      tratamientoFiscal: 'iva',
      versionVigente: null,
    },
    {
      id: '55555555-5555-4555-8555-555555555555',
      nombre: 'Venta',
      familia: 'ingreso',
      tratamientoFiscal: 'iva',
      versionVigente: 1,
    },
  ];

  it('muestra el tipo de compra solo en costo con IVA y envía el contrato', async () => {
    let creada = '';
    const { solicitudes } = dibujar(
      <NuevaInstancia
        onCreada={(i) => {
          creada = i.codigo;
        }}
        onCancelar={() => undefined}
      />,
      (s) => {
        if (s.method === 'POST') return respuestaJson(instanciaDe(), 201);
        return respuestaJson(flujos);
      },
    );
    await screen.findByRole('option', { name: 'Compra de bienes' });
    expect(screen.queryByRole('option', { name: 'Borrador' })).toBeNull();
    expect(screen.queryByLabelText('Tipo de compra')).toBeNull();
    await userEvent.selectOptions(screen.getByLabelText('Flujo'), FLUJO_ID);
    await userEvent.selectOptions(screen.getByLabelText('Tipo de compra'), 'servicio');
    await userEvent.type(screen.getByLabelText('Descripción'), 'Compra de insumos');
    await userEvent.type(screen.getByLabelText('Contraparte'), 'Proveedor SRL');
    await userEvent.type(screen.getByLabelText('Importe (Bs)'), '100,5');
    expect(screen.getByText('Declarado por el solicitante.')).toBeTruthy();
    await userEvent.click(screen.getByLabelText(/dentro del presupuesto/));
    await userEvent.click(screen.getByRole('button', { name: 'Iniciar instancia' }));
    await waitFor(() => {
      expect(creada).toBe('CP-0001');
    });
    const envio = solicitudes.find((s) => s.method === 'POST');
    const cuerpo = (await envio?.json()) as Record<string, unknown>;
    expect(cuerpo).toMatchObject({
      flujoId: FLUJO_ID,
      descripcion: 'Compra de insumos',
      contraparte: 'Proveedor SRL',
      importe: 100.5,
      conFactura: true,
      tipoCompra: 'servicio',
      contraparteVerificada: false,
      dentroPresupuesto: true,
    });
    expect(envio?.headers.get('Idempotency-Key')).toBeTruthy();
    // En un flujo de ingreso el tipo de compra desaparece.
    await userEvent.selectOptions(
      screen.getByLabelText('Flujo'),
      '55555555-5555-4555-8555-555555555555',
    );
    expect(screen.queryByLabelText('Tipo de compra')).toBeNull();
  });

  it('rechaza un importe inválido sin llamar a la API', async () => {
    const { solicitudes } = dibujar(
      <NuevaInstancia onCreada={() => undefined} onCancelar={() => undefined} />,
      () => respuestaJson(flujos),
    );
    await screen.findByRole('option', { name: 'Compra de bienes' });
    await userEvent.selectOptions(screen.getByLabelText('Flujo'), FLUJO_ID);
    await userEvent.type(screen.getByLabelText('Descripción'), 'x');
    await userEvent.type(screen.getByLabelText('Contraparte'), 'y');
    await userEvent.type(screen.getByLabelText('Importe (Bs)'), '1.234');
    await userEvent.click(screen.getByRole('button', { name: 'Iniciar instancia' }));
    expect(await screen.findByText(/hasta 2 decimales/)).toBeTruthy();
    expect(solicitudes.some((s) => s.method === 'POST')).toBe(false);
  });
});
