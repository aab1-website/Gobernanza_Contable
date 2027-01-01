// Ejecución de instancias de punta a punta contra el PostgreSQL real con el esquema, las semillas de
// Bolivia y la «Empresa Cuatro» (db/pruebas/probar_api_transaccion.sh): Compras a pago desde la
// solicitud hasta el registro, la segregación de funciones, el segundo factor, la corrección de una
// instancia bloqueada y la idempotencia. Se corre con `pnpm pruebas:integracion`.
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { construirApp } from '../app.js';
import { crearBaseDatos } from '../base-datos.js';
import { cargarConfiguracion } from '../config.js';
import { fechaHoyLaPaz } from '../fecha.js';
import { crearVerificador } from '../identidad.js';
import { PROYECTO_PRUEBA, crearEmisorPrueba } from '../prueba/ayuda-identidad.js';

const EMPRESA_1 = '11111111-1111-1111-1111-111111111111';
const EMPRESA_2 = '22222222-2222-2222-2222-222222222222';
const EMPRESA_4 = 'c4c4c4c4-c4c4-c4c4-c4c4-c4c4c4c4c4c4';
const SOL = 'sub-sol'; // solicitante; ejecuta los pasos manuales y también es «Gerente financiero»
const GINA = 'sub-gina'; // Gerente financiero
const GAEL = 'sub-gael'; // Gerente general
const OTTO = 'sub-otto'; // «Compras» y «Tesorería»: paga (quien solicita o aprueba no puede)
const ANA = 'sub-a'; // miembro de las empresas 1 y 2
const BETO = 'sub-b'; // miembro de la Empresa Dos
const SOL_ID = 'a1a1a1a1-a1a1-a1a1-a1a1-a1a1a1a1a1a1';
const SHA = 'a'.repeat(64);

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
let appProduccion: FastifyInstance;
let flujoCompras = '';

beforeAll(async () => {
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
  if (f === undefined) throw new Error('falta el flujo Compras a pago en la Empresa Cuatro');
  flujoCompras = f.id;
});
beforeAll(() => {
  // Igual que `app`, pero con el ambiente «production» (la conexión de prueba no usa TLS, por eso
  // no se carga la configuración con APP_ENV=production): exige parámetros con validación profesional.
  appProduccion = construirApp({
    config: { ...config, ambiente: 'production' },
    baseDatos: crearBaseDatos(config),
    verificador: crearVerificador({ proyecto: PROYECTO_PRUEBA, jwks: emisor.jwks }),
    nivelRegistro: 'silent',
  });
});
afterAll(async () => {
  await app.close();
  await appProduccion.close();
});

interface Opciones {
  cuerpo?: unknown;
  clave?: string;
  /** Con segundo factor TOTP en el token (solo las decisiones lo exigen). */
  totp?: boolean;
  empresa?: string;
  /** Aplicación con el ambiente «production». */
  produccion?: boolean;
}

async function llamar(sub: string, metodo: 'GET' | 'POST', url: string, o: Opciones = {}) {
  const firebase = {
    identities: {},
    sign_in_provider: 'password',
    ...(o.totp === true ? { sign_in_second_factor: 'totp' } : {}),
  };
  const token = await emisor.firmar({ sub, firebase });
  return (o.produccion === true ? appProduccion : app).inject({
    method: metodo,
    url,
    headers: {
      authorization: `Bearer ${token}`,
      'x-empresa-id': o.empresa ?? EMPRESA_4,
      ...(o.clave === undefined ? {} : { 'idempotency-key': o.clave }),
    },
    ...(o.cuerpo === undefined ? {} : { payload: o.cuerpo as object }),
  });
}

let contadorClaves = 0;
const clave = (): string => `clave-b12-${String(++contadorClaves).padStart(6, '0')}-prueba`;

