// Prueba de integración de enTransaccion contra el PostgreSQL real con el esquema aplicado.
// La prepara db/pruebas/probar_api_transaccion.sh (que crea la base, el rol y los datos) y la
// corre con `pnpm pruebas:integracion`; no forma parte de `pnpm pruebas` porque exige una base.
import { afterAll, describe, expect, it } from 'vitest';
import { SinAccesoEmpresa, crearBaseDatos, type Transaccion } from './base-datos.js';
import { cargarConfiguracion } from './config.js';

const EMPRESA_1 = '11111111-1111-1111-1111-111111111111';
const EMPRESA_2 = '22222222-2222-2222-2222-222222222222';
const ANA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const BETO = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const CARLA = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const DANI = 'dddddddd-dddd-dddd-dddd-dddddddddddd';

const config = cargarConfiguracion({
  ...process.env,
  IDP_PROYECTO: 'proyecto-de-prueba',
  APP_ENV: 'test',
  // Los cupos de la base se prueban en bandeja.integracion.test.ts; aquí no se comparten.
  LIMITES_TASA: 'apagado',
  PGSSLMODE: 'disable',
});
const base = crearBaseDatos(config);

/** El cliente que recibió `fn`, para consultar su conexión ya devuelta al pool (pool de 1). */
function retener() {
  const retenido: { cliente?: Transaccion } = {};
  return {
    guardar: (c: Transaccion) => {
      retenido.cliente = c;
    },
    obtener: (): Transaccion => {
      if (!retenido.cliente) throw new Error('la función no llegó a ejecutarse');
      return retenido.cliente;
    },
  };
}
afterAll(() => base.cerrar());

describe('enTransaccion (sin empresa) con el esquema real (RLS)', () => {
  it('sin empresa activa, la persona ve solo sus membresías y ningún flujo', async () => {
    const r = await base.enTransaccion(ANA, async (c) => ({
      membresias: (await c.query('SELECT count(*)::int AS n FROM membresia')).rows[0],
      flujos: (await c.query('SELECT count(*)::int AS n FROM flujo')).rows[0],
    }));
    expect(r).toEqual({ membresias: { n: 2 }, flujos: { n: 0 } });
  });

  it('rechaza un usuario que no es UUID sin tocar la base', async () => {
    await expect(
      base.enTransaccion("1'; DROP TABLE flujo; --", () => Promise.resolve()),
    ).rejects.toThrow(TypeError);
  });
});

