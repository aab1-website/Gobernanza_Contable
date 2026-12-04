// Criterio de salida de la fase 2: los siete flujos del catálogo de Bolivia se ejecutan de extremo a
// extremo por la API, contra el PostgreSQL real (db/pruebas/probar_api_transaccion.sh). La empresa
// («Empresa Cinco») y sus personas se siembran con db/admin/alta_empresa.sql e invitar_persona.sql, los
// mismos guiones que usará el administrador de la plataforma. Se corre con `pnpm pruebas:integracion`.
//
// Las pruebas que cambian algo que ninguna persona puede cambiar por la API (un parámetro global, una
// regla de la matriz) lo hacen con la conexión del superusuario, que llega en GC_ADMIN_PGUSER.
// Los casos de borde van DESPUÉS de los siete flujos: uno publica una versión nueva de Compras.
import { PLANTILLAS_BO, calcularImpuestos, pasoAContrato } from '@gobernanza/paquete-bo';
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { construirApp } from './app.js';
import { crearBaseDatos } from './base-datos.js';
import { cargarConfiguracion } from './config.js';
import { bsACentavos, centavosABsTexto } from './dinero.js';
import { fechaHoyLaPaz } from './fecha.js';
import { crearVerificador } from './identidad.js';
import { PROYECTO_PRUEBA, crearEmisorPrueba } from './prueba/ayuda-identidad.js';

const SOL = 'sub-e2e-sol'; // solicita y ejecuta los pasos manuales
const DEC = 'sub-e2e-dec'; // decide (y declara el conflicto de interés, que es de «Jefe de área»)
const PAG = 'sub-e2e-pag'; // «Tesorería»: ejecuta los pagos (ni quien solicita ni quien aprueba pueden)
const ADM = 'sub-e2e-adm'; // «Administrador de la empresa»: publica versiones
const SHA = 'b'.repeat(64);
const HOY_FUTURO = '2099-02-01';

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
let appFuturo: FastifyInstance;
let empresaId = '';
let solId = '';
const flujoPorNombre = new Map<string, string>();

beforeAll(async () => {
  const verificador = crearVerificador({ proyecto: PROYECTO_PRUEBA, jwks: emisor.jwks });
  app = construirApp({ config, baseDatos: base, verificador, nivelRegistro: 'silent' });
  // Misma API con otro «hoy»: así un documento de 2099 no es «futuro» y la validación de fechas de
  // producción queda intacta (la fecha de hoy es una dependencia, no una excepción en la ruta).
  appFuturo = construirApp({
    config,
    baseDatos: crearBaseDatos(config),
    verificador,
    nivelRegistro: 'silent',
    hoy: () => HOY_FUTURO,
  });
  const empresas = await llamar(SOL, 'GET', '/v1/empresas', { sinEmpresa: true });
  const cinco = empresas.json<{ id: string; razonSocial: string }[]>();
  const e = cinco.find((x) => x.razonSocial === 'Empresa Cinco');
  if (e === undefined) throw new Error('falta la Empresa Cinco sembrada con db/admin/');
  empresaId = e.id;
  const u = await base.usuarioPorSub(SOL);
  if (u === null) throw new Error('falta la persona de prueba');
  solId = u;
  const lista = await llamar(SOL, 'GET', '/v1/flujos');
  for (const f of lista.json<{ id: string; nombre: string }[]>())
    flujoPorNombre.set(f.nombre, f.id);
});
afterAll(async () => {
  await app.close();
  await appFuturo.close();
});

interface Opciones {
  cuerpo?: unknown;
  clave?: string;
  totp?: boolean;
  futuro?: boolean;
  sinEmpresa?: boolean;
}

async function llamar(sub: string, metodo: 'GET' | 'POST', url: string, o: Opciones = {}) {
  const firebase = {
    identities: {},
    sign_in_provider: 'password',
    ...(o.totp === true ? { sign_in_second_factor: 'totp' } : {}),
  };
  const token = await emisor.firmar({ sub, firebase });
  return (o.futuro === true ? appFuturo : app).inject({
    method: metodo,
    url,
    headers: {
      authorization: `Bearer ${token}`,
      ...(o.sinEmpresa === true ? {} : { 'x-empresa-id': empresaId }),
      ...(o.clave === undefined ? {} : { 'idempotency-key': o.clave }),
    },
    ...(o.cuerpo === undefined ? {} : { payload: o.cuerpo as object }),
  });
}