function cuerpoCompra(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    flujoId: flujoCompras,
    descripcion: 'Compra de insumos de oficina',
    contraparte: 'Proveedor de prueba S.R.L.',
    importe: 18500,
    documentoNumero: 'F-0001',
    medioPago: 'transferencia',
    conFactura: true,
    tipoCompra: 'bien',
    contraparteVerificada: true,
    dentroPresupuesto: true,
    ...extra,
  };
}

interface VistaInstancia {
  id: string;
  datos: Record<string, unknown>;
  codigo: string;
  esSolicitante: boolean;
  estado: string;
  pasoActual: number;
  flujoId: string;
  version: number;
  pendiente: {
    tipo: 'manual' | 'decision';
    rolExigido: string | null;
    origen: string;
    bloqueo: { motivo: string; mensaje: string } | null;
  } | null;
}

async function iniciar(extra: Record<string, unknown> = {}): Promise<VistaInstancia> {
  const r = await llamar(SOL, 'POST', '/v1/instancias', { cuerpo: cuerpoCompra(extra) });
  expect(r.statusCode, r.body).toBe(201);
  return r.json<VistaInstancia>();
}

async function ver(id: string): Promise<VistaInstancia> {
  const r = await llamar(SOL, 'GET', `/v1/instancias/${id}`);
  expect(r.statusCode, r.body).toBe(200);
  return r.json<VistaInstancia>();
}

const evidencias = [{ tipo: 'documento', nombre: 'respaldo.pdf', sha256: SHA }];

async function ejecutarManual(id: string, quien = SOL) {
  return llamar(quien, 'POST', `/v1/instancias/${id}/acciones`, {
    cuerpo: { nota: 'Paso ejecutado', evidencias },
    clave: clave(),
  });
}

async function decidir(id: string, quien: string, aprobar = true, clavePropia = clave()) {
  return llamar(quien, 'POST', `/v1/instancias/${id}/decisiones`, {
    cuerpo: { aprobar, fundamento: 'Decisión fundamentada en la prueba.' },
    totp: true,
    clave: clavePropia,
  });
}

/** Avanza la instancia hasta que deja de estar en curso (o hasta el paso indicado). */
async function avanzarHasta(id: string, detenerEnPaso?: number): Promise<VistaInstancia> {
  for (let vuelta = 0; vuelta < 30; vuelta++) {
    const v = await ver(id);
    if (v.estado !== 'en_curso') return v;
    if (detenerEnPaso !== undefined && v.pasoActual === detenerEnPaso) return v;
    if (v.pendiente === null)
      throw new Error(`la instancia en curso no espera a nadie (paso ${v.pasoActual})`);
    if (v.pendiente.tipo === 'manual') {
      const r = await ejecutarManual(id, v.pendiente.rolExigido === 'Tesorería' ? OTTO : SOL);
      expect(r.statusCode, r.body).toBe(201);
    } else {
      const decisor = v.pendiente.rolExigido === 'Gerente general' ? GAEL : GINA;
      const r = await decidir(id, decisor);
      expect(r.statusCode, r.body).toBe(201);
    }
  }
  throw new Error('la instancia no terminó en 30 vueltas');
}

interface FilaAccion {
  secuencia: number;
  paso: string;
  actorTipo: string;
  resultado: string;
  fundamento?: string;
  huellaPrevia: string;
  huella: string;
  evidencias: unknown[];
}

async function acciones(id: string): Promise<FilaAccion[]> {
  const r = await llamar(SOL, 'GET', `/v1/instancias/${id}/acciones`);
  expect(r.statusCode, r.body).toBe(200);
  return r.json<FilaAccion[]>();
}

async function registros(id: string) {
  return base.enTransaccionDeEmpresa(EMPRESA_4, SOL_ID, async (c) => {
    const r = await c.query<{
      codigo: string;
      familia: string;
      documento_tipo: string;
      importe_neto: string;
      iva: string;
      importe_total: string;
      importe_liquido: string;
      moneda: string;
      huella_cierre: string;
    }>('SELECT * FROM registro_unificado WHERE instancia_id = $1', [id]);
    return r.rows;
  });
}

