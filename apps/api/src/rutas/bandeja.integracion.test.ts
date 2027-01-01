// Bandeja (GET /v1/instancias) y cupos de tasa del bloque 20 de punta a punta contra el PostgreSQL
// real (db/pruebas/probar_api_transaccion.sh), con LOS LÍMITES ACTIVOS (el resto de las pruebas de
// integración los apaga para no compartir cupos). Se corre con `pnpm pruebas:integracion`.
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { construirApp } from '../app.js';
import { crearBaseDatos } from '../base-datos.js';
import { cargarConfiguracion } from '../config.js';
import { crearVerificador } from '../identidad.js';
import { PROYECTO_PRUEBA, crearEmisorPrueba } from '../prueba/ayuda-identidad.js';

const EMPRESA_1 = '11111111-1111-1111-1111-111111111111';
const EMPRESA_2 = '22222222-2222-2222-2222-222222222222';
const EMPRESA_6 = 'c6c6c6c6-c6c6-c6c6-c6c6-c6c6c6c6c6c6'; // propia: sus páginas y totales no se mezclan con los de otras pruebas
const SOL = 'sub-b20-sol'; // solicitante; también «Gerente financiero», pero no puede decidir lo suyo
const GINA = 'sub-b20-gina'; // Gerente financiero
const GAEL = 'sub-b20-gael'; // Gerente general
const OTTO = 'sub-b20-otto'; // «Tesorería»: paga (quien solicita o aprueba no puede)
const PIA = 'sub-b20-pia'; // «Gerente financiero» y «Tesorería»: si aprueba, no paga
const BETO = 'sub-b'; // miembro solo de la Empresa Dos
const EVA = 'sub-e'; // persona activa sin membresías
const ANA_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const SOL_ID = 'a6a1a6a1-a6a1-a6a1-a6a1-a6a1a6a1a6a1';
const SHA = 'a'.repeat(64);

const config = cargarConfiguracion({
  ...process.env,
  IDP_PROYECTO: PROYECTO_PRUEBA,
  APP_ENV: 'test',
  PGSSLMODE: 'disable',
  LIMITES_TASA: 'activo',
});
const base = crearBaseDatos(config);
const emisor = await crearEmisorPrueba();
let app: FastifyInstance;
let flujoCompras = '';

/** Siembra la Empresa Seis con la conexión del superusuario, como la Empresa Cuatro de la prueba de ejecución. */
async function sembrarEmpresa(): Promise<void> {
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
    await c.query('BEGIN');
    await c.query("INSERT INTO empresa(id,razon_social,nit) VALUES ($1,'Empresa Seis','6006')", [
      EMPRESA_6,
    ]);
    await c.query('SELECT empresa_copiar_plantillas($1)', [EMPRESA_6]);
    await c.query(
      `INSERT INTO usuario(id,sub_idp,nombre,activo) VALUES
         ('a6a1a6a1-a6a1-a6a1-a6a1-a6a1a6a1a6a1','sub-b20-sol','Sol',true),
         ('a6a2a6a2-a6a2-a6a2-a6a2-a6a2a6a2a6a2','sub-b20-gina','Gina',true),
         ('a6a3a6a3-a6a3-a6a3-a6a3-a6a3a6a3a6a3','sub-b20-gael','Gael',true),
         ('a6a4a6a4-a6a4-a6a4-a6a4-a6a4a6a4a6a4','sub-b20-otto','Otto',true),
         ('a6a5a6a5-a6a5-a6a5-a6a5-a6a5a6a5a6a5','sub-b20-pia','Pia',true)`,
    );
    await c.query(
      `INSERT INTO membresia(empresa_id,usuario_id,activa)
         SELECT $1, id, true FROM usuario WHERE sub_idp LIKE 'sub-b20-%'`,
      [EMPRESA_6],
    );
    await c.query(
      `INSERT INTO usuario_rol(empresa_id,usuario_id,rol_id,desde)
         SELECT $1, u.id, r.id, '2020-01-01'
           FROM (VALUES ('sub-b20-sol','Solicitante'),('sub-b20-sol','Compras'),('sub-b20-sol','Almacén'),
                        ('sub-b20-sol','Contabilidad'),('sub-b20-sol','Tesorería'),
                        ('sub-b20-sol','Gerente financiero'),('sub-b20-gina','Gerente financiero'),
                        ('sub-b20-gael','Gerente general'),('sub-b20-otto','Compras'),
                        ('sub-b20-otto','Tesorería'),('sub-b20-pia','Gerente financiero'),
                        ('sub-b20-pia','Tesorería')) AS x(sub, rol)
           JOIN usuario u ON u.sub_idp = x.sub
           JOIN rol r ON r.nombre = x.rol AND r.empresa_id = $1`,
      [EMPRESA_6],
    );
    await c.query(
      `INSERT INTO regla_autoridad(empresa_id,familia,desde,hasta,rol_id,vigente_desde)
         SELECT $1, x.familia::familia_flujo, x.desde, x.hasta, r.id, '2020-01-01'
           FROM (VALUES ('costo',0,5000,'Jefe de área'),('costo',5000,50000,'Gerente financiero'),
                        ('costo',50000,NULL,'Gerente general'),('ingreso',0,20000,'Jefe de área'),
                        ('ingreso',20000,NULL,'Gerente financiero')) AS x(familia, desde, hasta, rol)
           JOIN rol r ON r.nombre = x.rol AND r.empresa_id = $1`,
      [EMPRESA_6],
    );
    await c.query('COMMIT');
  } catch (error) {
    await c.query('ROLLBACK');
    throw error;
  } finally {
    await c.end();
  }
}

