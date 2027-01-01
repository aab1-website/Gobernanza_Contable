import {
  SIN_AGENTE,
  aplicar,
  type AccionNueva,
  type AccionPrevia,
  type DatosInstancia,
  type Entorno,
  type Evento,
  type FlujoDef,
  type Instancia,
  type Pendiente,
  type ReglaAutoridad,
} from '@gobernanza/motor';
import {
  aPuntosBasicos,
  calcularImpuestos,
  crearReglasBolivia,
  formatearBs,
  type ClaveParametro,
  type ParametrosBo,
} from '@gobernanza/paquete-bo';
import { rolesVigentes } from './autorizacion.js';
import type { Transaccion } from './base-datos.js';
import { bsACentavos, centavosABsTexto } from './dinero.js';
import { ErrorHttp } from './errores-bd.js';
import { traducirErrorMotor } from './errores-motor.js';
import { filaAPasoDef, type FilaPaso } from './rutas/diseno.js';

// Ejecución de instancias (fase 2, bloque 12): carga del contexto que el motor necesita, aplicación
// de un evento y persistencia de sus acciones en la bitácora encadenada, con el registro de cierre.
// Todo corre dentro de la transacción de la ruta, con la empresa ya fijada y validada
// (`enTransaccionDeEmpresa`). La secuencia y la huella de cada acción las calcula la base.

const CLAVES_PARAMETROS: readonly ClaveParametro[] = [
  'iva_alicuota',
  'regimen_iva',
  'it_alicuota',
  'ret_iue_bienes',
  'ret_iue_servicios',
  'ret_it',
  'umbral_bancarizacion',
];

export interface ContextoEjecucion {
  readonly instanciaId: string;
  readonly codigo: string;
  readonly flujoId: string;
  readonly flujoVersionId: string;
  readonly version: number;
  readonly flujo: FlujoDef;
  readonly instancia: Instancia;
  readonly previas: readonly AccionPrevia[];
  /** `orden` del paso -> `paso.id`, para enlazar cada acción con su paso. */
  readonly pasoIds: ReadonlyMap<number, string>;
  readonly parametros: ParametrosBo;
  readonly entorno: Entorno;
}

export interface OpcionesContexto {
  /** `SELECT … FOR UPDATE` sobre la instancia: las escrituras se turnan por instancia. */
  readonly bloquear: boolean;
  readonly exigirVerificados: boolean;
  /** Fecha de hoy (La Paz): vigencia de la matriz de autoridad. */
  readonly hoy: string;
}

interface FilaInstancia {
  id: string;
  codigo: string;
  flujoVersionId: string;
  solicitanteId: string;
  estado: Instancia['estado'];
  pasoActual: number;
  datos: DatosInstancia;
  flujoId: string;
  version: number;
  nombre: string;
  familia: 'costo' | 'ingreso';
  tratamientoFiscal: 'iva' | 'sin_iva';
}

/** Valor numérico o de texto de un parámetro: la base lo guarda como `{"v": …}`. */
function escalar(valor: unknown): number | string | null {
  if (typeof valor !== 'object' || valor === null) return null;
  const v = (valor as { v?: unknown }).v;
  return typeof v === 'number' || typeof v === 'string' ? v : null;
}

interface FilaParametro {
  clave: ClaveParametro;
  valor: unknown;
  verificado: boolean | null;
}

async function leerParametrosA(
  cliente: Transaccion,
  fecha: string,
): Promise<Map<ClaveParametro, FilaParametro>> {
  const r = await cliente.query<FilaParametro>(
    `SELECT c.clave, d.valor, d.verificado
       FROM unnest($1::text[]) AS c(clave)
      CROSS JOIN LATERAL parametro_vigente_detalle(c.clave, $2::date) d`,
    [CLAVES_PARAMETROS, fecha],
  );
  return new Map(r.rows.map((f) => [f.clave, f]));
}

/**
 * Parámetros efectivos de Bolivia. Las alícuotas legales y el régimen del IVA siguen a la fecha del
 * documento (rige la norma vigente cuando se emitió). Los parámetros que la empresa puede
 * personalizar (`personalizable`, como el umbral de bancarización) toman el más estricto, según su
 * `sentido`, entre el valor vigente a la fecha del documento y el vigente hoy: así una fecha anterior
 * no sirve para eludir un límite que la empresa endureció después.
 */