describe('iniciar y consultar', () => {
  it('Compras: 201 con la versión, el paso 1 y el paso manual pendiente; el solicitante es quien inicia', async () => {
    const v = await iniciar();
    expect(v.codigo).toMatch(/^I-\d{4,}$/);
    expect(v).toMatchObject({ estado: 'en_curso', pasoActual: 1, version: 1 });
    expect(v.pendiente).toMatchObject({
      tipo: 'manual',
      rolExigido: 'Solicitante',
      origen: 'rol',
      bloqueo: null,
    });
    const lista = await acciones(v.id);
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({
      paso: 'Inicio de la instancia',
      actorTipo: 'persona',
      resultado: 'Iniciada',
    });
    expect(lista[0]?.huellaPrevia).toBe('0'.repeat(64));
    const solicitante = await base.enTransaccionDeEmpresa(
      EMPRESA_4,
      SOL_ID,
      async (c) =>
        (
          await c.query<{ solicitante_id: string }>(
            'SELECT solicitante_id FROM instancia WHERE id = $1',
            [v.id],
          )
        ).rows[0],
    );
    expect(solicitante?.solicitante_id).toBe(SOL_ID);
  });

  it('esSolicitante es verdadero solo para quien inició, también al repetir la clave', async () => {
    const opciones = { cuerpo: cuerpoCompra(), clave: clave() };
    const creada = await llamar(SOL, 'POST', '/v1/instancias', opciones);
    expect(creada.statusCode, creada.body).toBe(201);
    const v = creada.json<VistaInstancia>();
    expect(v.esSolicitante).toBe(true);
    const ajena = await llamar(GINA, 'GET', `/v1/instancias/${v.id}`);
    expect(ajena.statusCode, ajena.body).toBe(200);
    expect(ajena.json<VistaInstancia>().esSolicitante).toBe(false);
    const repetida = await llamar(SOL, 'POST', '/v1/instancias', opciones);
    expect(repetida.json<VistaInstancia>()).toMatchObject({ id: v.id, esSolicitante: true });
  });

  it('un cuerpo inválido da 422; un flujo ajeno, 404; sin versión publicada, 422', async () => {
    const malo = await llamar(SOL, 'POST', '/v1/instancias', {
      cuerpo: cuerpoCompra({ importe: 10.123 }),
    });
    expect(malo.statusCode).toBe(422);
    const sinImporte = await llamar(SOL, 'POST', '/v1/instancias', {
      cuerpo: cuerpoCompra({ importe: 0 }),
    });
    expect(sinImporte.statusCode).toBe(422);
    const ajeno = await llamar(SOL, 'POST', '/v1/instancias', {
      cuerpo: cuerpoCompra({ flujoId: '99999999-0000-0000-0000-000000000000' }),
    });
    expect(ajeno.statusCode).toBe(404);
    // «Compras E1» (Empresa Uno) es un flujo sin versión publicada.
    const flujosE1 = await llamar(ANA, 'GET', '/v1/flujos', { empresa: EMPRESA_1 });
    const id = flujosE1.json<{ id: string }[]>()[0]?.id;
    const sinVersion = await llamar(ANA, 'POST', '/v1/instancias', {
      cuerpo: cuerpoCompra({ flujoId: id }),
      empresa: EMPRESA_1,
    });
    expect(sinVersion.statusCode).toBe(422);
  });

  it('una persona de otra empresa: 403 sin membresía y 404 con membresía en otra', async () => {
    const v = await iniciar();
    expect(
      (await llamar(SOL, 'GET', `/v1/instancias/${v.id}`, { empresa: EMPRESA_1 })).statusCode,
    ).toBe(403);
    expect(
      (await llamar(BETO, 'GET', `/v1/instancias/${v.id}`, { empresa: EMPRESA_2 })).statusCode,
    ).toBe(404);
    expect(
      (await llamar(BETO, 'GET', `/v1/instancias/${v.id}/acciones`, { empresa: EMPRESA_2 }))
        .statusCode,
    ).toBe(404);
    expect((await llamar(SOL, 'GET', '/v1/instancias/no-es-uuid')).statusCode).toBe(404);
  });

  it('la misma Idempotency-Key devuelve la misma instancia; con otro cuerpo, 422', async () => {
    const k = clave();
    const a = await llamar(SOL, 'POST', '/v1/instancias', { cuerpo: cuerpoCompra(), clave: k });
    const b = await llamar(SOL, 'POST', '/v1/instancias', { cuerpo: cuerpoCompra(), clave: k });
    expect(a.statusCode).toBe(201);
    expect(b.statusCode).toBe(201);
    expect(b.json<VistaInstancia>().id).toBe(a.json<VistaInstancia>().id);
    expect(await acciones(a.json<VistaInstancia>().id)).toHaveLength(1);
    const otro = await llamar(SOL, 'POST', '/v1/instancias', {
      cuerpo: cuerpoCompra({ importe: 1 }),
      clave: k,
    });
    expect(otro.statusCode).toBe(422);
  });
});