beforeAll(async () => {
  await sembrarEmpresa();
  app = construirApp({
    config,
    baseDatos: base,
    verificador: crearVerificador({ proyecto: PROYECTO_PRUEBA, jwks: emisor.jwks }),
    nivelRegistro: 'silent',
  });
  const r = await llamar(SOL, 'GET', '/v1/flujos');
  const f = (r.json() as { id: string; nombre: string }[]).find(
    (x) => x.nombre === 'Compras a pago',
  );
  if (f === undefined) throw new Error('falta el flujo Compras a pago en la Empresa Seis');
  flujoCompras = f.id;
});
afterAll(async () => {
  await app.close();
});

async function llamar(
  sub: string,
  metodo: 'GET' | 'POST',
  url: string,
  o: { cuerpo?: unknown; empresa?: string; totp?: boolean } = {},
) {
  const firebase = {
    identities: {},
    sign_in_provider: 'password',
    ...(o.totp === true ? { sign_in_second_factor: 'totp' } : {}),
  };
  const token = await emisor.firmar({ sub, firebase });
  return app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${token}`, 'x-empresa-id': o.empresa ?? EMPRESA_6 },
    ...(o.cuerpo === undefined ? {} : { payload: o.cuerpo as object }),
  });
}

interface Vista {
  id: string;
  estado: string;
  pasoActual: number;
  pendiente: { tipo: 'manual' | 'decision'; rolExigido: string | null } | null;
}

interface Elemento {
  id: string;
  codigo: string;
  flujoId: string;
  flujo: string;
  version: number;
  estado: string;
  pasoActual: number;
  pasoNombre: string;
  descripcion: string;
  contraparte: string;
  importe: string;
  solicitante: string;
  esSolicitante: boolean;
  creadoEn: string;
  pendiente: { tipo: string; rolExigido: string | null; bloqueo: unknown } | null;
  meCorresponde: boolean;
}

interface Pagina {
  elementos: Elemento[];
  siguienteCursor: string | null;
  totales: { enCurso: number; bloqueadas: number; rechazadas: number; completadas: number };
}

async function pagina(sub: string, consulta: string, empresa = EMPRESA_6): Promise<Pagina> {
  const r = await llamar(sub, 'GET', `/v1/instancias${consulta}`, { empresa });
  expect(r.statusCode, r.body).toBe(200);
  return r.json<Pagina>();
}

/** Recorre todas las páginas de la consulta y devuelve los elementos en el orden recibido. */
async function recorrer(sub: string, consulta: string): Promise<Elemento[]> {
  const todos: Elemento[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < 200; i++) {
    const p: Pagina = await pagina(sub, `${consulta}${cursor === null ? '' : `&cursor=${cursor}`}`);
    todos.push(...p.elementos);
    cursor = p.siguienteCursor;
    if (cursor === null) return todos;
  }
  throw new Error('la bandeja no terminó en 200 páginas');
}

async function iniciar(extra: Record<string, unknown> = {}): Promise<Vista> {
  const r = await llamar(SOL, 'POST', '/v1/instancias', {
    cuerpo: {
      flujoId: flujoCompras,
      descripcion: 'Compra de la bandeja',
      contraparte: 'Proveedor de bandeja S.R.L.',
      importe: 18500,
      documentoNumero: 'F-0001',
      medioPago: 'transferencia',
      conFactura: true,
      tipoCompra: 'bien',
      contraparteVerificada: true,
      dentroPresupuesto: true,
      ...extra,
    },
  });
  expect(r.statusCode, r.body).toBe(201);
  return r.json<Vista>();
}

async function ver(id: string): Promise<Vista> {
  const r = await llamar(SOL, 'GET', `/v1/instancias/${id}`);
  expect(r.statusCode, r.body).toBe(200);
  return r.json<Vista>();
}

async function ejecutarManual(id: string, quien = SOL): Promise<void> {
  const r = await llamar(quien, 'POST', `/v1/instancias/${id}/acciones`, {
    cuerpo: {
      nota: 'Paso ejecutado',
      evidencias: [{ tipo: 'documento', nombre: 'a.pdf', sha256: SHA }],
    },
  });
  expect(r.statusCode, r.body).toBe(201);
}

async function decidir(id: string, quien: string): Promise<void> {
  const r = await llamar(quien, 'POST', `/v1/instancias/${id}/decisiones`, {
    cuerpo: { aprobar: true, fundamento: 'Decisión fundamentada en la prueba.' },
    totp: true,
  });
  expect(r.statusCode, r.body).toBe(201);
}

/** Avanza hasta que la instancia deja de estar en curso o llega al paso indicado. */
async function avanzar(id: string, pasoDecision?: number): Promise<Vista> {
  for (let vuelta = 0; vuelta < 30; vuelta++) {
    const v = await ver(id);
    if (v.estado !== 'en_curso') return v;
    if (pasoDecision !== undefined && v.pasoActual === pasoDecision) return v;
    if (v.pendiente === null) throw new Error('la instancia en curso no espera a nadie');
    if (v.pendiente.tipo === 'manual') {
      await ejecutarManual(id, v.pendiente.rolExigido === 'Tesorería' ? OTTO : SOL);
    } else {
      await decidir(id, v.pendiente.rolExigido === 'Gerente general' ? GAEL : GINA);
    }
  }
  throw new Error('la instancia no terminó en 30 vueltas');
}

const claveOrden = (e: Elemento): string => `${e.creadoEn}|${e.id}`;

// Instancias de la prueba, todas de Sol en la Empresa Seis.
let A = ''; // paso 1 manual (rol Solicitante)
let B = ''; // esperando una decisión
let C = ''; // bloqueada
let D = ''; // completada
let rolDeB = '';

beforeAll(async () => {
  A = (await iniciar()).id;
  const b = await iniciar();
  await ejecutarManual(b.id);
  B = b.id;
  const vb = await ver(B);
  expect(vb.pendiente?.tipo).toBe('decision');
  rolDeB = vb.pendiente?.rolExigido ?? '';
  // 61.200 Bs en efectivo: se aprueba y se bloquea en la regla de bancarización.
  C = (await iniciar({ importe: 61200, medioPago: 'efectivo' })).id;
  expect((await avanzar(C)).estado).toBe('bloqueada');
  D = (await iniciar()).id;
  expect((await avanzar(D)).estado).toBe('completada');
});

describe('GET /v1/instancias: pendientes', () => {
  it('el solicitante ve lo suyo: el paso manual de su rol y la instancia bloqueada que solicitó, no su propia decisión', async () => {
    const lista = await recorrer(SOL, '?vista=pendientes&limite=50');
    const ids = lista.map((e) => e.id);
    expect(ids).toContain(A);
    expect(ids).toContain(C);
    expect(ids).not.toContain(B); // es el solicitante: no decide lo suyo
    expect(ids).not.toContain(D); // completada
    expect(lista.every((e) => e.meCorresponde)).toBe(true);
    const a = lista.find((e) => e.id === A);
    expect(a).toMatchObject({
      estado: 'en_curso',
      pasoActual: 1,
      pasoNombre: 'Solicitud de compra',
      flujo: 'Compras a pago',
      version: 1,
      esSolicitante: true,
      importe: '18500.00',
      solicitante: 'Sol',
      descripcion: 'Compra de la bandeja',
      contraparte: 'Proveedor de bandeja S.R.L.',
      pendiente: { tipo: 'manual', rolExigido: 'Solicitante', bloqueo: null },
    });
    const c = lista.find((e) => e.id === C);
    expect(c).toMatchObject({ estado: 'bloqueada', pendiente: null, esSolicitante: true });
  });

  it('el aprobador ve la decisión que le toca y no lo que es de otros', async () => {
    const decisor = rolDeB === 'Gerente general' ? GAEL : GINA;
    const lista = await recorrer(decisor, '?vista=pendientes&limite=50');
    const ids = lista.map((e) => e.id);
    expect(ids).toContain(B);
    expect(ids).not.toContain(A); // paso manual del rol Solicitante, que no tiene
    expect(ids).not.toContain(C); // bloqueada: la retoma quien la solicitó
    expect(ids).not.toContain(D);
    const b = lista.find((e) => e.id === B);
    expect(b).toMatchObject({
      meCorresponde: true,
      esSolicitante: false,
      pendiente: { tipo: 'decision', rolExigido: rolDeB, bloqueo: null },
    });
  });

  it('va de la más antigua a la más reciente, sin repetidos, también con límite 1 y muchas filas ajenas', async () => {
    const lista = await recorrer(GINA, '?vista=pendientes&limite=1');
    const claves = lista.map(claveOrden);
    expect(new Set(claves).size).toBe(claves.length);
    expect(claves).toEqual([...claves].sort());
    const todas = await recorrer(SOL, '?vista=pendientes&limite=7');
    const orden = todas.map((e) => e.id);
    expect(orden.indexOf(A)).toBeGreaterThanOrEqual(0);
    expect(orden.indexOf(A)).toBeLessThan(orden.indexOf(C)); // A se creó antes que C
  });
});

describe('GET /v1/instancias: segregación de funciones en el pago', () => {
  it('quien aprobó una decisión o solicitó no tiene el pago pendiente; otra persona de Tesorería sí', async () => {
    const id = (await iniciar()).id;
    let v = await ver(id);
    // Avanza hasta el pago: Pia decide y Sol ejecuta los pasos manuales previos.
    for (let vuelta = 0; vuelta < 30; vuelta++) {
      if (v.pendiente?.tipo === 'manual' && v.pendiente.rolExigido === 'Tesorería') break;
      if (v.pendiente === null) throw new Error('la instancia no llegó al pago');
      if (v.pendiente.tipo === 'manual') await ejecutarManual(id);
      else await decidir(id, PIA);
      v = await ver(id);
    }
    expect(v.pendiente).toMatchObject({ tipo: 'manual', rolExigido: 'Tesorería' });
    for (const quien of [PIA, SOL]) {
      const ids = (await recorrer(quien, '?vista=pendientes&limite=50')).map((e) => e.id);
      expect(ids, quien).not.toContain(id);
      const todas = await recorrer(quien, '?vista=todas&limite=50');
      expect(
        todas.find((e) => e.id === id),
        quien,
      ).toMatchObject({ meCorresponde: false });
    }
    const deOtto = await recorrer(OTTO, '?vista=pendientes&limite=50');
    expect(deOtto.find((e) => e.id === id)).toMatchObject({ meCorresponde: true });
  });
});

describe('GET /v1/instancias: todas, cursor y totales', () => {
  it('todos los miembros ven todas las instancias (D-e4 a), aunque no les correspondan', async () => {
    const lista = await recorrer(GINA, '?vista=todas&limite=50');
    const ids = lista.map((e) => e.id);
    for (const id of [A, B, C, D]) expect(ids).toContain(id);
    expect(lista.find((e) => e.id === A)).toMatchObject({
      meCorresponde: false,
      esSolicitante: false,
    });
    expect(lista.find((e) => e.id === D)).toMatchObject({ estado: 'completada', pendiente: null });
  });

  it('va de la más reciente a la más antigua y el cursor es estable aunque lleguen instancias nuevas', async () => {
    const primera = await pagina(GINA, '?vista=todas&limite=2');
    expect(primera.elementos).toHaveLength(2);
    expect(primera.siguienteCursor).not.toBeNull();
    // Llega una instancia nueva entre una página y la siguiente.
    const nueva = (await iniciar()).id;
    const resto: Elemento[] = [];
    let cursor = primera.siguienteCursor;
    while (cursor !== null) {
      const p = await pagina(GINA, `?vista=todas&limite=2&cursor=${cursor}`);
      resto.push(...p.elementos);
      cursor = p.siguienteCursor;
    }
    const todos = [...primera.elementos, ...resto];
    const claves = todos.map(claveOrden);
    expect(new Set(claves).size).toBe(claves.length); // sin repetidos
    expect(claves).toEqual([...claves].sort().reverse()); // descendente estricto
    expect(todos.map((e) => e.id)).not.toContain(nueva); // lo nuevo no desplaza las páginas
    expect(todos.map((e) => e.id)).toEqual(expect.arrayContaining([A, B, C, D]));
    // Con otra consulta fresca, sí aparece y encabeza la lista.
    const fresca = await pagina(GINA, '?vista=todas&limite=1');
    expect(fresca.elementos[0]?.id).toBe(nueva);
  });

  it('el filtro por estado solo vale con todas', async () => {
    const bloqueadas = await recorrer(GINA, '?vista=todas&estado=bloqueada&limite=50');
    expect(bloqueadas.length).toBeGreaterThan(0);
    expect(bloqueadas.every((e) => e.estado === 'bloqueada')).toBe(true);
    expect(bloqueadas.map((e) => e.id)).toContain(C);
    const completadas = await pagina(GINA, '?vista=todas&estado=completada&limite=50');
    expect(completadas.elementos.map((e) => e.id)).toContain(D);
    const r = await llamar(GINA, 'GET', '/v1/instancias?estado=completada');
    expect(r.statusCode).toBe(422);
  });

  it('un cursor inválido da 422', async () => {
    for (const cursor of ['xyz', Buffer.from('{"c":"ayer","i":"x"}').toString('base64url')]) {
      const r = await llamar(GINA, 'GET', `/v1/instancias?cursor=${cursor}`);
      expect(r.statusCode, cursor).toBe(422);
    }
  });

  it('totales cuenta todas las instancias de la empresa por estado', async () => {
    const p = await pagina(GINA, '?vista=todas&limite=1');
    const real = await base.enTransaccionDeEmpresa(EMPRESA_6, SOL_ID, async (c) => {
      const r = await c.query<{ estado: string; n: string }>(
        'SELECT estado, count(*)::text AS n FROM instancia GROUP BY estado',
      );
      const n = (e: string) => Number(r.rows.find((f) => f.estado === e)?.n ?? 0);
      return {
        enCurso: n('en_curso'),
        bloqueadas: n('bloqueada'),
        rechazadas: n('rechazada'),
        completadas: n('completada'),
      };
    });
    expect(p.totales).toEqual(real);
    expect(p.totales.enCurso).toBeGreaterThanOrEqual(2);
    expect(p.totales.bloqueadas).toBeGreaterThanOrEqual(1);
    expect(p.totales.completadas).toBeGreaterThanOrEqual(1);
  });

  it('otra empresa no aparece: una persona de la Empresa Dos no ve nada de la Empresa Seis y sin membresía es 403', async () => {
    // Beto no es miembro de la Empresa Seis: 403 aunque conozca su id.
    expect((await llamar(BETO, 'GET', '/v1/instancias?vista=todas')).statusCode).toBe(403);
    const deDos = await pagina(BETO, '?vista=todas&limite=50', EMPRESA_2);
    const ids = deDos.elementos.map((e) => e.id);
    for (const id of [A, B, C, D]) expect(ids).not.toContain(id);
    expect((await llamar(SOL, 'GET', '/v1/instancias', { empresa: EMPRESA_1 })).statusCode).toBe(
      403,
    );
  });
});

describe('límites de tasa contra la base', () => {
  it('por persona: la solicitud 301 en un minuto da 429 con Retry-After', async () => {
    // Eva no tiene membresías: solo GET /v1/empresas, que no usa la cabecera de empresa.
    const token = await emisor.firmar({ sub: EVA });
    let ultima = 0;
    let retry: string | undefined;
    for (let i = 1; i <= 301; i++) {
      const r = await app.inject({
        method: 'GET',
        url: '/v1/empresas',
        headers: { authorization: `Bearer ${token}` },
      });
      if (i < 301) expect(r.statusCode, `solicitud ${i}`).toBe(200);
      ultima = r.statusCode;
      retry = r.headers['retry-after'] as string | undefined;
    }
    expect(ultima).toBe(429);
    expect(Number(retry)).toBeGreaterThanOrEqual(1);
    expect(Number(retry)).toBeLessThanOrEqual(60);
  });

  it('decisiones: el cupo 21 en un minuto da 429 con Retry-After y no abre la transacción de negocio', async () => {
    // Beto manda decisiones a una instancia inexistente de la Empresa Dos: cada una llega a la ruta
    // (404) hasta agotar los 20 cupos de decisiones; las GET de lectura no cuentan como decisión.
    const falsa = '99999999-9999-9999-9999-999999999999';
    const intentar = () =>
      llamar(BETO, 'POST', `/v1/instancias/${falsa}/decisiones`, {
        cuerpo: { aprobar: true, fundamento: 'Decisión fundamentada en la prueba.' },
        totp: true,
        empresa: EMPRESA_2,
      });
    for (let i = 1; i <= 20; i++) {
      expect((await intentar()).statusCode, `decisión ${i}`).toBe(404);
    }
    const r21 = await intentar();
    expect(r21.statusCode).toBe(429);
    expect(Number(r21.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect(r21.json()).toMatchObject({ title: 'Demasiadas solicitudes', status: 429 });
    // Una lectura no es una decisión: sigue pasando mientras no se agote el cupo de la persona.
    const lectura = await llamar(BETO, 'GET', '/v1/instancias', { empresa: EMPRESA_2 });
    expect(lectura.statusCode).toBe(200);
  });

  it('una empresa ajena en X-Empresa-Id no consume el cupo de esa empresa', async () => {
    // Beto no es miembro de la Empresa Uno: 50 solicitudes con su cabecera dan 403 y no cuentan.
    for (let i = 0; i < 50; i++) {
      const r = await llamar(BETO, 'GET', '/v1/instancias', { empresa: EMPRESA_1 });
      expect(r.statusCode).toBe(403);
    }
    // Ana sí es miembro: con un límite de empresa de 3, admite tres y la cuarta es 429. Si las 50
    // de Beto hubieran contado, la primera ya superaría el límite.
    const consumir = () => base.consumirCupos(ANA_ID, EMPRESA_1, false, 1_000_000, 3, 1_000_000);
    expect([await consumir(), await consumir(), await consumir()]).toEqual([0, 0, 0]);
    const espera = await consumir();
    expect(espera).toBeGreaterThanOrEqual(1);
    expect(espera).toBeLessThanOrEqual(60);
    // Y la persona ajena tampoco gasta nada de la empresa con su identificador en la función.
    const ajena = await base.consumirCupos(
      'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      EMPRESA_1,
      false,
      1_000_000,
      3,
      1_000_000,
    );
    expect(ajena).toBe(0);
  });

  it('las rutas públicas no consumen cupos', async () => {
    for (const url of ['/', '/salud', '/version']) {
      expect((await app.inject({ method: 'GET', url })).statusCode).toBe(200);
    }
  });
});
