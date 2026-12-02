import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cargarConfiguracion } from './config.js';

// Simula `pg`: registra la configuración del pool y cada consulta, sin base de datos. La prueba
// con la base real (RLS, rol de la API) está en transaccion.integracion.test.ts.
const estado = vi.hoisted(() => ({
  opcionesPool: undefined as Record<string, unknown> | undefined,
  consultas: [] as { texto: string; valores?: unknown[] }[],
  fallan: new Set<string>(),
  filasMembresia: 1,
  liberado: [] as unknown[],
  oyentes: {} as Record<string, (error: Error) => void>,
  fin: vi.fn(() => Promise.resolve()),
  consultaPool: vi.fn(() => Promise.resolve({ rows: [] })),
}));

vi.mock('pg', () => {
  class Pool {
    constructor(opciones: Record<string, unknown>) {
      estado.opcionesPool = opciones;
    }
    on(evento: string, oyente: (error: Error) => void) {
      estado.oyentes[evento] = oyente;
    }
    connect() {
      return Promise.resolve({
        query: (texto: string, valores?: unknown[]) => {
          estado.consultas.push({ texto, ...(valores ? { valores } : {}) });
          if (estado.fallan.has(texto)) return Promise.reject(new Error(`falla ${texto}`));
          return Promise.resolve({
            rows: [],
            rowCount: texto.includes('FOR SHARE') ? estado.filasMembresia : 0,
          });
        },
        release: (descartar?: unknown) => estado.liberado.push(descartar),
      });
    }
    query = estado.consultaPool;
    end = estado.fin;
  }
  return { default: { Pool } };
});

const { crearBaseDatos, SinAccesoEmpresa } = await import('./base-datos.js');

const EMPRESA = '11111111-1111-1111-1111-111111111111';
const USUARIO = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const entorno = {
  IDP_PROYECTO: 'gobernanza-contable',
  PGHOST: '10.10.0.2',
  PGDATABASE: 'gobernanza',
  PGUSER: 'api',
  PGPASSWORD: 'no-es-un-secreto-real',
};
const config = cargarConfiguracion({ ...entorno, APP_ENV: 'staging' });

beforeEach(() => {
  estado.opcionesPool = undefined;
  estado.consultas = [];
  estado.fallan.clear();
  estado.filasMembresia = 1;
  estado.liberado = [];
  estado.oyentes = {};
  estado.fin.mockClear();
  estado.consultaPool.mockReset();
  estado.consultaPool.mockResolvedValue({ rows: [] });
});
afterEach(() => vi.useRealTimers());

const textos = () => estado.consultas.map((c) => c.texto);

describe('pool', () => {
  it('usa 4 conexiones, TLS sin verificar y vinculación de canal', () => {
    crearBaseDatos(config);
    expect(estado.opcionesPool).toMatchObject({
      max: 4,
      host: '10.10.0.2',
      user: 'api',
      ssl: { rejectUnauthorized: false },
      enableChannelBinding: true,
    });
  });

  it('sin TLS (solo local y pruebas) desactiva también la vinculación de canal', () => {
    crearBaseDatos(cargarConfiguracion({ ...entorno, APP_ENV: 'test', PGSSLMODE: 'disable' }));
    expect(estado.opcionesPool).toMatchObject({ ssl: false, enableChannelBinding: false });
  });

  it('el tope de conexiones se puede reducir (las pruebas usan 1)', () => {
    crearBaseDatos(config, { maximoConexiones: 1 });
    expect(estado.opcionesPool).toMatchObject({ max: 1 });
  });

  it('encamina los errores de conexiones inactivas', () => {
    const alError = vi.fn();
    crearBaseDatos(config, { alError });
    estado.oyentes['error']?.(new Error('conexión caída'));
    expect(alError).toHaveBeenCalledOnce();
  });

  it('cerrar cierra el pool', async () => {
    await crearBaseDatos(config).cerrar();
    expect(estado.fin).toHaveBeenCalledOnce();
  });
});

describe('sonda', () => {
  it('responde cuando la base contesta', async () => {
    await expect(crearBaseDatos(config).sonda()).resolves.toBeUndefined();
  });

  it('rechaza si la base falla', async () => {
    estado.consultaPool.mockRejectedValue(new Error('sin conexión'));
    await expect(crearBaseDatos(config).sonda()).rejects.toThrow('sin conexión');
  });

  it('rechaza a los 2 s si la base no contesta', async () => {
    vi.useFakeTimers();
    estado.consultaPool.mockReturnValue(new Promise(() => undefined));
    const resultado = crearBaseDatos(config).sonda();
    const esperado = expect(resultado).rejects.toThrow(/tiempo límite/);
    await vi.advanceTimersByTimeAsync(2000);
    await esperado;
  });
});