export async function cargarParametros(
  cliente: Transaccion,
  fecha: string,
  hoy: string,
): Promise<ParametrosBo> {
  const valores = await leerParametrosA(cliente, fecha);
  if (fecha !== hoy) {
    const actuales = await leerParametrosA(cliente, hoy);
    const defs = await cliente.query<{
      clave: ClaveParametro;
      sentido: 'menor_o_igual' | 'mayor_o_igual' | null;
    }>(
      'SELECT clave, sentido FROM parametro_def WHERE personalizable AND clave = ANY($1::text[])',
      [CLAVES_PARAMETROS],
    );
    for (const { clave, sentido } of defs.rows) {
      const deHoy = actuales.get(clave);
      if (deHoy === undefined) continue;
      const deFecha = valores.get(clave);
      const a = escalar(deFecha?.valor);
      const b = escalar(deHoy.valor);
      if (typeof a !== 'number' || typeof b !== 'number') {
        if (deFecha === undefined) valores.set(clave, deHoy);
        continue;
      }
      const hoyGana =
        sentido === 'menor_o_igual' ? b < a : sentido === 'mayor_o_igual' ? b > a : false;
      if (hoyGana) valores.set(clave, deHoy);
    }
  }
  const numero = (clave: ClaveParametro): number => {
    const v = escalar(valores.get(clave)?.valor);
    if (typeof v !== 'number') {
      throw new ErrorHttp(
        422,
        'Solicitud no válida',
        `No hay un valor vigente del parámetro ${clave} en la fecha del documento.`,
      );
    }
    return v;
  };
  const regimen = escalar(valores.get('regimen_iva')?.valor);
  if (regimen !== 'incluido' && regimen !== 'separado') {
    throw new ErrorHttp(
      422,
      'Solicitud no válida',
      'No hay un valor vigente del parámetro regimen_iva en la fecha del documento.',
    );
  }
  const umbral = numero('umbral_bancarizacion');
  return {
    pb: {
      iva: aPuntosBasicos(numero('iva_alicuota')),
      it: aPuntosBasicos(numero('it_alicuota')),
      retIueBienes: aPuntosBasicos(numero('ret_iue_bienes')),
      retIueServicios: aPuntosBasicos(numero('ret_iue_servicios')),
      retIt: aPuntosBasicos(numero('ret_it')),
    },
    regimenIva: regimen,
    umbralBancarizacion: bsACentavos(umbral),
    // «verificado» es la validación profesional del valor global. Un valor propio de la empresa
    // llega con `verificado` nulo (no aplica) y no se trata como sin validar.
    verificados: Object.fromEntries(
      CLAVES_PARAMETROS.map((c) => [c, valores.get(c)?.verificado ?? true]),
    ) as Record<ClaveParametro, boolean>,
  };
}

export async function cargarMatriz(cliente: Transaccion, hoy: string): Promise<ReglaAutoridad[]> {
  const r = await cliente.query<{
    familia: 'costo' | 'ingreso';
    desde: string;
    hasta: string | null;
    rol: string;
  }>(
    `SELECT ra.familia, ra.desde::text AS desde, ra.hasta::text AS hasta, r.nombre AS rol
       FROM regla_autoridad ra
       JOIN rol r ON r.id = ra.rol_id AND r.empresa_id = ra.empresa_id
      WHERE ra.empresa_id = empresa_actual()
        AND ra.vigente_desde <= $1::date AND (ra.vigente_hasta IS NULL OR ra.vigente_hasta > $1::date)`,
    [hoy],
  );
  return r.rows.map((f) => ({
    familia: f.familia,
    desde: bsACentavos(f.desde),
    hasta: f.hasta === null ? null : bsACentavos(f.hasta),
    rol: f.rol,
  }));
}

/**
 * Carga la instancia, su versión de flujo, sus acciones previas, la matriz vigente y los parámetros
 * a la fecha del documento. Lanza 404 si la instancia no existe en la empresa activa.
 */
