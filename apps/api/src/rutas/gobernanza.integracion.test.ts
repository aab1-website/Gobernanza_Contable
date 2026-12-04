// Gobernanza de la empresa de punta a punta contra el PostgreSQL real con el esquema, las semillas y
// la «Empresa Seis» (db/pruebas/probar_api_transaccion.sh, sembrada con los guiones de db/admin/):
// roles, personas, matriz de autoridad, versiones de flujo, cambios de gobernanza en la cadena y el
// segundo factor de las escrituras de administración. Se corre con `pnpm pruebas:integracion`.
import { PLANTILLAS_BO, pasoAContrato } from '@gobernanza/paquete-bo';
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { construirApp } from '../app.js';
import { crearBaseDatos } from '../base-datos.js';
import { huellaDe } from '../bitacora-cambios.js';
import { cargarConfiguracion } from '../config.js';
import { fechaHoyLaPaz } from '../fecha.js';
import { crearVerificador } from '../identidad.js';
import { PROYECTO_PRUEBA, crearEmisorPrueba } from '../prueba/ayuda-identidad.js';

const EMPRESA_1 = '11111111-1111-1111-1111-111111111111';

const config = cargarConfiguracion({
  ...process.env,
  IDP_PROYECTO: PROYECTO_PRUEBA,
  APP_ENV: 'test',
  // Los cupos de la base se prueban en bandeja.integracion.test.ts; aquí no se comparten.
  LIMITES_TASA: 'apagado',
  PGSSLMODE: 'disable',
});
const base = crearBaseDatos(config);
const emisor = await crearEmisorPrueba();
let app: FastifyInstance;

beforeAll(() => {
  app = construirApp({
    config,
    baseDatos: base,
    verificador: crearVerificador({ proyecto: PROYECTO_PRUEBA, jwks: emisor.jwks }),
    nivelRegistro: 'silent',
  });
});
afterAll(() => app.close());

const ADM1 = 'sub-g6-adm1';
const ADM2 = 'sub-g6-adm2';
const MIE = 'sub-g6-mie'; // miembro con el rol «Solicitante»

let empresa = '';
const hoy = fechaHoyLaPaz();

interface Opciones {
  cuerpo?: unknown;
  /** Por defecto con segundo factor TOTP reciente. */
  totp?: boolean;
  /** Segundos desde ahora del inicio de sesión (negativo = en el pasado). */
  authTime?: number;
  empresa?: string;
}