describe('enTransaccionDeEmpresa y la seguridad a nivel de fila', () => {
  it('cada empresa ve solo sus flujos', async () => {
    const e1 = await base.enTransaccionDeEmpresa(
      EMPRESA_1,
      ANA,
      async (c) => (await c.query('SELECT nombre FROM flujo')).rows,
    );
    const e2 = await base.enTransaccionDeEmpresa(
      EMPRESA_2,
      BETO,
      async (c) => (await c.query('SELECT nombre FROM flujo')).rows,
    );
    expect(e1).toEqual([{ nombre: 'Compras E1' }]);
    expect(e2).toEqual([{ nombre: 'Compras E2' }]);
  });

  it('fija usuario y empresa solo durante la transacción: nada queda en la conexión', async () => {
    // Pool de 1: toda llamada reutiliza la misma conexión. Se conserva la referencia al cliente
    // para leer, fuera de la transacción y en esa misma conexión, lo que quedó fijado.
    const unica = crearBaseDatos(config, { maximoConexiones: 1 });
    try {
      const conexion = retener();
      await unica.enTransaccionDeEmpresa(EMPRESA_1, ANA, async (c) => {
        conexion.guardar(c);
        const r = await c.query(
          "SELECT current_setting('app.empresa_id') AS e, current_setting('app.usuario_id') AS u, current_setting('app.rol_plataforma') AS r",
        );
        expect(r.rows[0]).toEqual({ e: EMPRESA_1, u: ANA, r: '' });
      });
      const fuera = await conexion
        .obtener()
        .query(
          "SELECT nullif(current_setting('app.empresa_id', true), '') AS e, nullif(current_setting('app.usuario_id', true), '') AS u, nullif(current_setting('app.rol_plataforma', true), '') AS r",
        );
      expect(fuera.rows[0]).toEqual({ e: null, u: null, r: null });
      for (let i = 0; i < 4; i++) {
        const r = await unica.enTransaccionDeEmpresa(
          EMPRESA_2,
          BETO,
          async (c) => (await c.query('SELECT count(*)::int AS n FROM flujo')).rows[0],
        );
        expect(r).toEqual({ n: 1 });
      }
    } finally {
      await unica.cerrar();
    }
  });

  it('un SET de sesión hecho por la función no se hereda: ni el rol de plataforma ni la empresa', async () => {
    const unica = crearBaseDatos(config, { maximoConexiones: 1 });
    try {
      const conexion = retener();
      await unica.enTransaccionDeEmpresa(EMPRESA_1, ANA, async (c) => {
        conexion.guardar(c);
        // Nivel de sesión (sin LOCAL): sobreviviría a COMMIT si nadie lo limpiara.
        await c.query("SET app.rol_plataforma = 'admin'");
        await c.query(`SET app.empresa_id = '${EMPRESA_2}'`);
        // Sin LOCAL y fuera de RESET ALL: solo DISCARD ALL lo deshace.
        await c.query('SET ROLE app');
      });
      const fuera = await conexion
        .obtener()
        .query(
          "SELECT nullif(current_setting('app.empresa_id', true), '') AS e, nullif(current_setting('app.rol_plataforma', true), '') AS r",
        );
      expect(fuera.rows[0]).toEqual({ e: null, r: null });
      const rol = await conexion.obtener().query('SELECT current_user AS u, session_user AS s');
      expect(rol.rows[0].u).toBe(rol.rows[0].s);
      expect(rol.rows[0].u).not.toBe('app');
      // La transacción siguiente, en la misma conexión, no es administradora y ve su empresa.
      const siguiente = await unica.enTransaccionDeEmpresa(EMPRESA_1, ANA, async (c) => ({
        admin: (await c.query('SELECT es_admin_plataforma() AS a')).rows[0],
        flujos: (await c.query('SELECT nombre FROM flujo')).rows,
      }));
      expect(siguiente).toEqual({ admin: { a: false }, flujos: [{ nombre: 'Compras E1' }] });
      // Sin ser administradora no puede escribir parámetros globales (policy escritura_plataforma).
      await expect(
        unica.enTransaccionDeEmpresa(EMPRESA_1, ANA, (c) =>
          c.query(
            "INSERT INTO parametro_pais(pais,clave,valor,base_normativa,vigente_desde) VALUES ('BO','iva_alicuota','{\"v\":1}','x','2031-01-01')",
          ),
        ),
      ).rejects.toThrow(/row-level security/);
    } finally {
      await unica.cerrar();
    }
  });

  it('rechaza escribir en otra empresa y revierte la transacción', async () => {
    await expect(
      base.enTransaccionDeEmpresa(EMPRESA_1, ANA, async (c) => {
        await c.query(
          "INSERT INTO flujo(empresa_id,nombre,familia,tratamiento_fiscal) VALUES ($1,'Propio','costo','iva')",
          [EMPRESA_1],
        );
        await c.query(
          "INSERT INTO flujo(empresa_id,nombre,familia,tratamiento_fiscal) VALUES ($1,'Intruso','costo','iva')",
          [EMPRESA_2],
        );
      }),
    ).rejects.toThrow(/row-level security/);
    // «Propio» se revirtió junto con el error.
    const nombres = await base.enTransaccionDeEmpresa(
      EMPRESA_1,
      ANA,
      async (c) => (await c.query('SELECT nombre FROM flujo')).rows,
    );
    expect(nombres).toEqual([{ nombre: 'Compras E1' }]);
  });

  it('confirma lo escrito cuando la función termina bien', async () => {
    await base.enTransaccionDeEmpresa(EMPRESA_1, ANA, async (c) => {
      await c.query(
        "INSERT INTO flujo(empresa_id,nombre,familia,tratamiento_fiscal) VALUES ($1,'Confirmado','costo','iva')",
        [EMPRESA_1],
      );
    });
    const n = await base.enTransaccionDeEmpresa(
      EMPRESA_1,
      ANA,
      async (c) =>
        (await c.query("SELECT count(*)::int AS n FROM flujo WHERE nombre='Confirmado'")).rows[0],
    );
    expect(n).toEqual({ n: 1 });
  });

  it('el rol de la API no salta la seguridad a nivel de fila', async () => {
    const r = await base.enTransaccionDeEmpresa(
      EMPRESA_1,
      ANA,
      async (c) =>
        (await c.query('SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user'))
          .rows[0],
    );
    expect(r).toEqual({ rolsuper: false, rolbypassrls: false });
  });

  it('rechaza identificadores que no son UUID sin tocar la base', async () => {
    await expect(
      base.enTransaccionDeEmpresa("1'; DROP TABLE flujo; --", ANA, () => Promise.resolve()),
    ).rejects.toThrow(TypeError);
  });

  it('la sonda responde con la base viva', async () => {
    await expect(base.sonda()).resolves.toBeUndefined();
  });
});