describe('Compras a pago de punta a punta', () => {
  it('18.500 Bs: la matriz da «Gerente financiero» y el registro queda con IVA 2.405,00 y neto 16.095,00', async () => {
    const inicio = await iniciar();
    const v = await avanzarHasta(inicio.id);
    expect(v.estado).toBe('completada');

    const lista = await acciones(inicio.id);
    // La cadena de la bitácora enlaza cada acción con la anterior.
    for (let i = 1; i < lista.length; i++) {
      expect(lista[i]?.secuencia).toBe((lista[i - 1]?.secuencia ?? 0) + 1);
      expect(lista[i]?.huellaPrevia).toBe(lista[i - 1]?.huella);
    }
    const ultima = lista[lista.length - 1];
    expect(ultima).toMatchObject({ actorTipo: 'sistema' });
    expect(ultima?.resultado).toMatch(/^Registro R-\d{4,} generado$/);
    expect(ultima?.fundamento).toBe('Fila de costo por Bs 18.500,00 lista para el libro mayor.');
    // Las evidencias de los pasos manuales viajan como metadatos dentro de la acción (D5).
    expect(lista.filter((a) => a.evidencias.length > 0).length).toBeGreaterThanOrEqual(5);

    const [registro] = await registros(inicio.id);
    expect(registro).toMatchObject({
      familia: 'costo',
      documento_tipo: 'Factura',
      importe_neto: '16095.00',
      iva: '2405.00',
      importe_total: '18500.00',
      importe_liquido: '18500.00',
      moneda: 'BOB',
      huella_cierre: ultima?.huella,
    });
    expect(registro?.codigo).toMatch(/^R-\d{4,}$/);
    expect(ultima?.resultado).toBe(`Registro ${registro?.codigo ?? ''} generado`);

    const decisiones = lista.filter((a) => a.resultado === 'Aprobado');
    expect(decisiones).toHaveLength(2);

    const cadena = await base.enTransaccionDeEmpresa(
      EMPRESA_4,
      SOL_ID,
      async (c) =>
        (await c.query<{ integra: boolean }>('SELECT integra FROM verificar_cadena()')).rows[0],
    );
    expect(cadena?.integra).toBe(true);

    // La instantánea de lo solicitado y los datos de cada decisión quedan en la bitácora encadenada.
    const datosAcciones = await base.enTransaccionDeEmpresa(
      EMPRESA_4,
      SOL_ID,
      async (c) =>
        (
          await c.query<{ resultado: string; datos: Record<string, unknown> }>(
            'SELECT resultado, datos FROM accion WHERE instancia_id = $1 ORDER BY secuencia',
            [inicio.id],
          )
        ).rows,
    );
    expect(datosAcciones[0]?.datos).toMatchObject({
      instantanea: {
        importe: 1850000,
        contraparte: 'Proveedor de prueba S.R.L.',
        medioPago: 'transferencia',
      },
    });
    for (const d of datosAcciones.filter((a) => a.resultado === 'Aprobado')) {
      expect(d.datos).toMatchObject({
        importe: 1850000,
        contraparte: 'Proveedor de prueba S.R.L.',
        fechaDocumento: fechaHoyLaPaz(),
      });
    }

    // Una instancia completada no admite más eventos.
    expect((await ejecutarManual(inicio.id)).statusCode).toBe(409);
    expect((await decidir(inicio.id, GINA)).statusCode).toBe(409);
  });

  it('61.200 Bs en efectivo se bloquea, se corrige a transferencia y sigue', async () => {
    const inicio = await iniciar({ importe: 61200, medioPago: 'efectivo' });
    const bloqueada = await avanzarHasta(inicio.id);
    expect(bloqueada.estado).toBe('bloqueada');
    const antes = await acciones(inicio.id);
    expect(
      antes.some((a) => a.paso === 'Aprobación de la compra' && a.resultado === 'Aprobado'),
    ).toBe(true);
    expect(antes[antes.length - 1]).toMatchObject({ resultado: 'Bloqueado', actorTipo: 'sistema' });
    expect(antes[antes.length - 1]?.fundamento).toContain('efectivo');

    // Una instancia bloqueada no admite pasos ni decisiones (409).
    expect((await ejecutarManual(inicio.id)).statusCode).toBe(409);
    // Solo el solicitante corrige (403) y no se puede cambiar el importe.
    const ajeno = await llamar(GINA, 'POST', `/v1/instancias/${inicio.id}/correcciones`, {
      cuerpo: {
        cambios: { medioPago: 'transferencia' },
        fundamento: 'Corrección por quien no solicitó.',
      },
    });
    expect(ajeno.statusCode).toBe(403);
    const importe = await llamar(SOL, 'POST', `/v1/instancias/${inicio.id}/correcciones`, {
      cuerpo: { cambios: { importe: 100 }, fundamento: 'No se puede cambiar el importe.' },
    });
    expect(importe.statusCode).toBe(422);
    const corto = await llamar(SOL, 'POST', `/v1/instancias/${inicio.id}/correcciones`, {
      cuerpo: { cambios: { medioPago: 'transferencia' }, fundamento: 'corto' },
    });
    expect(corto.statusCode).toBe(422);

    const k = clave();
    const cuerpo = {
      cambios: { medioPago: 'transferencia' },
      fundamento: 'Se pagará por transferencia bancaria.',
    };
    const ok = await llamar(SOL, 'POST', `/v1/instancias/${inicio.id}/correcciones`, {
      cuerpo,
      clave: k,
    });
    expect(ok.statusCode, ok.body).toBe(201);
    expect(ok.json<FilaAccion>()).toMatchObject({
      paso: 'Corrección de datos',
      resultado: 'Datos corregidos',
    });
    // Repetida con la misma clave: la misma acción, sin duplicar.
    const repetida = await llamar(SOL, 'POST', `/v1/instancias/${inicio.id}/correcciones`, {
      cuerpo,
      clave: k,
    });
    expect(repetida.statusCode).toBe(201);
    expect(repetida.json<FilaAccion>().huella).toBe(ok.json<FilaAccion>().huella);
    expect(
      (await acciones(inicio.id)).filter((a) => a.resultado === 'Datos corregidos'),
    ).toHaveLength(1);

    const sigue = await ver(inicio.id);
    expect(sigue).toMatchObject({
      estado: 'en_curso',
      pendiente: { tipo: 'decision', rolExigido: 'Gerente financiero' },
    });
    const fin = await avanzarHasta(inicio.id);
    expect(fin.estado).toBe('completada');
    const [registro] = await registros(inicio.id);
    expect(registro).toMatchObject({
      importe_total: '61200.00',
      iva: '7956.00',
      importe_neto: '53244.00',
    });
  });

  it('corregir una instancia que no está bloqueada da 409', async () => {
    const inicio = await iniciar();
    const r = await llamar(SOL, 'POST', `/v1/instancias/${inicio.id}/correcciones`, {
      cuerpo: { cambios: { dentroPresupuesto: true }, fundamento: 'No debería poder corregirse.' },
    });
    expect(r.statusCode).toBe(409);
  });

  it('sin la declaración de presupuesto (por defecto, falso) la instancia se bloquea', async () => {
    const inicio = await iniciar({ dentroPresupuesto: undefined });
    const v = await avanzarHasta(inicio.id);
    expect(v.estado).toBe('bloqueada');
    const ultima = (await acciones(inicio.id)).pop();
    expect(ultima?.fundamento).toContain('presupuesto');
  });
});