export async function cargarContexto(
  cliente: Transaccion,
  instanciaId: string,
  opciones: OpcionesContexto,
): Promise<ContextoEjecucion> {
  const i = await cliente.query<FilaInstancia>(
    `SELECT i.id, i.codigo, i.flujo_version_id AS "flujoVersionId", i.solicitante_id AS "solicitanteId",
            i.estado, i.paso_actual AS "pasoActual", i.datos,
            fv.flujo_id AS "flujoId", fv.version, f.nombre, f.familia,
            f.tratamiento_fiscal AS "tratamientoFiscal"
       FROM instancia i
       JOIN flujo_version fv ON fv.id = i.flujo_version_id AND fv.empresa_id = i.empresa_id
       JOIN flujo f ON f.id = fv.flujo_id AND f.empresa_id = fv.empresa_id
      WHERE i.id = $1 AND i.empresa_id = empresa_actual()
      ${opciones.bloquear ? 'FOR UPDATE OF i' : ''}`,
    [instanciaId],
  );
  const fila = i.rows[0];
  if (fila === undefined) throw new ErrorHttp(404, 'No encontrado');

  const p = await cliente.query<FilaPaso & { id: string }>(
    `SELECT p.id, p.orden, p.nombre, p.tipo, r.nombre AS rol, p.norma,
            p.evidencia_exigida AS "evidenciaExigida", p.regla, p.modo,
            p.autonomia_limite::text AS "autonomiaLimite", p.criterios, p.configuracion
       FROM paso p LEFT JOIN rol r ON r.id = p.rol_id AND r.empresa_id = p.empresa_id
      WHERE p.flujo_version_id = $1 AND p.empresa_id = empresa_actual() ORDER BY p.orden`,
    [fila.flujoVersionId],
  );
  const flujo: FlujoDef = {
    nombre: fila.nombre,
    version: fila.version,
    familia: fila.familia,
    tratamientoFiscal: fila.tratamientoFiscal,
    pasos: p.rows.map(filaAPasoDef),
  };

  const a = await cliente.query<{
    pasoOrden: number | null;
    resultado: string;
    usuarioId: string | null;
    evidencias: unknown;
  }>(
    `SELECT p.orden AS "pasoOrden", a.resultado, a.usuario_id AS "usuarioId", a.datos -> 'evidencias' AS evidencias
       FROM accion a LEFT JOIN paso p ON p.id = a.paso_id AND p.empresa_id = a.empresa_id
      WHERE a.instancia_id = $1 AND a.empresa_id = empresa_actual()
      ORDER BY a.secuencia`,
    [instanciaId],
  );
  const previas: AccionPrevia[] = a.rows.map((f) => ({
    pasoOrden: f.pasoOrden,
    resultado: f.resultado,
    usuarioId: f.usuarioId,
    evidencias: Array.isArray(f.evidencias) ? (f.evidencias as AccionPrevia['evidencias']) : [],
  }));

  const instancia: Instancia = {
    estado: fila.estado,
    pasoActual: fila.pasoActual,
    solicitanteId: fila.solicitanteId,
    datos: fila.datos,
  };
  const parametros = await cargarParametros(cliente, fila.datos.fechaDocumento, opciones.hoy);
  const entorno: Entorno = {
    matriz: await cargarMatriz(cliente, opciones.hoy),
    // Sin agente de IA hasta la fase 6: los topes en 0 impiden que algo se decida solo.
    topeAgenteEmpresa: 0,
    topeAgenteGlobal: 0,
    reglas: crearReglasBolivia(parametros, { exigirVerificados: opciones.exigirVerificados }),
    agente: SIN_AGENTE,
  };
  return {
    instanciaId,
    codigo: fila.codigo,
    flujoId: fila.flujoId,
    flujoVersionId: fila.flujoVersionId,
    version: fila.version,
    flujo,
    instancia,
    previas,
    pasoIds: new Map(p.rows.map((f) => [f.orden, f.id])),
    parametros,
    entorno,
  };
}

export async function nombreDeUsuario(cliente: Transaccion, usuarioId: string): Promise<string> {
  const r = await cliente.query<{ nombre: string }>('SELECT nombre FROM usuario WHERE id = $1', [
    usuarioId,
  ]);
  return r.rows[0]?.nombre ?? '';
}

/** Quién actúa: su nombre y los roles que tiene vigentes hoy en la empresa activa. */
export async function cargarActor(
  cliente: Transaccion,
  usuarioId: string,
  hoy: string,
): Promise<{ usuarioId: string; nombre: string; roles: string[] }> {
  return {
    usuarioId,
    nombre: await nombreDeUsuario(cliente, usuarioId),
    roles: await rolesVigentes(cliente, usuarioId, hoy),
  };
}

interface AccionInsertada {
  id: string;
  huella: string;
}