describe('enTransaccionDeEmpresa con el esquema real (RLS)', () => {
  it('con membresía activa, fn ve las filas de su empresa', async () => {
    const nombres = await base.enTransaccionDeEmpresa(
      EMPRESA_1,
      ANA,
      async (c) => (await c.query('SELECT nombre FROM flujo')).rows,
    );
    // Otras pruebas del archivo pueden haber confirmado flujos propios en la empresa 1.
    expect(nombres).toContainEqual({ nombre: 'Compras E1' });
    expect(nombres).not.toContainEqual({ nombre: 'Compras E2' });
  });

  it('una persona con dos empresas entra a cada una y ve solo la suya', async () => {
    const nombres = await base.enTransaccionDeEmpresa(
      EMPRESA_2,
      ANA,
      async (c) => (await c.query('SELECT nombre FROM flujo')).rows,
    );
    expect(nombres).toContainEqual({ nombre: 'Compras E2' });
    expect(nombres).not.toContainEqual({ nombre: 'Compras E1' });
  });

  it('con la membresía desactivada, con una empresa ajena o con una que no existe, falla y fn no corre', async () => {
    const inexistente = '99999999-9999-9999-9999-999999999999';
    for (const [empresa, persona] of [
      [EMPRESA_1, DANI],
      [EMPRESA_1, BETO],
      [inexistente, ANA],
    ] as const) {
      let corrio = false;
      await expect(
        base.enTransaccionDeEmpresa(empresa, persona, () => {
          corrio = true;
          return Promise.resolve();
        }),
      ).rejects.toBeInstanceOf(SinAccesoEmpresa);
      expect(corrio).toBe(false);
    }
  });

  it('con la persona inactiva (aunque su membresía esté activa), falla', async () => {
    await expect(
      base.enTransaccionDeEmpresa(EMPRESA_1, CARLA, () => Promise.resolve()),
    ).rejects.toBeInstanceOf(SinAccesoEmpresa);
  });

  it('el bloqueo FOR SHARE de la membresía dura hasta el final de la transacción', async () => {
    // Pool de 1 conexión por cada base: una segunda conexión intenta desactivar la membresía
    // mientras la ruta sigue abierta; con NOWAIT debe fallar por bloqueo, no cambiar nada.
    await base.enTransaccionDeEmpresa(EMPRESA_1, ANA, async () => {
      const otra = crearBaseDatos(config, { maximoConexiones: 1 });
      try {
        await expect(
          otra.enTransaccionDeEmpresa(EMPRESA_1, ANA, (c) =>
            c.query(
              'SELECT 1 FROM membresia WHERE empresa_id = $1 AND usuario_id = $2 FOR UPDATE NOWAIT',
              [EMPRESA_1, ANA],
            ),
          ),
        ).rejects.toThrow(/could not obtain lock/);
      } finally {
        await otra.cerrar();
      }
    });
  });
});