let contadorClaves = 0;
const clave = (): string => `clave-b13-${String(++contadorClaves).padStart(6, '0')}-prueba`;

interface Vista {
  id: string;
  codigo: string;
  estado: string;
  version: number;
  pasoActual: number;
  datos: Record<string, unknown>;
  pendiente: {
    tipo: 'manual' | 'decision';
    rolExigido: string | null;
    bloqueo: { motivo: string; mensaje: string } | null;
  } | null;
}

interface Accion {
  secuencia: number;
  paso: string;
  resultado: string;
  fundamento?: string;
  huellaPrevia: string;
  huella: string;
}

const flujoId = (nombre: string): string => {
  const id = flujoPorNombre.get(nombre);
  if (id === undefined) throw new Error(`no existe el flujo ${nombre}`);
  return id;
};

interface DatosCaso {
  descripcion: string;
  contraparte: string;
  importe: number;
  documentoNumero: string;
}

async function iniciar(
  nombreFlujo: string,
  d: DatosCaso,
  extra: Record<string, unknown> = {},
  futuro = false,
): Promise<Vista> {
  const r = await llamar(SOL, 'POST', '/v1/instancias', {
    futuro,
    cuerpo: {
      flujoId: flujoId(nombreFlujo),
      ...d,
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

async function ver(id: string, futuro = false): Promise<Vista> {
  const r = await llamar(SOL, 'GET', `/v1/instancias/${id}`, { futuro });
  expect(r.statusCode, r.body).toBe(200);
  return r.json<Vista>();
}

const evidencias = [{ tipo: 'documento', nombre: 'respaldo.pdf', sha256: SHA }];

/**
 * Quién ejecuta un paso manual: «Jefe de área» es de la persona que decide y «Tesorería» (donde están
 * los pagos) de una tercera, porque quien solicita o aprueba no puede pagar.
 */
const ejecutaManual = (rol: string | null): string =>
  rol === 'Jefe de área' ? DEC : rol === 'Tesorería' ? PAG : SOL;

async function darUnPaso(v: Vista, futuro: boolean): Promise<void> {
  if (v.pendiente === null) throw new Error(`la instancia en curso no espera a nadie (${v.id})`);
  if (v.pendiente.tipo === 'manual') {
    const r = await llamar(
      ejecutaManual(v.pendiente.rolExigido),
      'POST',
      `/v1/instancias/${v.id}/acciones`,
      {
        cuerpo: { nota: 'Paso ejecutado en la prueba de punta a punta', evidencias },
        clave: clave(),
        futuro,
      },
    );
    expect(r.statusCode, `${v.pendiente.rolExigido ?? ''}: ${r.body}`).toBe(201);
  } else {
    const r = await llamar(DEC, 'POST', `/v1/instancias/${v.id}/decisiones`, {
      cuerpo: { aprobar: true, fundamento: 'Cumple los criterios definidos; expediente revisado.' },
      totp: true,
      clave: clave(),
      futuro,
    });
    expect(r.statusCode, `${v.pendiente.rolExigido ?? ''}: ${r.body}`).toBe(201);
  }
}

/** Avanza la instancia hasta que deja de estar en curso. */
async function completar(id: string, futuro = false): Promise<Vista> {
  for (let vuelta = 0; vuelta < 40; vuelta++) {
    const v = await ver(id, futuro);
    if (v.estado !== 'en_curso') return v;
    await darUnPaso(v, futuro);
  }
  throw new Error('la instancia no terminó en 40 vueltas');
}

async function acciones(id: string): Promise<Accion[]> {
  const r = await llamar(SOL, 'GET', `/v1/instancias/${id}/acciones`);
  expect(r.statusCode, r.body).toBe(200);
  return r.json<Accion[]>();
}

interface Registro {
  codigo: string;
  familia: string;
  documento_tipo: string;
  documento_numero: string | null;
  contraparte: string;
  moneda: string;
  importe_neto: string;
  iva: string;
  importe_total: string;
  retencion_iue: string;
  retencion_it: string;
  it: string;
  importe_liquido: string;
  huella_cierre: string;
}

async function registros(id: string): Promise<Registro[]> {
  return base.enTransaccionDeEmpresa(empresaId, solId, async (c) => {
    const r = await c.query<Registro>('SELECT * FROM registro_unificado WHERE instancia_id = $1', [
      id,
    ]);
    return r.rows;
  });
}

async function integridad(): Promise<{
  integra: boolean;
  acciones: number;
  primeraAlterada: number | null;
}> {
  const r = await llamar(SOL, 'POST', '/v1/integridad/verificaciones');
  expect(r.statusCode, r.body).toBe(200);
  return r.json();
}

async function exigirIntegra(): Promise<number> {
  const i = await integridad();
  expect(i.integra).toBe(true);
  expect(i.primeraAlterada).toBeNull();
  return i.acciones;
}

/** Conexión del superusuario, solo para lo que ninguna persona puede cambiar por la API. */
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

// ---------- Los siete flujos ----------

// Alícuotas vigentes de Bolivia en las semillas: IVA 13 %, IT 3 %, retenciones 5 / 12,5 / 3 %.
const PB = { iva: 1300, it: 300, retIueBienes: 500, retIueServicios: 1250, retIt: 300 };

interface Caso {
  flujo: string;
  familia: 'costo' | 'ingreso';
  trat: 'iva' | 'sin_iva';
  datos: DatosCaso;
  /** Calculado a mano: importes en Bs con 2 decimales. */
  esperado: {
    documento_tipo: string;
    importe_neto: string;
    iva: string;
    importe_total: string;
    it: string;
    importe_liquido: string;
  };
}

const CASOS: Caso[] = [
  {
    flujo: 'Compras a pago',
    familia: 'costo',
    trat: 'iva',
    datos: {
      descripcion: 'Compra de 12 equipos portátiles para el área comercial',
      contraparte: 'Tecnoandina S.R.L.',
      importe: 18500,
      documentoNumero: '4521',
    },
    esperado: {
      documento_tipo: 'Factura',
      importe_neto: '16095.00', // 18.500 - 13 % (2.405)
      iva: '2405.00',
      importe_total: '18500.00',
      it: '0.00',
      importe_liquido: '18500.00',
    },
  },
  {
    flujo: 'Gastos y rendiciones',
    familia: 'costo',
    trat: 'iva',
    datos: {
      descripcion: 'Viáticos visita a cliente en Santa Cruz',
      contraparte: 'Varios proveedores',
      importe: 1450,
      documentoNumero: '9034',
    },
    esperado: {
      documento_tipo: 'Factura',
      importe_neto: '1261.50', // 1.450 - 188,50
      iva: '188.50',
      importe_total: '1450.00',
      it: '0.00',
      importe_liquido: '1450.00',
    },
  },
  {
    flujo: 'Planillas',
    familia: 'costo',
    trat: 'sin_iva',
    datos: {
      descripcion: 'Planilla de sueldos de octubre de 2026',
      contraparte: 'Personal de la empresa',
      importe: 96300,
      documentoNumero: 'PL-2026-10',
    },
    esperado: {
      documento_tipo: 'Documento',
      importe_neto: '96300.00',
      iva: '0.00',
      importe_total: '96300.00',
      it: '0.00',
      importe_liquido: '96300.00',
    },
  },
  {
    flujo: 'Donativos',
    familia: 'costo',
    trat: 'sin_iva',
    datos: {
      descripcion: 'Donativo a fundación educativa, campaña escolar',
      contraparte: 'Fundación Aprender',
      importe: 8000,
      documentoNumero: 'REC-077',
    },
    esperado: {
      documento_tipo: 'Documento',
      importe_neto: '8000.00',
      iva: '0.00',
      importe_total: '8000.00',
      it: '0.00',
      importe_liquido: '8000.00',
    },
  },
  {
    // El prototipo no ejecuta una inversión de punta a punta: datos propios de la prueba. 120.000 Bs
    // supera el umbral de bancarización (se paga por transferencia) y lo decide el «Gerente general».
    flujo: 'Inversión en activos',
    familia: 'costo',
    trat: 'iva',
    datos: {
      descripcion: 'Alta de un servidor de producción',
      contraparte: 'Importadora Sajama S.R.L.',
      importe: 120000,
      documentoNumero: 'F-INV-0001',
    },
    esperado: {
      documento_tipo: 'Factura',
      importe_neto: '104400.00', // 120.000 - 15.600
      iva: '15600.00',
      importe_total: '120000.00',
      it: '0.00',
      importe_liquido: '120000.00',
    },
  },
  {
    flujo: 'Venta a cobro',
    familia: 'ingreso',
    trat: 'iva',
    datos: {
      descripcion: 'Venta de servicio de consultoría, contrato 2026-031',
      contraparte: 'Molinos del Sur S.A.',
      importe: 42000,
      documentoNumero: '1187',
    },
    esperado: {
      documento_tipo: 'Factura',
      importe_neto: '36540.00', // 42.000 - 5.460
      iva: '5460.00',
      importe_total: '42000.00',
      it: '1260.00', // 3 % de 42.000
      importe_liquido: '42000.00',
    },
  },
  {
    flujo: 'Intereses e inversiones financieras',
    familia: 'ingreso',
    trat: 'sin_iva',
    datos: {
      descripcion: 'Intereses del depósito a plazo fijo, octubre',
      contraparte: 'Banco de ejemplo S.A.',
      importe: 2140,
      documentoNumero: 'EXT-10-2026',
    },
    esperado: {
      documento_tipo: 'Documento',
      importe_neto: '2140.00',
      iva: '0.00',
      importe_total: '2140.00',
      it: '0.00',
      importe_liquido: '2140.00',
    },
  },
];

describe('los siete flujos del catálogo, de extremo a extremo por la API', () => {
  it('la empresa sembrada con db/admin tiene los siete flujos con su versión 1 publicada', async () => {
    const r = await llamar(SOL, 'GET', '/v1/flujos');
    const lista = r.json<{ nombre: string; versionVigente: number }[]>();
    expect(lista).toHaveLength(7);
    expect(lista.every((f) => f.versionVigente === 1)).toBe(true);
    expect(CASOS.map((c) => c.flujo).sort()).toEqual(lista.map((f) => f.nombre).sort());
  });

  it.each(CASOS)(
    '$flujo: instancia completada, registro con los importes esperados e integridad',
    async (caso) => {
      const inicio = await iniciar(caso.flujo, caso.datos);
      expect(inicio).toMatchObject({ estado: 'en_curso', version: 1 });
      // La instancia expone lo que se aprueba, con el importe en Bs.
      expect(inicio.datos).toMatchObject({
        importe: centavosABsTexto(bsACentavos(caso.datos.importe)),
        contraparte: caso.datos.contraparte,
      });

      const fin = await completar(inicio.id);
      const ultimas = await acciones(inicio.id);
      expect(fin.estado, ultimas[ultimas.length - 1]?.fundamento).toBe('completada');

      // La cadena de la instancia enlaza sin saltos y termina en el cierre del sistema.
      for (let i = 1; i < ultimas.length; i++) {
        expect(ultimas[i]?.secuencia).toBe((ultimas[i - 1]?.secuencia ?? 0) + 1);
        expect(ultimas[i]?.huellaPrevia).toBe(ultimas[i - 1]?.huella);
      }
      expect(ultimas[ultimas.length - 1]?.resultado).toMatch(/^Registro R-\d{4,} generado$/);

      const filas = await registros(inicio.id);
      expect(filas).toHaveLength(1);
      const [registro] = filas;
      expect(registro).toMatchObject({
        familia: caso.familia,
        documento_numero: caso.datos.documentoNumero,
        contraparte: caso.datos.contraparte,
        moneda: 'BOB',
        retencion_iue: '0.00',
        retencion_it: '0.00',
        huella_cierre: ultimas[ultimas.length - 1]?.huella,
        ...caso.esperado,
      });

      // Los importes a mano coinciden con el cálculo del paquete de Bolivia.
      const c = calcularImpuestos({
        familia: caso.familia,
        tratamientoFiscal: caso.trat,
        importe: bsACentavos(caso.datos.importe),
        conFactura: true,
        tipoCompra: 'bien',
        regimenIva: 'incluido',
        pb: PB,
      });
      expect({
        importe_neto: centavosABsTexto(c.neto),
        iva: centavosABsTexto(c.iva),
        importe_total: centavosABsTexto(c.total),
        it: centavosABsTexto(c.it),
        importe_liquido: centavosABsTexto(c.liquido),
      }).toEqual({
        importe_neto: caso.esperado.importe_neto,
        iva: caso.esperado.iva,
        importe_total: caso.esperado.importe_total,
        it: caso.esperado.it,
        importe_liquido: caso.esperado.importe_liquido,
      });

      await exigirIntegra();
    },
  );
});

// ---------- Casos de borde ----------

describe('segregación del pago (bloque 18)', () => {
  it('quien solicita o aprueba no paga (403); una tercera persona de Tesorería sí (201)', async () => {
    const inicio = await iniciar('Compras a pago', {
      descripcion: 'Compra de insumos de oficina para la sucursal',
      contraparte: 'Papelera Andina S.R.L.',
      importe: 1200,
      documentoNumero: '7788',
    });
    let v = await ver(inicio.id);
    while (v.pendiente !== null && v.pendiente.rolExigido !== 'Tesorería') {
      await darUnPaso(v, false);
      v = await ver(inicio.id);
    }
    expect(v.pendiente?.rolExigido).toBe('Tesorería');
    const pagar = (quien: string) =>
      llamar(quien, 'POST', `/v1/instancias/${inicio.id}/acciones`, {
        cuerpo: { nota: 'Pago ejecutado', evidencias },
        clave: clave(),
      });
    const sol = await pagar(SOL);
    expect(sol.statusCode, sol.body).toBe(403);
    expect(sol.body).toContain('quien solicita no ejecuta el pago');
    const dec = await pagar(DEC);
    expect(dec.statusCode, dec.body).toBe(403);
    expect(dec.body).toContain('quien aprobó una decisión');
    const pag = await pagar(PAG);
    expect(pag.statusCode, pag.body).toBe(201);
    expect((await completar(inicio.id)).estado).toBe('completada');
  });
});

describe('segregación del pago: pasos sin pago', () => {
  it('SOL, con rol Tesorería, ejecuta «Entrega del fondo» de Gastos (sin pago) y recibe 201', async () => {
    const inicio = await iniciar('Gastos y rendiciones', {
      descripcion: 'Viáticos para visita a cliente en Cochabamba',
      contraparte: 'Varios proveedores',
      importe: 900,
      documentoNumero: '5521',
    });
    let v = await ver(inicio.id);
    // Se avanza con las personas habituales hasta el primer paso de Tesorería (la entrega del fondo).
    while (v.pendiente !== null && v.pendiente.rolExigido !== 'Tesorería') {
      await darUnPaso(v, false);
      v = await ver(inicio.id);
    }
    expect(v.pendiente?.rolExigido).toBe('Tesorería');
    const r = await llamar(SOL, 'POST', `/v1/instancias/${inicio.id}/acciones`, {
      cuerpo: { nota: 'Entrega del fondo', evidencias },
      clave: clave(),
    });
    expect(r.statusCode, r.body).toBe(201);
  });
});

describe('versión conservada', () => {
  it('Compras v2 con una instancia viva en la v1: la instancia termina con los pasos de la v1', async () => {
    const caso = CASOS[0];
    if (caso === undefined) throw new Error('falta el caso de Compras');
    const vieja = await iniciar(caso.flujo, caso.datos);
    expect(vieja.version).toBe(1);

    // v2: Compras sin el paso «Recepción conforme». Solo el administrador publica.
    const plantilla = PLANTILLAS_BO.find((p) => p.nombre === caso.flujo);
    if (plantilla === undefined) throw new Error('falta la plantilla de Compras');
    const pasos = plantilla.pasos
      .filter((p) => p.nombre !== 'Recepción conforme')
      .map(pasoAContrato);
    const publicada = await llamar(ADM, 'POST', `/v1/flujos/${flujoId(caso.flujo)}/versiones`, {
      cuerpo: { pasos },
      totp: true,
    });
    expect(publicada.statusCode, publicada.body).toBe(201);
    expect(publicada.json<{ version: number }>().version).toBe(2);

    // La instancia que nació con la v1 conserva su versión y su paso de recepción.
    const fin = await completar(vieja.id);
    expect(fin).toMatchObject({ estado: 'completada', version: 1 });
    const deVieja = await acciones(vieja.id);
    expect(deVieja.some((a) => a.paso === 'Recepción conforme')).toBe(true);

    // Una instancia nueva nace con la v2, que ya no tiene ese paso.
    const nueva = await iniciar(caso.flujo, { ...caso.datos, documentoNumero: '4522' });
    expect(nueva.version).toBe(2);
    expect((await completar(nueva.id)).estado).toBe('completada');
    const deNueva = await acciones(nueva.id);
    expect(deNueva.some((a) => a.paso === 'Recepción conforme')).toBe(false);
    expect(await registros(nueva.id)).toHaveLength(1);
    await exigirIntegra();
  });
});

describe('Ley 1733: régimen de IVA separado', () => {
  it('con regimen_iva «separado» desde 2099-01-01, un documento de 2099-02-01 da neto = round(total/1,13)', async () => {
    const caso = CASOS[0];
    if (caso === undefined) throw new Error('falta el caso de Compras');
    // La validación de producción no se toca: con la fecha real de hoy, 2099-02-01 sigue siendo futura.
    const futura = await llamar(SOL, 'POST', '/v1/instancias', {
      cuerpo: {
        flujoId: flujoId(caso.flujo),
        ...caso.datos,
        fechaDocumento: '2099-02-01',
        contraparteVerificada: true,
        dentroPresupuesto: true,
      },
    });
    expect(futura.statusCode).toBe(422);

    await comoAdmin((c) =>
      c.query(
        `INSERT INTO parametro_pais (pais, clave, valor, base_normativa, verificado, vigente_desde)
         VALUES ('BO', 'regimen_iva', '{"v":"separado"}'::jsonb, 'Ley 1733 (fecha de prueba)', true, '2099-01-01')`,
      ),
    );
    try {
      // Con el «hoy» simulado de la API (2099-02-01), el documento de ese día es válido.
      const inicio = await iniciar(
        caso.flujo,
        { ...caso.datos, documentoNumero: '4601' },
        { fechaDocumento: '2099-02-01' },
        true,
      );
      const fin = await completar(inicio.id, true);
      expect(fin.estado).toBe('completada');
      const [registro] = await registros(inicio.id);
      // 18.500 / 1,13 = 16.371,68 (redondeado); IVA = 18.500 - 16.371,68.
      expect(registro).toMatchObject({
        importe_neto: '16371.68',
        iva: '2128.32',
        importe_total: '18500.00',
      });
      const c = calcularImpuestos({
        familia: 'costo',
        tratamientoFiscal: 'iva',
        importe: bsACentavos(18500),
        conFactura: true,
        tipoCompra: 'bien',
        regimenIva: 'separado',
        pb: PB,
      });
      expect(centavosABsTexto(c.neto)).toBe('16371.68');
      expect(Number(registro?.importe_neto)).toBeCloseTo(18500 / 1.13, 2);

      // Un documento de antes de la vigencia sigue con el régimen que regía cuando se emitió.
      const anterior = await iniciar(
        caso.flujo,
        { ...caso.datos, documentoNumero: '4602' },
        { fechaDocumento: '2098-12-31' },
        true,
      );
      expect((await completar(anterior.id, true)).estado).toBe('completada');
      expect((await registros(anterior.id))[0]).toMatchObject({
        importe_neto: '16095.00',
        iva: '2405.00',
      });
      await exigirIntegra();
    } finally {
      await comoAdmin((c) =>
        c.query(
          "DELETE FROM parametro_pais WHERE pais = 'BO' AND clave = 'regimen_iva' AND vigente_desde = '2099-01-01'",
        ),
      );
    }
  });
});

describe('matriz de autoridad', () => {
  it('sin regla para el importe la instancia se bloquea; con la regla y una corrección vacía, sigue', async () => {
    const caso = CASOS[0];
    if (caso === undefined) throw new Error('falta el caso de Compras');
    const quitarRegla = (): Promise<unknown> =>
      comoAdmin((c) =>
        c.query(
          "DELETE FROM regla_autoridad WHERE empresa_id = $1 AND familia = 'costo' AND desde = 5000 AND hasta = 50000",
          [empresaId],
        ),
      );
    const agregarRegla = (): Promise<unknown> =>
      comoAdmin((c) =>
        c.query(
          `INSERT INTO regla_autoridad (empresa_id, familia, desde, hasta, rol_id, vigente_desde)
           SELECT $1, 'costo', 5000, 50000, r.id, $2::date FROM rol r
            WHERE r.empresa_id = $1 AND r.nombre = 'Gerente financiero'`,
          [empresaId, fechaHoyLaPaz()],
        ),
      );
    await quitarRegla();
    try {
      const inicio = await iniciar(caso.flujo, { ...caso.datos, documentoNumero: '4701' });
      // Al llegar a la decisión por matriz no hay rol para 18.500 Bs: el motor bloquea la instancia.
      const bloqueada = await completar(inicio.id);
      expect(bloqueada.estado).toBe('bloqueada');
      const ultima = (await acciones(inicio.id)).pop();
      expect(ultima?.resultado).toBe('Bloqueado');
      expect(ultima?.paso).toBe('Aprobación de la compra');

      const corregir = (): ReturnType<typeof llamar> =>
        llamar(SOL, 'POST', `/v1/instancias/${inicio.id}/correcciones`, {
          cuerpo: { cambios: {}, fundamento: 'Se reintenta con la matriz de autoridad al día.' },
        });
      // Sin la regla, el reintento deja constancia y la instancia sigue bloqueada.
      expect((await corregir()).statusCode).toBe(201);
      expect((await ver(inicio.id)).estado).toBe('bloqueada');

      await agregarRegla();
      expect((await corregir()).statusCode).toBe(201);
      const sigue = await ver(inicio.id);
      expect(sigue.estado).toBe('en_curso');
      expect(sigue.pendiente).toMatchObject({
        tipo: 'decision',
        rolExigido: 'Gerente financiero',
        bloqueo: null,
      });
      expect((await completar(inicio.id)).estado).toBe('completada');
      expect(await registros(inicio.id)).toHaveLength(1);
      await exigirIntegra();
    } finally {
      // Deja la matriz como estaba, aunque la prueba haya fallado antes de agregar la regla.
      const hay = await comoAdmin((c) =>
        c.query(
          "SELECT 1 FROM regla_autoridad WHERE empresa_id = $1 AND familia = 'costo' AND desde = 5000 AND hasta = 50000",
          [empresaId],
        ),
      );
      if ((hay.rowCount ?? 0) === 0) await agregarRegla();
    }
  });
});

describe('concurrencia', () => {
  const intereses = CASOS[6];
  if (intereses === undefined) throw new Error('falta el caso de intereses');

  it('dos decisiones paralelas sobre la misma instancia dan 201 y 409', async () => {
    const inicio = await iniciar(intereses.flujo, {
      ...intereses.datos,
      documentoNumero: 'EXT-C-1',
    });
    // Hasta que espere la decisión.
    let v = await ver(inicio.id);
    while (v.pendiente?.tipo !== 'decision') {
      await darUnPaso(v, false);
      v = await ver(inicio.id);
    }
    const decidir = () =>
      llamar(DEC, 'POST', `/v1/instancias/${inicio.id}/decisiones`, {
        cuerpo: {
          aprobar: true,
          fundamento: 'Importe conciliado con el extracto del instrumento.',
        },
        totp: true,
        clave: clave(),
      });
    const [a, b] = await Promise.all([decidir(), decidir()]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([201, 409]);
    expect((await ver(inicio.id)).estado).toBe('completada');
    const lista = await acciones(inicio.id);
    expect(lista.filter((x) => x.resultado === 'Aprobado')).toHaveLength(1);
    expect(await registros(inicio.id)).toHaveLength(1);
    await exigirIntegra();
  });

  it('diez instancias en paralelo en una empresa dejan la secuencia sin huecos y la cadena íntegra', async () => {
    const iniciadas = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        iniciar(intereses.flujo, { ...intereses.datos, documentoNumero: `EXT-P-${i}` }),
      ),
    );
    expect(new Set(iniciadas.map((x) => x.codigo)).size).toBe(10);
    const finales = await Promise.all(iniciadas.map((x) => completar(x.id)));
    expect(finales.every((f) => f.estado === 'completada')).toBe(true);

    const codigos = (await Promise.all(iniciadas.map((x) => registros(x.id))))
      .flat()
      .map((r) => r.codigo);
    expect(codigos).toHaveLength(10);
    expect(new Set(codigos).size).toBe(10);

    const resumen = await base.enTransaccionDeEmpresa(empresaId, solId, async (c) => {
      const r = await c.query<{ n: string; distintas: string; minima: string; maxima: string }>(
        `SELECT count(*)::text AS n, count(DISTINCT secuencia)::text AS distintas,
                min(secuencia)::text AS minima, max(secuencia)::text AS maxima
           FROM accion WHERE empresa_id = empresa_actual()`,
      );
      return r.rows[0];
    });
    // Sin huecos ni repetidos: 1..N, una acción por secuencia.
    expect(resumen?.minima).toBe('1');
    expect(resumen?.n).toBe(resumen?.distintas);
    expect(resumen?.maxima).toBe(resumen?.n);
    expect(await exigirIntegra()).toBe(Number(resumen?.n));
  });
});