async function insertarAccion(
  cliente: Transaccion,
  empresaId: string,
  ctx: ContextoEjecucion,
  a: AccionNueva,
): Promise<AccionInsertada> {
  const pasoId = a.pasoOrden === null ? null : (ctx.pasoIds.get(a.pasoOrden) ?? null);
  // `secuencia`, `huella_previa`, `huella` y `creado_en` son obligatorios en la tabla pero los
  // reemplaza el disparador `accion_encadenar`: lo que se envíe aquí se ignora.
  const r = await cliente.query<AccionInsertada>(
    `INSERT INTO accion (empresa_id, secuencia, instancia_id, paso_id, paso_nombre, actor_tipo,
                         usuario_id, rol_nombre, agente_modelo, resultado, fundamento, norma, datos,
                         huella_previa, huella)
     VALUES ($1, 0, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, repeat('0', 64), repeat('0', 64))
     RETURNING id::text AS id, huella`,
    [
      empresaId,
      ctx.instanciaId,
      pasoId,
      a.pasoNombre,
      a.actorTipo,
      a.usuarioId,
      a.rolNombre,
      a.agenteModelo,
      a.resultado,
      a.fundamento,
      a.norma,
      JSON.stringify(a.datos),
    ],
  );
  const fila = r.rows[0];
  if (fila === undefined) throw new Error('la acción insertada no devolvió su id');
  return fila;
}

/** Cierre de una instancia completada: correlativo, acción de sistema y fila de `registro_unificado` (D4). */
async function registrarCierre(
  cliente: Transaccion,
  empresaId: string,
  ctx: ContextoEjecucion,
  datos: DatosInstancia,
  pasoOrden: number,
): Promise<string> {
  const paso = ctx.flujo.pasos.find((p) => p.orden === pasoOrden);
  if (paso === undefined) throw new Error('el paso de registro no existe en la versión del flujo');
  const n = await cliente.query<{ n: number }>("SELECT siguiente_correlativo('registro') AS n");
  const numero = n.rows[0]?.n;
  if (numero === undefined) throw new Error('el correlativo no devolvió número');
  const codigo = `R-${String(numero).padStart(4, '0')}`;
  const c = calcularImpuestos({
    familia: ctx.flujo.familia,
    tratamientoFiscal: ctx.flujo.tratamientoFiscal,
    importe: datos.importe,
    conFactura: datos.conFactura,
    tipoCompra: datos.tipoCompra,
    regimenIva: ctx.parametros.regimenIva,
    pb: ctx.parametros.pb,
  });
  const accion = await insertarAccion(cliente, empresaId, ctx, {
    pasoOrden: paso.orden,
    pasoNombre: paso.nombre,
    actorTipo: 'sistema',
    usuarioId: null,
    rolNombre: null,
    agenteModelo: null,
    resultado: `Registro ${codigo} generado`,
    fundamento: `Fila de ${ctx.flujo.familia} por Bs ${formatearBs(c.total)} lista para el libro mayor.`,
    norma: paso.norma === '' ? null : paso.norma,
    datos: { registro: codigo, ...c },
  });
  const documentoTipo =
    ctx.flujo.tratamientoFiscal === 'iva'
      ? datos.conFactura
        ? 'Factura'
        : 'Sin factura'
      : 'Documento';
  await cliente.query(
    `INSERT INTO registro_unificado
       (empresa_id, codigo, fecha, familia, instancia_id, flujo_version_id, concepto, contraparte,
        documento_tipo, documento_numero, moneda, importe_neto, iva, importe_total, retencion_iue,
        retencion_it, it, importe_liquido, accion_cierre_id, huella_cierre)
     VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8, $9, $10,
             (SELECT moneda FROM empresa WHERE id = $1),
             $11, $12, $13, $14, $15, $16, $17, $18::bigint, $19)`,
    [
      empresaId,
      codigo,
      datos.fechaDocumento,
      ctx.flujo.familia,
      ctx.instanciaId,
      ctx.flujoVersionId,
      paso.configuracion.concepto ?? ctx.flujo.nombre,
      datos.contraparte,
      documentoTipo,
      datos.documentoNumero,
      centavosABsTexto(c.neto),
      centavosABsTexto(c.iva),
      centavosABsTexto(c.total),
      centavosABsTexto(c.retencionIue),
      centavosABsTexto(c.retencionIt),
      centavosABsTexto(c.it),
      centavosABsTexto(c.liquido),
      accion.id,
      accion.huella,
    ],
  );
  return accion.id;
}

export interface ResultadoEjecucion {
  readonly instancia: Instancia;
  readonly pendiente: Pendiente | null;
  /** `accion.id` de las acciones insertadas, en orden (la primera es la de la persona). */
  readonly accionIds: readonly string[];
}

/**
 * Aplica el evento con el motor, inserta sus acciones en orden (y el cierre, si lo hay) y actualiza
 * la instancia. Un error del motor se traduce a 403, 409 o 422 y la transacción se revierte.
 */