describe('decisiones: segregación, segundo factor y rol', () => {
  it('decide el solicitante: 403; sin segundo factor: 403 «dos pasos»; rol equivocado: 403', async () => {
    const inicio = await iniciar();
    await avanzarHasta(inicio.id, 4);
    const sol = await decidir(inicio.id, SOL);
    expect(sol.statusCode).toBe(403);
    expect(sol.json<{ detail: string }>().detail).toMatch(/Segregación de funciones/);

    const sinTotp = await llamar(GINA, 'POST', `/v1/instancias/${inicio.id}/decisiones`, {
      cuerpo: { aprobar: true, fundamento: 'Aprobada sin segundo factor.' },
    });
    expect(sinTotp.statusCode).toBe(403);
    expect(sinTotp.json<{ detail: string }>().detail).toBe('Se requiere verificación en dos pasos');

    const otro = await decidir(inicio.id, OTTO);
    expect(otro.statusCode).toBe(403);
    expect(otro.json<{ detail: string }>().detail).toContain('Gerente financiero');
    // Otro factor (SMS) tampoco sirve.
    const token = await emisor.firmar({
      sub: GINA,
      firebase: { identities: {}, sign_in_provider: 'password', sign_in_second_factor: 'phone' },
    });
    const sms = await app.inject({
      method: 'POST',
      url: `/v1/instancias/${inicio.id}/decisiones`,
      headers: { authorization: `Bearer ${token}`, 'x-empresa-id': EMPRESA_4 },
      payload: { aprobar: true, fundamento: 'Aprobada con SMS.' },
    });
    expect(sms.statusCode).toBe(403);

    // Nada de lo anterior dejó acciones: la instancia sigue esperando la decisión.
    expect((await ver(inicio.id)).pendiente).toMatchObject({
      tipo: 'decision',
      rolExigido: 'Gerente financiero',
    });
    expect((await acciones(inicio.id)).some((a) => a.resultado === 'Aprobado')).toBe(false);
  });

  it('decidir sobre un paso manual da 409 y un fundamento corto, 422', async () => {
    const inicio = await iniciar();
    expect((await decidir(inicio.id, GINA)).statusCode).toBe(409);
    await avanzarHasta(inicio.id, 4);
    const corto = await llamar(GINA, 'POST', `/v1/instancias/${inicio.id}/decisiones`, {
      cuerpo: { aprobar: true, fundamento: 'corto' },
      totp: true,
    });
    expect(corto.statusCode).toBe(422);
  });

  it('falta la evidencia: 422; con otro rol en el paso manual: 403', async () => {
    const inicio = await iniciar();
    const sinEvidencia = await llamar(SOL, 'POST', `/v1/instancias/${inicio.id}/acciones`, {
      cuerpo: { nota: 'Sin adjuntos', evidencias: [] },
    });
    expect(sinEvidencia.statusCode).toBe(422);
    expect(sinEvidencia.json<{ detail: string }>().detail).toContain('Solicitud de compra');
    const malaHuella = await llamar(SOL, 'POST', `/v1/instancias/${inicio.id}/acciones`, {
      cuerpo: { evidencias: [{ tipo: 'documento', nombre: 'x.pdf', sha256: 'ZZ' }] },
    });
    expect(malaHuella.statusCode).toBe(422);
    const rolAjeno = await llamar(GAEL, 'POST', `/v1/instancias/${inicio.id}/acciones`, {
      cuerpo: { evidencias },
    });
    expect(rolAjeno.statusCode).toBe(403);
  });

  it('el tipo de evidencia admite hasta 300 caracteres, como la evidencia exigida del paso', async () => {
    const v = await iniciar();
    const enviar = (largo: number) =>
      llamar(SOL, 'POST', `/v1/instancias/${v.id}/acciones`, {
        cuerpo: { evidencias: [{ tipo: 't'.repeat(largo), nombre: 'a.pdf', sha256: SHA }] },
        clave: clave(),
      });
    expect((await enviar(301)).statusCode).toBe(422);
    const r = await enviar(300);
    expect(r.statusCode, r.body).toBe(201);
  });

  it('rechazo: la instancia queda rechazada y no hay registro', async () => {
    const inicio = await iniciar();
    await avanzarHasta(inicio.id, 4);
    const r = await decidir(inicio.id, GINA, false);
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json<FilaAccion>().resultado).toBe('Rechazado');
    expect((await ver(inicio.id)).estado).toBe('rechazada');
    expect(await registros(inicio.id)).toHaveLength(0);
    expect((await decidir(inicio.id, GINA)).statusCode).toBe(409);
  });

  it('decisión repetida con la misma clave: una sola acción', async () => {
    const inicio = await iniciar();
    await avanzarHasta(inicio.id, 4);
    const k = clave();
    const a = await decidir(inicio.id, GINA, true, k);
    const b = await decidir(inicio.id, GINA, true, k);
    expect(a.statusCode).toBe(201);
    expect(b.statusCode).toBe(201);
    expect(b.json<FilaAccion>().huella).toBe(a.json<FilaAccion>().huella);
    expect(
      (await acciones(inicio.id)).filter((x) => x.paso === 'Aprobación de la compra'),
    ).toHaveLength(1);
    // La misma clave con otro cuerpo: 422.
    const otro = await llamar(GINA, 'POST', `/v1/instancias/${inicio.id}/decisiones`, {
      cuerpo: { aprobar: false, fundamento: 'Otra decisión con la misma clave.' },
      totp: true,
      clave: k,
    });
    expect(otro.statusCode).toBe(422);
  });
});