async function llamar(
  sub: string,
  metodo: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  o: Opciones = {},
) {
  const token = await emisor.firmar({
    sub,
    ...(o.authTime === undefined ? {} : { authTime: o.authTime }),
    firebase: {
      identities: {},
      sign_in_provider: 'password',
      ...(o.totp === false ? {} : { sign_in_second_factor: 'totp' }),
    },
  });
  return app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${token}`, 'x-empresa-id': o.empresa ?? empresa },
    ...(o.cuerpo === undefined ? {} : { payload: o.cuerpo as object }),
  });
}

async function comoAdmin<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const usuario = process.env.GC_ADMIN_PGUSER;
  if (usuario === undefined || usuario === '') {
    throw new Error(
      'falta GC_ADMIN_PGUSER: corra la prueba con db/pruebas/probar_api_transaccion.sh',
    );
  }
  const c = new pg.Client({
    host: process.env.PGHOST,
    port: process.env.PGPORT === undefined ? 5432 : Number(process.env.PGPORT),
    database: process.env.PGDATABASE,
    user: usuario,
    password: process.env.GC_ADMIN_PGPASSWORD ?? '',
  });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

interface Cambio {
  secuencia: number;
  objeto: string;
  resultado: string;
  actor: string;
  creadoEn: string;
  datos: { objeto: string; id: string; antes: unknown; despues: Record<string, unknown> | null };
}
interface Persona {
  usuarioId: string;
  nombre: string;
  activa: boolean;
  desde: string;
  roles: { rolId: string; rol: string; desde: string; hasta: string | null }[];
}

/**
 * Cuerpo JSON de una respuesta que debe ser exitosa. Si la API respondió un error (por ejemplo, 403
 * porque quien consulta ya no es miembro), falla con el estado y el cuerpo en vez de un «no es una
 * función» al tratar un problem+json como arreglo.
 */
function leer<T>(r: { statusCode: number; body: string; json: <U>() => U }, esperado = 200): T {
  if (r.statusCode !== esperado) {
    throw new Error(
      `se esperaba ${String(esperado)} y la API respondió ${String(r.statusCode)}: ${r.body}`,
    );
  }
  return r.json<T>();
}

// Las lecturas de estado las hace MIE (el miembro sin rol de administrador), que ninguna carrera
// toca; así el resultado de una prueba no depende de quién ganó en otra.
async function cambios(): Promise<Cambio[]> {
  return leer<{ elementos: Cambio[] }>(await llamar(MIE, 'GET', '/v1/cambios?limite=50')).elementos;
}
/** Total de acciones de cambio (sin instancia) de la empresa, contado por SQL: no depende de la paginación. */
async function totalCambios(): Promise<number> {
  const r = await comoAdmin((c) =>
    c.query<{ n: string }>(
      'SELECT count(*)::text AS n FROM accion WHERE empresa_id = $1 AND instancia_id IS NULL',
      [empresa],
    ),
  );
  return Number(r.rows[0]?.n);
}
async function personas(): Promise<Persona[]> {
  return leer<Persona[]>(await llamar(MIE, 'GET', '/v1/personas'));
}
async function persona(nombre: string): Promise<Persona> {
  const p = (await personas()).find((x) => x.nombre === nombre);
  if (p === undefined) throw new Error(`no existe la persona ${nombre}`);
  return p;
}
async function rolId(nombre: string): Promise<string> {
  const r = leer<{ id: string; nombre: string }[]>(await llamar(MIE, 'GET', '/v1/roles'));
  const f = r.find((x) => x.nombre === nombre);
  if (f === undefined) throw new Error(`no existe el rol ${nombre}`);
  return f.id;
}
async function integridad() {
  return leer<{ integra: boolean; acciones: number; primeraAlterada: number | null }>(
    await llamar(MIE, 'POST', '/v1/integridad/verificaciones'),
  );
}

/** Deja a los dos administradores activos y con el rol vigente, sea cual sea el resultado de una carrera. */
async function restaurarAdministradores(): Promise<void> {
  await comoAdmin(async (c) => {
    await c.query('UPDATE membresia SET activa = true WHERE empresa_id = $1', [empresa]);
    await c.query(
      `UPDATE usuario_rol SET hasta = NULL
        WHERE empresa_id = $1 AND hasta IS NOT NULL
          AND rol_id = (SELECT id FROM rol WHERE empresa_id = $1 AND nombre = 'Administrador de la empresa')`,
      [empresa],
    );
  });
}

/** Administradores con membresía activa y el rol vigente hoy, leídos por SQL. */
async function administradoresVigentes(): Promise<string[]> {
  const r = await comoAdmin((c) =>
    c.query<{ nombre: string }>(
      `SELECT DISTINCT u.nombre
         FROM usuario_rol ur
         JOIN rol ro ON ro.id = ur.rol_id AND ro.nombre = 'Administrador de la empresa'
         JOIN membresia m ON m.empresa_id = ur.empresa_id AND m.usuario_id = ur.usuario_id AND m.activa
         JOIN usuario u ON u.id = ur.usuario_id
        WHERE ur.empresa_id = $1 AND ur.desde <= $2::date AND (ur.hasta IS NULL OR ur.hasta > $2::date)
        ORDER BY u.nombre`,
      [empresa, hoy],
    ),
  );
  return r.rows.map((f) => f.nombre);
}

beforeAll(async () => {
  const r = await app.inject({
    method: 'GET',
    url: '/v1/empresas',
    headers: { authorization: `Bearer ${await emisor.firmar({ sub: ADM1 })}` },
  });
  const e = r
    .json<{ id: string; razonSocial: string }[]>()
    .find((x) => x.razonSocial === 'Empresa Seis');
  if (e === undefined)
    throw new Error('falta la Empresa Seis: corra db/pruebas/probar_api_transaccion.sh');
  empresa = e.id;
});

describe('lecturas', () => {
  it('GET /v1/yo devuelve la persona, sus roles vigentes y el segundo factor', async () => {
    const r = await llamar(ADM1, 'GET', '/v1/yo');
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({
      nombre: 'Adm Uno G6',
      roles: ['Administrador de la empresa'],
      esAdministrador: true,
      segundoFactor: 'totp',
    });
    const m = await llamar(MIE, 'GET', '/v1/yo', { totp: false });
    expect(m.json()).toMatchObject({
      roles: ['Solicitante'],
      esAdministrador: false,
      segundoFactor: null,
    });
  });

  it('GET /v1/controles y /v1/roles; el rol reservado se marca', async () => {
    const c = await llamar(MIE, 'GET', '/v1/controles');
    expect(c.statusCode).toBe(200);
    const controles = c.json<{ codigo: string; severidad: string }[]>();
    expect(controles.map((x) => x.codigo)).toContain('segregacion_funciones');
    const r = await llamar(MIE, 'GET', '/v1/roles');
    const roles = r.json<{ nombre: string; reservado: boolean }[]>();
    expect(roles.find((x) => x.nombre === 'Administrador de la empresa')?.reservado).toBe(true);
    expect(roles.find((x) => x.nombre === 'Solicitante')?.reservado).toBe(false);
  });

  it('GET /v1/personas lista a las personas con sus roles vigentes', async () => {
    const lista = await personas();
    expect(lista.map((p) => p.nombre).sort()).toEqual(
      ['Adm Dos G6', 'Adm Uno G6', 'Baja G6', 'Miembro G6'].sort(),
    );
    const mie = lista.find((p) => p.nombre === 'Miembro G6');
    expect(mie?.roles.map((x) => x.rol)).toEqual(['Solicitante']);
    expect(mie?.roles[0]?.hasta).toBeNull();
  });
});

describe('autorización de las escrituras', () => {
  it('quien no es administrador recibe 403 en cada escritura', async () => {
    const yo = await persona('Miembro G6');
    const solicitante = await rolId('Solicitante');
    const escrituras: [Parameters<typeof llamar>[1], string, unknown][] = [
      ['POST', '/v1/roles', { nombre: 'Auditoría' }],
      ['POST', `/v1/personas/${yo.usuarioId}/roles`, { rolId: solicitante }],
      ['DELETE', `/v1/personas/${yo.usuarioId}/roles/${solicitante}`, undefined],
      ['PATCH', `/v1/personas/${yo.usuarioId}`, { activa: false }],
      ['PUT', '/v1/matriz/costo', { tramos: [{ desde: 0, hasta: null, rol: 'Jefe de área' }] }],
      [
        'POST',
        '/v1/flujos',
        { nombre: 'Flujo sin permiso', familia: 'costo', tratamientoFiscal: 'iva' },
      ],
      ['PUT', '/v1/parametros/umbral_bancarizacion', { valor: 1 }],
    ];
    for (const [metodo, url, cuerpo] of escrituras) {
      const r = await llamar(MIE, metodo, url, { cuerpo });
      expect(r.statusCode, `${metodo} ${url}`).toBe(403);
    }
  });

  it('un administrador sin segundo factor, o con uno de más de 12 horas, recibe 403 (D-e3)', async () => {
    const mie = await persona('Miembro G6');
    const solicitante = await rolId('Solicitante');
    const escrituras: [Parameters<typeof llamar>[1], string, unknown][] = [
      ['POST', '/v1/roles', { nombre: 'Auditoría' }],
      ['POST', `/v1/personas/${mie.usuarioId}/roles`, { rolId: solicitante }],
      ['DELETE', `/v1/personas/${mie.usuarioId}/roles/${solicitante}`, undefined],
      ['PATCH', `/v1/personas/${mie.usuarioId}`, { activa: false }],
      ['PUT', '/v1/matriz/costo', { tramos: [{ desde: 0, hasta: null, rol: 'Jefe de área' }] }],
      [
        'POST',
        '/v1/flujos',
        { nombre: 'Flujo sin factor', familia: 'costo', tratamientoFiscal: 'iva' },
      ],
      ['PUT', '/v1/parametros/umbral_bancarizacion', { valor: 1 }],
      ['DELETE', '/v1/parametros/umbral_bancarizacion', undefined],
    ];
    const antes = await totalCambios();
    for (const [metodo, url, cuerpo] of escrituras) {
      const sin = await llamar(ADM1, metodo, url, { cuerpo, totp: false });
      expect(sin.statusCode, `${metodo} ${url}`).toBe(403);
      expect(sin.json<{ detail: string }>().detail).toBe('Se requiere verificación en dos pasos');
      const viejo = await llamar(ADM1, metodo, url, { cuerpo, authTime: -13 * 3600 });
      expect(viejo.statusCode, `${metodo} ${url}`).toBe(403);
      expect(viejo.json<{ detail: string }>().detail).toBe('Vuelva a verificar en dos pasos');
    }
    expect(await totalCambios()).toBe(antes);
  });

  it('una empresa ajena da 403 aunque la persona administre otra', async () => {
    const r = await llamar(ADM1, 'POST', '/v1/roles', {
      cuerpo: { nombre: 'Auditoría' },
      empresa: EMPRESA_1,
    });
    expect(r.statusCode).toBe(403);
    expect((await llamar(ADM1, 'GET', '/v1/personas', { empresa: EMPRESA_1 })).statusCode).toBe(
      403,
    );
  });
});

describe('roles y personas', () => {
  it('crear un rol da 201, deja una acción de cambio y un duplicado da 422 sin acción', async () => {
    const antes = await totalCambios();
    const r = await llamar(ADM1, 'POST', '/v1/roles', {
      cuerpo: { nombre: '  Auditoría interna  ' },
    });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ nombre: 'Auditoría interna', reservado: false });
    const lista = await cambios();
    expect(await totalCambios()).toBe(antes + 1);
    expect(lista[0]).toMatchObject({
      objeto: 'rol',
      resultado: 'Rol creado',
      actor: 'Adm Uno G6',
      datos: { objeto: 'rol', antes: null, despues: { nombre: 'Auditoría interna' } },
    });
    const dup = await llamar(ADM1, 'POST', '/v1/roles', {
      cuerpo: { nombre: 'Auditoría interna' },
    });
    expect(dup.statusCode).toBe(422);
    expect(dup.json<{ detail: string }>().detail).toBe(
      'El rol «Auditoría interna» ya existe en la empresa',
    );
    expect(await totalCambios()).toBe(antes + 1);
    const corto = await llamar(ADM1, 'POST', '/v1/roles', { cuerpo: { nombre: 'x' } });
    expect(corto.statusCode).toBe(422);
  });

  it('asignar un rol da 201 con acción; repetirlo da 422; retirarlo da 204 y de nuevo 404', async () => {
    const mie = await persona('Miembro G6');
    const rol = await rolId('Auditoría interna');
    const antes = await totalCambios();
    const r = await llamar(ADM1, 'POST', `/v1/personas/${mie.usuarioId}/roles`, {
      cuerpo: { rolId: rol },
    });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toEqual({ rolId: rol, rol: 'Auditoría interna', desde: hoy, hasta: null });
    expect((await persona('Miembro G6')).roles.map((x) => x.rol)).toContain('Auditoría interna');
    expect((await cambios())[0]).toMatchObject({
      resultado: 'Rol asignado',
      objeto: 'usuario_rol',
    });

    const otra = await llamar(ADM1, 'POST', `/v1/personas/${mie.usuarioId}/roles`, {
      cuerpo: { rolId: rol },
    });
    expect(otra.statusCode).toBe(422);
    expect(otra.json<{ detail: string }>().detail).toBe(
      'La persona ya tiene el rol «Auditoría interna» vigente',
    );
    expect(await totalCambios()).toBe(antes + 1);

    const quita = await llamar(ADM1, 'DELETE', `/v1/personas/${mie.usuarioId}/roles/${rol}`);
    expect(quita.statusCode).toBe(204);
    expect((await cambios())[0]).toMatchObject({ resultado: 'Rol retirado' });
    expect((await persona('Miembro G6')).roles.map((x) => x.rol)).not.toContain(
      'Auditoría interna',
    );
    const otraVez = await llamar(ADM1, 'DELETE', `/v1/personas/${mie.usuarioId}/roles/${rol}`);
    expect(otraVez.statusCode).toBe(404);
    // Volver a asignarlo el mismo día reabre la fila.
    const reabre = await llamar(ADM1, 'POST', `/v1/personas/${mie.usuarioId}/roles`, {
      cuerpo: { rolId: rol },
    });
    expect(reabre.statusCode).toBe(201);
  });

  it('un administrador no cambia sus propios roles ni su membresía (D-e2)', async () => {
    const yo = await persona('Adm Uno G6');
    const rol = await rolId('Auditoría interna');
    const admin = await rolId('Administrador de la empresa');
    const antes = await totalCambios();
    const mensaje =
      'No puede cambiar sus propios roles ni su membresía; lo hace otro administrador.';
    const casos: [Parameters<typeof llamar>[1], string, unknown][] = [
      ['POST', `/v1/personas/${yo.usuarioId}/roles`, { rolId: rol }],
      ['DELETE', `/v1/personas/${yo.usuarioId}/roles/${admin}`, undefined],
      ['PATCH', `/v1/personas/${yo.usuarioId}`, { activa: false }],
    ];
    for (const [metodo, url, cuerpo] of casos) {
      const r = await llamar(ADM1, metodo, url, { cuerpo });
      expect(r.statusCode, `${metodo} ${url}`).toBe(422);
      expect(r.json<{ detail: string }>().detail).toBe(mensaje);
    }
    expect(await totalCambios()).toBe(antes);
    expect((await persona('Adm Uno G6')).roles.map((x) => x.rol)).toContain(
      'Administrador de la empresa',
    );
  });

  it('dar de baja una membresía deja acción; asignar roles a una persona inactiva da 422', async () => {
    const baja = await persona('Baja G6');
    const rol = await rolId('Auditoría interna');
    const d = await llamar(ADM1, 'PATCH', `/v1/personas/${baja.usuarioId}`, {
      cuerpo: { activa: false },
    });
    expect(d.statusCode).toBe(200);
    expect(d.json()).toMatchObject({ nombre: 'Baja G6', activa: false });
    expect((await cambios())[0]).toMatchObject({
      resultado: 'Membresía desactivada',
      objeto: 'membresia',
    });
    const antes = await totalCambios();
    const a = await llamar(ADM1, 'POST', `/v1/personas/${baja.usuarioId}/roles`, {
      cuerpo: { rolId: rol },
    });
    expect(a.statusCode).toBe(422);
    expect(a.json<{ detail: string }>().detail).toBe(
      'La persona no es miembro activo de la empresa',
    );
    // Repetir el mismo estado no cambia nada y no deja acción.
    const igual = await llamar(ADM1, 'PATCH', `/v1/personas/${baja.usuarioId}`, {
      cuerpo: { activa: false },
    });
    expect(igual.statusCode).toBe(200);
    expect(await totalCambios()).toBe(antes);
    const v = await llamar(ADM1, 'PATCH', `/v1/personas/${baja.usuarioId}`, {
      cuerpo: { activa: true },
    });
    expect(v.json()).toMatchObject({ activa: true });
    expect((await cambios())[0]).toMatchObject({ resultado: 'Membresía activada' });
  });
});

describe('identidad propia en mayúsculas (D-e2)', () => {
  it('POST, DELETE y PATCH con el UUID propio en mayúsculas dan 422 y no dejan acción', async () => {
    const yo = await persona('Adm Uno G6');
    const mayus = yo.usuarioId.toUpperCase();
    expect(mayus).not.toBe(yo.usuarioId);
    const rol = await rolId('Auditoría interna');
    const admin = await rolId('Administrador de la empresa');
    const antes = await totalCambios();
    const mensaje =
      'No puede cambiar sus propios roles ni su membresía; lo hace otro administrador.';
    const casos: [Parameters<typeof llamar>[1], string, unknown][] = [
      ['POST', `/v1/personas/${mayus}/roles`, { rolId: rol.toUpperCase() }],
      ['DELETE', `/v1/personas/${mayus}/roles/${admin.toUpperCase()}`, undefined],
      ['PATCH', `/v1/personas/${mayus}`, { activa: false }],
    ];
    for (const [metodo, url, cuerpo] of casos) {
      const r = await llamar(ADM1, metodo, url, { cuerpo });
      expect(r.statusCode, `${metodo} ${url}`).toBe(422);
      expect(r.json<{ detail: string }>().detail).toBe(mensaje);
    }
    expect(await totalCambios()).toBe(antes);
    expect((await persona('Adm Uno G6')).roles.map((x) => x.rol)).toContain(
      'Administrador de la empresa',
    );
  });

  it('un UUID ajeno en mayúsculas sí funciona (se normaliza) y reactivar deja los roles que se recuperan', async () => {
    // Con «Baja G6»: MIE es quien lee el estado en todas las pruebas y no se puede desactivar.
    const baja = await persona('Baja G6');
    const mayus = baja.usuarioId.toUpperCase();
    const compras = await rolId('Compras');
    const asigna = await llamar(ADM1, 'POST', `/v1/personas/${mayus}/roles`, {
      cuerpo: { rolId: compras },
    });
    expect(asigna.statusCode, asigna.body).toBe(201);
    const d = await llamar(ADM1, 'PATCH', `/v1/personas/${mayus}`, { cuerpo: { activa: false } });
    expect(d.statusCode).toBe(200);
    expect((await cambios())[0]).toMatchObject({
      resultado: 'Membresía desactivada',
      datos: { despues: { activa: false } },
    });
    const a = await llamar(ADM1, 'PATCH', `/v1/personas/${mayus}`, { cuerpo: { activa: true } });
    expect(a.statusCode).toBe(200);
    const ultima = (await cambios())[0];
    expect(ultima?.resultado).toBe('Membresía activada');
    expect(ultima?.datos.despues).toMatchObject({ activa: true });
    expect((ultima?.datos.despues as { roles: string[] }).roles).toEqual(['Compras']);
  });
});

describe('matriz de autoridad', () => {
  const tramo = (desde: number, hasta: number | null, rol: string) => ({ desde, hasta, rol });

  async function filas() {
    return comoAdmin(async (c) => {
      const r = await c.query<{ total: string; abiertas: string; cerradasHoy: string }>(
        `SELECT count(*)::text AS total,
                count(*) FILTER (WHERE vigente_hasta IS NULL)::text AS abiertas,
                count(*) FILTER (WHERE vigente_hasta = $2::date)::text AS "cerradasHoy"
           FROM regla_autoridad WHERE empresa_id = $1 AND familia = 'costo'`,
        [empresa, hoy],
      );
      const f = r.rows[0];
      return {
        total: Number(f?.total),
        abiertas: Number(f?.abiertas),
        cerradasHoy: Number(f?.cerradasHoy),
      };
    });
  }

  it('GET /v1/matriz devuelve lo vigente hoy, por familia y desde', async () => {
    const r = await llamar(MIE, 'GET', '/v1/matriz');
    expect(r.statusCode).toBe(200);
    const t = r.json<
      {
        familia: string;
        desde: number;
        hasta: number | null;
        rol: string;
        vigenteDesde: string;
      }[]
    >();
    expect(t.filter((x) => x.familia === 'costo').map((x) => [x.desde, x.hasta, x.rol])).toEqual([
      [0, 5000, 'Jefe de área'],
      [5000, 50000, 'Gerente financiero'],
      [50000, null, 'Gerente general'],
    ]);
    expect(t.filter((x) => x.familia === 'ingreso')).toHaveLength(2);
  });

  it('un tramo superpuesto da 422 con un error por par, sin cambiar nada ni dejar acción', async () => {
    const antes = await filas();
    const acciones = await totalCambios();
    const r = await llamar(ADM1, 'PUT', '/v1/matriz/costo', {
      cuerpo: {
        tramos: [tramo(0, 5000, 'Jefe de área'), tramo(4000, 10000.5, 'Gerente financiero')],
      },
    });
    expect(r.statusCode).toBe(422);
    expect(r.json<{ errores: string[] }>().errores).toEqual([
      'El tramo de Bs 0.00 a 5000.00 se superpone con el de Bs 4000.00 a 10000.50',
    ]);
    expect(await filas()).toEqual(antes);
    expect(await totalCambios()).toBe(acciones);
  });

  it('un rol inexistente, un tramo inválido y una familia desconocida dan error', async () => {
    const rol = await llamar(ADM1, 'PUT', '/v1/matriz/costo', {
      cuerpo: { tramos: [tramo(0, null, 'Rol fantasma')] },
    });
    expect(rol.statusCode).toBe(422);
    expect(rol.json<{ detail: string }>().detail).toBe(
      'El rol «Rol fantasma» no existe en la empresa',
    );
    const hasta = await llamar(ADM1, 'PUT', '/v1/matriz/costo', {
      cuerpo: { tramos: [tramo(10, 10, 'Jefe de área')] },
    });
    expect(hasta.statusCode).toBe(422);
    const decimales = await llamar(ADM1, 'PUT', '/v1/matriz/costo', {
      cuerpo: { tramos: [tramo(0.001, null, 'Jefe de área')] },
    });
    expect(decimales.statusCode).toBe(422);
    const vacio = await llamar(ADM1, 'PUT', '/v1/matriz/costo', { cuerpo: { tramos: [] } });
    expect(vacio.statusCode).toBe(422);
    const familia = await llamar(ADM1, 'PUT', '/v1/matriz/otra', {
      cuerpo: { tramos: [tramo(0, null, 'Jefe de área')] },
    });
    expect(familia.statusCode).toBe(404);
  });

  it('un vacío da 200 con aviso; PUT repetido cierra los anteriores con vigente_hasta de hoy y no borra nada', async () => {
    const inicial = await filas();
    expect(inicial.abiertas).toBe(3);
    const acciones = await totalCambios();

    const a = await llamar(ADM1, 'PUT', '/v1/matriz/costo', {
      cuerpo: { tramos: [tramo(0, 1000, 'Jefe de área'), tramo(2000, null, 'Gerente general')] },
    });
    expect(a.statusCode).toBe(200);
    expect(a.json<{ avisos: string[]; tramos: { desde: number }[] }>().avisos).toEqual([
      'Entre Bs 1000.00 y Bs 2000.00 no hay regla: las instancias de ese importe se bloquearán hasta que exista (decisión 8).',
    ]);
    expect(a.json<{ tramos: unknown[] }>().tramos).toHaveLength(2);
    const trasA = await filas();
    expect(trasA.total).toBe(inicial.total + 2);
    expect(trasA.abiertas).toBe(2);
    expect(trasA.cerradasHoy).toBeGreaterThanOrEqual(3);

    const b = await llamar(ADM1, 'PUT', '/v1/matriz/costo', {
      cuerpo: { tramos: [tramo(0, 5000, 'Jefe de área'), tramo(5000, null, 'Gerente financiero')] },
    });
    expect(b.statusCode).toBe(200);
    expect(b.json<{ avisos: string[] }>().avisos).toEqual([]);
    const trasB = await filas();
    expect(trasB.total).toBe(trasA.total + 2);
    expect(trasB.abiertas).toBe(2);
    expect(trasB.cerradasHoy).toBeGreaterThanOrEqual(trasA.total);

    // Una acción de cambio por PUT aceptado, con la matriz de antes y de después.
    const lista = await cambios();
    expect(await totalCambios()).toBe(acciones + 2);
    expect(lista[0]).toMatchObject({
      objeto: 'regla_autoridad',
      resultado: 'Matriz de autoridad cambiada',
      datos: { id: 'costo' },
    });
    expect(lista[0]?.datos.despues).toHaveLength(2);
    expect(lista[0]?.datos.antes).toHaveLength(2);
    expect(lista[1]?.datos.antes).toHaveLength(3);
    // Los ingresos no se tocaron y GET devuelve solo lo vigente.
    const g = await llamar(MIE, 'GET', '/v1/matriz');
    const vigentes =
      g.json<{ familia: string; desde: number; hasta: number | null; rol: string }[]>();
    expect(
      vigentes.filter((x) => x.familia === 'costo').map((x) => [x.desde, x.hasta, x.rol]),
    ).toEqual([
      [0, 5000, 'Jefe de área'],
      [5000, null, 'Gerente financiero'],
    ]);
    expect(vigentes.filter((x) => x.familia === 'ingreso')).toHaveLength(2);
  });

  it('el disparador de la base rechaza un tramo superpuesto aunque se escriba sin la API', async () => {
    await expect(
      comoAdmin((c) =>
        c.query(
          `INSERT INTO regla_autoridad (empresa_id, familia, desde, hasta, rol_id, vigente_desde)
           SELECT $1, 'costo', 100, 200, id, $2::date FROM rol WHERE empresa_id = $1 AND nombre = 'Jefe de área'`,
          [empresa, hoy],
        ),
      ),
    ).rejects.toThrow(/se superpone/);
  });
});

describe('versiones de un flujo', () => {
  const COMPRAS = PLANTILLAS_BO.find((p) => p.nombre === 'Compras a pago');
  if (COMPRAS === undefined) throw new Error('falta la plantilla Compras a pago');
  const PASOS = COMPRAS.pasos.map(pasoAContrato);

  async function flujoCompras(): Promise<string> {
    const r = await llamar(ADM1, 'GET', '/v1/flujos');
    const f = r.json<{ id: string; nombre: string }[]>().find((x) => x.nombre === 'Compras a pago');
    if (f === undefined) throw new Error('falta el flujo Compras a pago');
    return f.id;
  }

  it('la versión 1 detallada es idéntica a lo publicado y la lista trae a quien publicó', async () => {
    const id = await flujoCompras();
    const lista = await llamar(MIE, 'GET', `/v1/flujos/${id}/versiones`);
    expect(lista.statusCode).toBe(200);
    const v = lista.json<{ version: number; publicadaEn: string; publicadaPor: string | null }[]>();
    expect(v.map((x) => x.version)).toEqual([1]);
    expect(Number.isNaN(Date.parse(v[0]?.publicadaEn ?? ''))).toBe(false);
    const d = await llamar(MIE, 'GET', `/v1/flujos/${id}/versiones/1`);
    expect(d.statusCode).toBe(200);
    expect(d.json<{ version: number; pasos: unknown[] }>().version).toBe(1);
    expect(d.json<{ pasos: unknown[] }>().pasos).toEqual(PASOS);
    expect((await llamar(MIE, 'GET', `/v1/flujos/${id}/versiones/9`)).statusCode).toBe(404);
    expect((await llamar(MIE, 'GET', `/v1/flujos/${id}/versiones/cero`)).statusCode).toBe(404);
    expect((await llamar(MIE, 'GET', '/v1/flujos/no-es-uuid/versiones')).statusCode).toBe(404);
    expect((await llamar(MIE, 'GET', `/v1/flujos/${empresa}/versiones`)).statusCode).toBe(404);
  });

  it('publicar deja una acción con la huella del diseño, que se puede recalcular desde el detalle', async () => {
    const id = await flujoCompras();
    const antes = await totalCambios();
    const p = await llamar(ADM1, 'POST', `/v1/flujos/${id}/versiones`, {
      cuerpo: { pasos: PASOS },
    });
    expect(p.statusCode).toBe(201);
    expect(p.json<{ version: number }>().version).toBe(2);
    const lista = await cambios();
    expect(await totalCambios()).toBe(antes + 1);
    expect(lista[0]).toMatchObject({ objeto: 'flujo_version', resultado: 'Versión 2 publicada' });
    const detalle = await llamar(MIE, 'GET', `/v1/flujos/${id}/versiones/2`);
    const pasos = detalle.json<{ pasos: unknown[] }>().pasos;
    expect(lista[0]?.datos.despues).toMatchObject({
      flujoId: id,
      version: 2,
      huellaDiseno: huellaDe(pasos),
    });
    const versiones = await llamar(MIE, 'GET', `/v1/flujos/${id}/versiones`);
    const v2 = versiones
      .json<{ version: number; publicadaPor: string | null }[]>()
      .find((x) => x.version === 2);
    expect(v2?.publicadaPor).toBe('Adm Uno G6');
  });

  it('crear un flujo deja una acción; una publicación rechazada (422) no deja ninguna', async () => {
    const antes = await totalCambios();
    const c = await llamar(ADM1, 'POST', '/v1/flujos', {
      cuerpo: { nombre: 'Flujo de gobernanza', familia: 'costo', tratamientoFiscal: 'iva' },
    });
    expect(c.statusCode).toBe(201);
    expect((await cambios())[0]).toMatchObject({ objeto: 'flujo', resultado: 'Flujo creado' });
    const id = c.json<{ id: string }>().id;
    const mala = await llamar(ADM1, 'POST', `/v1/flujos/${id}/versiones`, {
      cuerpo: {
        pasos: [
          { nombre: 'Solo manual', tipo: 'manual', rol: 'Rol fantasma' },
          { nombre: 'Otro', tipo: 'manual' },
        ],
      },
    });
    expect(mala.statusCode).toBe(422);
    expect(await totalCambios()).toBe(antes + 1);
  });
});

describe('parámetros', () => {
  it('fijar y retirar un parámetro dejan acciones; un valor rechazado (422) no deja ninguna', async () => {
    const antes = await totalCambios();
    const rechazado = await llamar(ADM1, 'PUT', '/v1/parametros/umbral_bancarizacion', {
      cuerpo: { valor: 80000 },
    });
    expect(rechazado.statusCode).toBe(422);
    expect(await totalCambios()).toBe(antes);
    const ok = await llamar(ADM1, 'PUT', '/v1/parametros/umbral_bancarizacion', {
      cuerpo: { valor: 20000 },
    });
    expect(ok.statusCode).toBe(200);
    expect((await cambios())[0]).toMatchObject({
      objeto: 'parametro_empresa',
      resultado: 'Parámetro fijado',
      datos: { id: 'umbral_bancarizacion', despues: { valor: 20000 } },
    });
    const quita = await llamar(ADM1, 'DELETE', '/v1/parametros/umbral_bancarizacion');
    expect(quita.statusCode).toBe(204);
    expect((await cambios())[0]).toMatchObject({ resultado: 'Parámetro retirado' });
    const n = await totalCambios();
    expect((await llamar(ADM1, 'DELETE', '/v1/parametros/umbral_bancarizacion')).statusCode).toBe(
      204,
    );
    expect(await totalCambios()).toBe(n);
  });
});

describe('cadena mixta y cambios', () => {
  it('con instancias y cambios en la misma cadena, verificar_cadena sigue íntegra', async () => {
    const lista = await llamar(MIE, 'GET', '/v1/flujos');
    const compras = lista
      .json<{ id: string; nombre: string }[]>()
      .find((x) => x.nombre === 'Compras a pago');
    const i = await llamar(MIE, 'POST', '/v1/instancias', {
      cuerpo: {
        flujoId: compras?.id,
        descripcion: 'Compra de insumos de oficina',
        contraparte: 'Proveedor de prueba S.R.L.',
        importe: 800,
        documentoNumero: 'F-0001',
        medioPago: 'transferencia',
        conFactura: true,
        tipoCompra: 'bien',
        contraparteVerificada: true,
        dentroPresupuesto: true,
      },
    });
    expect(i.statusCode, i.body).toBe(201);
    const rol = await rolId('Auditoría interna');
    const baja = await persona('Baja G6');
    const a = await llamar(ADM1, 'POST', `/v1/personas/${baja.usuarioId}/roles`, {
      cuerpo: { rolId: rol },
    });
    expect(a.statusCode).toBe(201);
    const estado = await integridad();
    expect(estado).toMatchObject({ integra: true, primeraAlterada: null });
    expect(estado.acciones).toBeGreaterThan(10);
    // Hay acciones con y sin instancia en la misma cadena.
    const mezcla = await comoAdmin((c) =>
      c.query<{ con: string; sin: string }>(
        `SELECT count(*) FILTER (WHERE instancia_id IS NOT NULL)::text AS con,
                count(*) FILTER (WHERE instancia_id IS NULL)::text AS sin
           FROM accion WHERE empresa_id = $1`,
        [empresa],
      ),
    );
    expect(Number(mezcla.rows[0]?.con)).toBeGreaterThan(0);
    expect(Number(mezcla.rows[0]?.sin)).toBeGreaterThan(0);
  });

  it('los guiones de alta dejan «Alta por guion» con actor sistema, una sola vez aunque se repitan', async () => {
    const filas = await comoAdmin((c) =>
      c.query<{
        resultado: string;
        usuario_id: string | null;
        actor_tipo: string;
        instancia_id: string | null;
        n: string;
      }>(
        `SELECT resultado, usuario_id, actor_tipo, instancia_id, count(*)::text AS n
           FROM accion WHERE empresa_id = $1 AND paso_nombre = 'Alta por guion'
          GROUP BY resultado, usuario_id, actor_tipo, instancia_id ORDER BY resultado`,
        [empresa],
      ),
    );
    expect(filas.rows.map((f) => f.resultado)).toEqual([
      'Empresa dada de alta',
      'Matriz de autoridad cambiada',
      'Membresía activada',
      'Rol asignado',
    ]);
    for (const f of filas.rows) {
      expect(f.actor_tipo).toBe('sistema');
      expect(f.usuario_id).toBeNull();
      expect(f.instancia_id).toBeNull();
    }
    // Cuatro personas invitadas: cuatro membresías; tres con roles. Cada guion se corrió dos veces.
    expect(filas.rows.map((f) => Number(f.n))).toEqual([1, 1, 4, 3]);
    const c = (await cambios()).filter((x) => x.actor === 'Sistema');
    expect(c.map((x) => x.resultado)).toContain('Empresa dada de alta');
  });

  it('GET /v1/cambios pagina de la más reciente a la más antigua con un cursor', async () => {
    const todo = await cambios();
    expect(todo.length).toBeGreaterThan(5);
    const secuencias = todo.map((x) => x.secuencia);
    expect([...secuencias].sort((a, b) => b - a)).toEqual(secuencias);
    const p1 = await llamar(MIE, 'GET', '/v1/cambios?limite=3');
    const pagina1 = p1.json<{ elementos: Cambio[]; siguienteCursor: string | null }>();
    expect(pagina1.elementos.map((x) => x.secuencia)).toEqual(secuencias.slice(0, 3));
    expect(pagina1.siguienteCursor).toBe(String(secuencias[2]));
    const p2 = await llamar(MIE, 'GET', `/v1/cambios?limite=3&cursor=${pagina1.siguienteCursor}`);
    expect(p2.json<{ elementos: Cambio[] }>().elementos.map((x) => x.secuencia)).toEqual(
      secuencias.slice(3, 6),
    );
    const ultima = await llamar(MIE, 'GET', `/v1/cambios?limite=50&cursor=${secuencias.at(-1)}`);
    expect(ultima.json()).toEqual({ elementos: [], siguienteCursor: null });
    const total = await llamar(MIE, 'GET', '/v1/cambios?limite=50');
    expect(total.json<{ siguienteCursor: string | null }>().siguienteCursor).toBeNull();
    expect((await llamar(MIE, 'GET', '/v1/cambios?limite=0')).statusCode).toBe(422);
    expect((await llamar(MIE, 'GET', '/v1/cambios?limite=51')).statusCode).toBe(422);
    expect((await llamar(MIE, 'GET', '/v1/cambios?cursor=abc')).statusCode).toBe(422);
  });

  it('los cambios de una empresa no aparecen en otra', async () => {
    const r = await app.inject({
      method: 'GET',
      url: '/v1/cambios',
      headers: {
        authorization: `Bearer ${await emisor.firmar({ sub: 'sub-a' })}`,
        'x-empresa-id': EMPRESA_1,
      },
    });
    expect(r.statusCode).toBe(200);
    expect(r.json<{ elementos: unknown[] }>().elementos).toEqual([]);
  });
});

describe('concurrencia', () => {
  it('dos PUT de matriz válidos y simultáneos terminan los dos en 200, sin 422 ni 500', async () => {
    const cuerpo = { tramos: [{ desde: 0, hasta: null, rol: 'Gerente general' }] };
    const [a, b] = await Promise.all([
      llamar(ADM1, 'PUT', '/v1/matriz/ingreso', { cuerpo }),
      llamar(ADM2, 'PUT', '/v1/matriz/ingreso', { cuerpo }),
    ]);
    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    const g = await llamar(MIE, 'GET', '/v1/matriz');
    expect(g.json<{ familia: string }[]>().filter((x) => x.familia === 'ingreso')).toHaveLength(1);
  });
});

describe('último administrador', () => {
  // Cada prueba deja el estado como lo encontró, gane quien gane: la carrera se repite con las dos
  // órdenes de llegada y se verifica por SQL, no con la persona que pudo quedar fuera.
  beforeEach(restaurarAdministradores);
  afterEach(restaurarAdministradores);

  it('dos administradores que se desactivan a la vez: ninguno da 500 y la empresa conserva uno', async () => {
    const uno = await persona('Adm Uno G6');
    const dos = await persona('Adm Dos G6');
    const resultados = new Set<string>();
    for (let i = 0; i < 4; i++) {
      const desactivarDos = () =>
        llamar(ADM1, 'PATCH', `/v1/personas/${dos.usuarioId}`, { cuerpo: { activa: false } });
      const desactivarUno = () =>
        llamar(ADM2, 'PATCH', `/v1/personas/${uno.usuarioId}`, { cuerpo: { activa: false } });
      // Se alterna cuál sale primero para cubrir las dos órdenes.
      const [a, b] =
        i % 2 === 0
          ? await Promise.all([desactivarDos(), desactivarUno()])
          : (await Promise.all([desactivarUno(), desactivarDos()])).reverse();
      if (a === undefined || b === undefined) throw new Error('faltó una respuesta');
      // Uno gana (200); el otro puede recibir 403 (ya no es miembro), 409 (interbloqueo
      // revertido) o 422 (último administrador).
      for (const r of [a, b]) expect([200, 403, 409, 422], r.body).toContain(r.statusCode);
      expect([a.statusCode, b.statusCode], `${a.body} ${b.body}`).toContain(200);
      resultados.add([a.statusCode, b.statusCode].join('/'));
      expect((await administradoresVigentes()).length).toBeGreaterThanOrEqual(1);
      await restaurarAdministradores();
    }
    // Informativo para quien lea el registro: qué combinaciones se vieron.
    expect(resultados.size).toBeGreaterThanOrEqual(1);
    // Cada interbloqueo tarda ~1 s en detectarse (deadlock_timeout): margen amplio.
  }, 60_000);

  it('dos administradores que se retiran el rol a la vez: uno lo logra y la empresa conserva uno', async () => {
    const admin = await rolId('Administrador de la empresa');
    const uno = await persona('Adm Uno G6');
    const dos = await persona('Adm Dos G6');
    for (let i = 0; i < 4; i++) {
      const quitarDos = () =>
        llamar(ADM1, 'DELETE', `/v1/personas/${dos.usuarioId}/roles/${admin}`);
      const quitarUno = () =>
        llamar(ADM2, 'DELETE', `/v1/personas/${uno.usuarioId}/roles/${admin}`);
      const [a, b] =
        i % 2 === 0
          ? await Promise.all([quitarDos(), quitarUno()])
          : (await Promise.all([quitarUno(), quitarDos()])).reverse();
      if (a === undefined || b === undefined) throw new Error('faltó una respuesta');
      const estados = [a.statusCode, b.statusCode].sort();
      expect(estados[0], `${a.body} ${b.body}`).toBe(204);
      expect([403, 409, 422], `${a.body} ${b.body}`).toContain(estados[1]);
      expect(await administradoresVigentes()).toHaveLength(1);
      const perdedor = a.statusCode === 204 ? b : a;
      if (perdedor.statusCode === 422) {
        expect(perdedor.json<{ detail: string }>().detail).toBe(
          'La empresa debe conservar al menos una persona con el rol «Administrador de la empresa».',
        );
      }
      await restaurarAdministradores();
    }
  }, 60_000);
});