export async function aplicarYPersistir(
  cliente: Transaccion,
  empresaId: string,
  ctx: ContextoEjecucion,
  evento: Evento,
): Promise<ResultadoEjecucion> {
  const r = aplicar(ctx.flujo, ctx.instancia, ctx.previas, evento, ctx.entorno);
  if (!r.ok) {
    // El motor usa `correccion_no_permitida` para quien no es el solicitante y para un dato que no se
    // corrige. Lo primero es falta de permiso (403); lo segundo, una solicitud inválida (422).
    if (
      r.error === 'correccion_no_permitida' &&
      evento.tipo === 'corregir' &&
      evento.actor.usuarioId !== ctx.instancia.solicitanteId
    ) {
      throw new ErrorHttp(403, 'Sin permiso', r.mensaje);
    }
    throw traducirErrorMotor(r.error, r.mensaje);
  }
  const accionIds: string[] = [];
  for (const nueva of r.acciones) {
    accionIds.push((await insertarAccion(cliente, empresaId, ctx, nueva)).id);
  }
  if (r.cierre !== null) {
    accionIds.push(
      await registrarCierre(cliente, empresaId, ctx, r.instancia.datos, r.cierre.pasoOrden),
    );
  }
  await cliente.query(
    `UPDATE instancia SET estado = $2, paso_actual = $3, datos = $4::jsonb
      WHERE id = $1 AND empresa_id = empresa_actual()`,
    [
      ctx.instanciaId,
      r.instancia.estado,
      r.instancia.pasoActual,
      JSON.stringify(r.instancia.datos),
    ],
  );
  return { instancia: r.instancia, pendiente: r.pendiente, accionIds };
}

/** Vista de la instancia para la API. */
export function vistaInstancia(
  ctx: ContextoEjecucion,
  instancia: Instancia,
  pendiente: Pendiente | null,
  usuarioId: string,
): Record<string, unknown> {
  const d = instancia.datos;
  return {
    id: ctx.instanciaId,
    codigo: ctx.codigo,
    estado: instancia.estado,
    pasoActual: instancia.pasoActual,
    flujoId: ctx.flujoId,
    version: ctx.version,
    esSolicitante: instancia.solicitanteId === usuarioId,
    // Lo que se aprueba, a la vista del aprobador. El importe va en Bs como texto.
    datos: {
      descripcion: d.descripcion,
      contraparte: d.contraparte,
      importe: centavosABsTexto(d.importe),
      documentoNumero: d.documentoNumero,
      fechaDocumento: d.fechaDocumento,
      medioPago: d.medioPago,
      conFactura: d.conFactura,
      tipoCompra: d.tipoCompra,
    },
    pendiente,
  };
}

interface FilaAccion {
  secuencia: string;
  paso: string;
  actorTipo: 'persona' | 'sistema' | 'agente';
  actor: string | null;
  rol: string | null;
  resultado: string;
  fundamento: string | null;
  norma: string | null;
  creadoEn: string;
  huellaPrevia: string;
  huella: string;
  evidencias: unknown;
}

/** Acciones de la instancia (o solo las indicadas por `accion.id`), en orden de secuencia. */
export async function leerAcciones(
  cliente: Transaccion,
  instanciaId: string,
  ids: readonly string[] | null,
): Promise<Record<string, unknown>[]> {
  const r = await cliente.query<FilaAccion>(
    `SELECT a.secuencia::text AS secuencia, a.paso_nombre AS paso, a.actor_tipo AS "actorTipo",
            u.nombre AS actor, a.rol_nombre AS rol, a.resultado, a.fundamento, a.norma,
            to_char(a.creado_en AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "creadoEn",
            a.huella_previa AS "huellaPrevia", a.huella, a.datos -> 'evidencias' AS evidencias
       FROM accion a LEFT JOIN usuario u ON u.id = a.usuario_id
      WHERE a.instancia_id = $1 AND a.empresa_id = empresa_actual()
        AND ($2::bigint[] IS NULL OR a.id = ANY($2::bigint[]))
      ORDER BY a.secuencia`,
    [instanciaId, ids === null ? null : [...ids]],
  );
  return r.rows.map((f) => {
    const salida: Record<string, unknown> = {
      secuencia: Number(f.secuencia),
      paso: f.paso,
      actorTipo: f.actorTipo,
      resultado: f.resultado,
      creadoEn: f.creadoEn,
      huellaPrevia: f.huellaPrevia,
      huella: f.huella,
      evidencias: Array.isArray(f.evidencias) ? f.evidencias : [],
    };
    if (f.actor !== null) salida.actor = f.actor;
    if (f.rol !== null) salida.rol = f.rol;
    if (f.fundamento !== null) salida.fundamento = f.fundamento;
    if (f.norma !== null) salida.norma = f.norma;
    return salida;
  });
}