describe('ambiente de producción: parámetros sin validación profesional', () => {
  it('con APP_ENV=production la regla de bancarización se bloquea porque el umbral es CG', async () => {
    const r = await llamar(SOL, 'POST', '/v1/instancias', {
      cuerpo: cuerpoCompra(),
      produccion: true,
    });
    expect(r.statusCode, r.body).toBe(201);
    const { id } = r.json<VistaInstancia>();
    for (let vuelta = 0; vuelta < 30; vuelta++) {
      const v = (
        await llamar(SOL, 'GET', `/v1/instancias/${id}`, { produccion: true })
      ).json<VistaInstancia>();
      if (v.estado !== 'en_curso') break;
      const esManual = v.pendiente?.tipo === 'manual';
      const paso = await llamar(
        esManual ? (v.pendiente?.rolExigido === 'Tesorería' ? OTTO : SOL) : GINA,
        'POST',
        `/v1/instancias/${id}/${esManual ? 'acciones' : 'decisiones'}`,
        {
          cuerpo: esManual
            ? { evidencias }
            : { aprobar: true, fundamento: 'Decisión fundamentada en la prueba.' },
          totp: true,
          produccion: true,
        },
      );
      expect(paso.statusCode, paso.body).toBe(201);
    }
    const final = (
      await llamar(SOL, 'GET', `/v1/instancias/${id}`, { produccion: true })
    ).json<VistaInstancia>();
    expect(final.estado).toBe('bloqueada');
    const ultima = (await acciones(id)).pop();
    expect(ultima?.fundamento).toBe(
      'El parámetro umbral_bancarizacion no tiene validación profesional; no se usa en producción.',
    );
  });
});