describe('enTransaccion', () => {
  it('fija empresa, usuario y rol vacío solo en la transacción y limpia la sesión al devolver', async () => {
    const resultado = await crearBaseDatos(config).enTransaccion(EMPRESA, USUARIO, (cliente) =>
      cliente.query('SELECT 1').then(() => 'listo'),
    );
    expect(resultado).toBe('listo');
    expect(textos()).toEqual([
      'BEGIN',
      expect.stringContaining("set_config('app.rol_plataforma', '', true)"),
      'SELECT 1',
      'COMMIT',
      'DISCARD ALL',
    ]);
    expect(estado.consultas[1]?.texto).toContain("set_config('app.empresa_id', $1, true)");
    expect(estado.consultas[1]?.valores).toEqual([EMPRESA, USUARIO]);
    expect(estado.liberado).toEqual([undefined]);
  });

  it('revierte, limpia y repropaga el error de la función', async () => {
    await expect(
      crearBaseDatos(config).enTransaccion(EMPRESA, USUARIO, () =>
        Promise.reject(new Error('falla fn')),
      ),
    ).rejects.toThrow('falla fn');
    expect(textos()).toEqual(['BEGIN', expect.any(String), 'ROLLBACK', 'DISCARD ALL']);
    expect(estado.liberado).toEqual([undefined]);
  });

  it('descarta la conexión si no se puede revertir', async () => {
    estado.fallan.add('ROLLBACK');
    await expect(
      crearBaseDatos(config).enTransaccion(EMPRESA, USUARIO, () =>
        Promise.reject(new Error('falla fn')),
      ),
    ).rejects.toThrow('falla fn');
    expect(textos()).not.toContain('DISCARD ALL');
    expect(estado.liberado).toEqual([true]);
  });

  it('descarta la conexión si DISCARD ALL falla', async () => {
    estado.fallan.add('DISCARD ALL');
    await expect(
      crearBaseDatos(config).enTransaccion(EMPRESA, USUARIO, () => Promise.resolve(1)),
    ).resolves.toBe(1);
    expect(estado.liberado).toEqual([true]);
  });

  it('con empresa nula fija app.empresa_id vacío: la persona ve solo lo suyo', async () => {
    await crearBaseDatos(config).enTransaccion(null, USUARIO, () => Promise.resolve());
    expect(estado.consultas[1]?.valores).toEqual(['', USUARIO]);
  });

  it('rechaza identificadores que no son UUID sin pedir una conexión', async () => {
    await expect(
      crearBaseDatos(config).enTransaccion('x', USUARIO, () => Promise.resolve()),
    ).rejects.toThrow(TypeError);
    expect(estado.consultas).toHaveLength(0);
    expect(estado.liberado).toHaveLength(0);
  });
});

describe('enTransaccionDeEmpresa', () => {
  it('fija la empresa, valida la membresía con FOR SHARE y ejecuta fn, todo en una transacción', async () => {
    const resultado = await crearBaseDatos(config).enTransaccionDeEmpresa(
      EMPRESA,
      USUARIO,
      (cliente) => cliente.query('SELECT 1').then(() => 'listo'),
    );
    expect(resultado).toBe('listo');
    expect(textos()).toEqual([
      'BEGIN',
      expect.stringContaining("set_config('app.rol_plataforma', '', true)"),
      expect.stringMatching(/FROM membresia m JOIN usuario u .*FOR SHARE OF m$/),
      'SELECT 1',
      'COMMIT',
      'DISCARD ALL',
    ]);
    // La empresa se fija ANTES del bloqueo: la política `cambio` de membresía la exige.
    expect(estado.consultas[1]?.valores).toEqual([EMPRESA, USUARIO]);
    expect(estado.consultas[2]?.valores).toEqual([EMPRESA, USUARIO]);
    expect(textos().filter((t) => t === 'BEGIN')).toHaveLength(1);
    expect(estado.liberado).toEqual([undefined]);
  });

  it('sin membresía activa lanza SinAccesoEmpresa, revierte y no ejecuta fn', async () => {
    estado.filasMembresia = 0;
    const fn = vi.fn(() => Promise.resolve('no debe correr'));
    await expect(
      crearBaseDatos(config).enTransaccionDeEmpresa(EMPRESA, USUARIO, fn),
    ).rejects.toBeInstanceOf(SinAccesoEmpresa);
    expect(fn).not.toHaveBeenCalled();
    expect(textos()).toEqual([
      'BEGIN',
      expect.any(String),
      expect.stringContaining('FOR SHARE'),
      'ROLLBACK',
      'DISCARD ALL',
    ]);
  });

  it('rechaza una empresa que no es UUID sin pedir una conexión', async () => {
    await expect(
      crearBaseDatos(config).enTransaccionDeEmpresa('x', USUARIO, () => Promise.resolve()),
    ).rejects.toThrow(TypeError);
    expect(estado.consultas).toHaveLength(0);
  });
});

describe('usuarioPorSub', () => {
  it('devuelve el id de la persona activa', async () => {
    estado.consultaPool.mockResolvedValue({ rows: [{ id: USUARIO }] } as never);
    await expect(crearBaseDatos(config).usuarioPorSub('sub-a')).resolves.toBe(USUARIO);
    expect(estado.consultaPool).toHaveBeenCalledWith('SELECT usuario_por_sub($1::text) AS id', [
      'sub-a',
    ]);
  });

  it('devuelve null si no existe o está inactiva', async () => {
    estado.consultaPool.mockResolvedValue({ rows: [{ id: null }] } as never);
    await expect(crearBaseDatos(config).usuarioPorSub('sub-x')).resolves.toBeNull();
    estado.consultaPool.mockResolvedValue({ rows: [] });
    await expect(crearBaseDatos(config).usuarioPorSub('sub-x')).resolves.toBeNull();
  });
});