describe('correcciones que no pueden eludir un control', () => {
  it('documento registrado y bancarización bloqueada: borrar el documento da 422 y no cambia', async () => {
    const inicio = await iniciar({ importe: 61200, medioPago: 'efectivo' });
    expect((await avanzarHasta(inicio.id)).estado).toBe('bloqueada');
    for (const cambios of [{ documentoNumero: null }, { documentoNumero: 'OTRO-1' }]) {
      const r = await llamar(SOL, 'POST', `/v1/instancias/${inicio.id}/correcciones`, {
        cuerpo: { cambios, fundamento: 'Intento de eludir el control del documento.' },
      });
      expect(r.statusCode, r.body).toBe(422);
    }
    expect((await ver(inicio.id)).datos.documentoNumero).toBe('F-0001');
    expect((await acciones(inicio.id)).some((a) => a.resultado === 'Datos corregidos')).toBe(false);
  });

  it('cambios vacíos reintentan: la instancia sigue bloqueada y queda la constancia', async () => {
    const inicio = await iniciar({ importe: 61200, medioPago: 'efectivo' });
    await avanzarHasta(inicio.id);
    const r = await llamar(SOL, 'POST', `/v1/instancias/${inicio.id}/correcciones`, {
      cuerpo: { cambios: {}, fundamento: 'Se reintenta la validación.' },
    });
    expect(r.statusCode, r.body).toBe(201);
    expect((await ver(inicio.id)).estado).toBe('bloqueada');
  });
});

describe('fechaDocumento', () => {
  it('una fecha posterior a hoy da 422', async () => {
    const r = await llamar(SOL, 'POST', '/v1/instancias', {
      cuerpo: cuerpoCompra({ fechaDocumento: '2999-01-01' }),
    });
    expect(r.statusCode).toBe(422);
  });

  it('el umbral más estricto que la empresa fija hoy rige aunque la fecha del documento sea anterior', async () => {
    const hoy = fechaHoyLaPaz();
    // Sin umbral propio, 30.000 Bs en efectivo pasa la bancarización (el global es 50.000).
    const libre = await iniciar({
      importe: 30000,
      medioPago: 'efectivo',
      fechaDocumento: '2025-01-01',
    });
    expect((await avanzarHasta(libre.id)).estado).toBe('completada');

    await base.enTransaccionDeEmpresa(EMPRESA_4, SOL_ID, async (c) => {
      await c.query(
        `INSERT INTO parametro_empresa (empresa_id, clave, valor, vigente_desde, definido_por)
         VALUES ($1, 'umbral_bancarizacion', '{"v":20000}'::jsonb, $2::date, $3)`,
        [EMPRESA_4, hoy, SOL_ID],
      );
    });
    try {
      const estricta = await iniciar({
        importe: 30000,
        medioPago: 'efectivo',
        fechaDocumento: '2025-01-01',
      });
      expect((await avanzarHasta(estricta.id)).estado).toBe('bloqueada');
      expect((await acciones(estricta.id)).pop()?.fundamento).toContain('efectivo');
    } finally {
      await base.enTransaccionDeEmpresa(EMPRESA_4, SOL_ID, async (c) => {
        await c.query(
          "DELETE FROM parametro_empresa WHERE empresa_id = $1 AND clave = 'umbral_bancarizacion'",
          [EMPRESA_4],
        );
      });
    }
  });
});
