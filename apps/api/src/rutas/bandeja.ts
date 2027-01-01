import type { FastifyInstance } from 'fastify';
import {
  SIN_AGENTE,
  pendienteDe,
  type Entorno,
  type FlujoDef,
  type Instancia,
  type PasoDef,
  type Pendiente,
  type PuertoReglas,
} from '@gobernanza/motor';
import { z } from 'zod';
import { rolesVigentes } from '../autorizacion.js';
import type { BaseDatos, Transaccion } from '../base-datos.js';
import { centavosABsTexto } from '../dinero.js';
import { cargarMatriz } from '../ejecucion.js';
import { exigirEmpresaActiva } from '../empresa-activa.js';
import { ErrorHttp } from '../errores-bd.js';
import { contextoEmpresa, validar } from './comun.js';
import { filaAPasoDef, type FilaPaso } from './diseno.js';

// Bandeja de la empresa (bloque 20, D-e4 a): `GET /instancias`. Todos los miembros activos de la
// empresa ven todas sus instancias; `meCorresponde` es solo indicativo (el servidor decide al
// ejecutar el paso). El cálculo es de solo lectura y no evalúa reglas: `pendienteDe` no las usa.

const TAMANO_LOTE = 100;
// Tope de lotes por solicitud en la vista `pendientes`: si casi nada le corresponde a la persona, la
// lectura se corta a 1.000 filas y la página sale incompleta, con el cursor de la última fila leída.
const MAXIMO_LOTES = 10;
const ESTADOS = ['en_curso', 'bloqueada', 'rechazada', 'completada'] as const;
type Estado = (typeof ESTADOS)[number];

const esquemaConsulta = z.object({
  vista: z.enum(['pendientes', 'todas']).default('pendientes'),
  estado: z.enum(ESTADOS).optional(),
  cursor: z.string().min(1).max(200).optional(),
  limite: z.coerce.number().int().min(1).max(50).default(20),
});

const ISO_MICROSEGUNDOS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

interface Cursor {
  /** `creado_en` en ISO con microsegundos (UTC). */
  readonly c: string;
  readonly i: string;
}

function codificarCursor(c: Cursor): string {
  return Buffer.from(JSON.stringify({ c: c.c, i: c.i }), 'utf8').toString('base64url');
}

function decodificarCursor(texto: string): Cursor {
  const invalido = new ErrorHttp(422, 'Solicitud no válida', 'La solicitud no cumple el esquema.', [
    'cursor: debe ser el cursor devuelto por la lista',
  ]);
  if (!/^[A-Za-z0-9_-]+$/.test(texto)) throw invalido;
  let crudo: unknown;
  try {
    crudo = JSON.parse(Buffer.from(texto, 'base64url').toString('utf8'));
  } catch {
    throw invalido;
  }
  const r = z
    .strictObject({
      c: z.string().regex(ISO_MICROSEGUNDOS),
      i: z.guid(),
    })
    .safeParse(crudo);
  if (!r.success) throw invalido;
  return { c: r.data.c, i: r.data.i.toLowerCase() };
}

// `pendienteDe` no evalúa reglas (solo `aplicar` lo hace); si algún día lo hiciera, la bandeja
// fallaría en voz alta en vez de decidir sin ellas.
const SIN_REGLAS: PuertoReglas = {
  evaluar() {
    throw new Error('la bandeja no evalúa reglas');
  },
};

interface FilaInstancia {
  id: string;
  codigo: string;
  estado: Estado;
  pasoActual: number;
  datos: Instancia['datos'];
  solicitanteId: string;
  solicitante: string | null;
  flujoVersionId: string;
  flujoId: string;
  version: number;
  flujo: string;
  familia: FlujoDef['familia'];
  tratamientoFiscal: FlujoDef['tratamientoFiscal'];
  creadoEn: string;
}

interface Resumen {
  id: string;
  codigo: string;
  flujoId: string;
  flujo: string;
  version: number;
  estado: Estado;
  pasoActual: number;
  pasoNombre: string;
  descripcion: string;
  contraparte: string;
  importe: string;
  solicitante: string;
  esSolicitante: boolean;
  creadoEn: string;
  pendiente: Pendiente | null;
  meCorresponde: boolean;
}

/** El paso actual de la fila, si es un pago que espera a alguien con un rol de la persona. */
function esperaPago(
  fila: FilaInstancia,
  pasos: readonly PasoDef[],
  roles: readonly string[],
): boolean {
  if (fila.estado !== 'en_curso') return false;
  const paso = pasos.find((p) => p.orden === fila.pasoActual);
  if (paso?.tipo !== 'manual' || paso.configuracion.pago !== true) return false;
  return paso.rol !== null && roles.includes(paso.rol);
}

/** Indicativo: si la persona podría actuar ahora sobre la instancia. */
function meCorresponde(
  fila: FilaInstancia,
  pendiente: Pendiente | null,
  usuarioId: string,
  roles: readonly string[],
  pagoVedado: boolean,
): boolean {
  const soyElSolicitante = fila.solicitanteId === usuarioId;
  // Una instancia bloqueada la retoma quien la solicitó (corrección).
  if (fila.estado === 'bloqueada') return soyElSolicitante;
  if (fila.estado !== 'en_curso' || pendiente === null || pendiente.bloqueo !== null) return false;
  if (pendiente.rolExigido === null || !roles.includes(pendiente.rolExigido)) return false;
  if (pendiente.tipo === 'manual') return !pagoVedado;
  return !soyElSolicitante;
}

export function registrarRutasBandeja(
  v1: FastifyInstance,
  { baseDatos, hoy: fechaHoy }: { baseDatos: BaseDatos; hoy: () => string },
): void {
  v1.get('/instancias', { preHandler: exigirEmpresaActiva }, async (solicitud) => {
    const { usuarioId, empresaId } = contextoEmpresa(solicitud);
    const consulta = validar(esquemaConsulta, solicitud.query);
    if (consulta.estado !== undefined && consulta.vista !== 'todas') {
      throw new ErrorHttp(422, 'Solicitud no válida', 'La solicitud no cumple el esquema.', [
        'estado: solo se admite con vista=todas',
      ]);
    }
    const cursor = consulta.cursor === undefined ? null : decodificarCursor(consulta.cursor);
    const hoy = fechaHoy();
    return baseDatos.enTransaccionDeEmpresa(empresaId, usuarioId, (cliente) =>
      armarBandeja(cliente, { usuarioId, hoy, consulta, cursor }),
    );
  });
}

async function armarBandeja(
  cliente: Transaccion,
  {
    usuarioId,
    hoy,
    consulta,
    cursor,
  }: {
    usuarioId: string;
    hoy: string;
    consulta: z.output<typeof esquemaConsulta>;
    cursor: Cursor | null;
  },
): Promise<{
  elementos: Resumen[];
  siguienteCursor: string | null;
  totales: { enCurso: number; bloqueadas: number; rechazadas: number; completadas: number };
}> {
  const pendientes = consulta.vista === 'pendientes';
  // `pendientes`: de la más antigua a la más reciente; `todas`: de la más reciente a la más antigua.
  const direccion = pendientes ? 'ASC' : 'DESC';
  const comparador = pendientes ? '>' : '<';
  const roles = await rolesVigentes(cliente, usuarioId, hoy);
  const entorno: Entorno = {
    matriz: await cargarMatriz(cliente, hoy),
    // Sin agente de IA hasta la fase 6, igual que `cargarContexto`.
    topeAgenteEmpresa: 0,
    topeAgenteGlobal: 0,
    reglas: SIN_REGLAS,
    agente: SIN_AGENTE,
  };

  const pasosPorVersion = new Map<string, readonly PasoDef[]>();
  const reunidos: Resumen[] = [];
  // Últimas coordenadas leídas por cada elemento reunido, para el cursor de la página.
  const posiciones: Cursor[] = [];
  let desde = cursor;
  let agotado = false;
  let lotes = 0;

  while (!agotado && reunidos.length <= consulta.limite && lotes < MAXIMO_LOTES) {
    lotes += 1;
    const r = await cliente.query<FilaInstancia>(
      // `direccion` y `comparador` son constantes del código, nunca datos de la solicitud.
      `SELECT i.id, i.codigo, i.estado, i.paso_actual AS "pasoActual", i.datos,
              i.solicitante_id AS "solicitanteId", u.nombre AS solicitante,
              i.flujo_version_id AS "flujoVersionId", fv.flujo_id AS "flujoId", fv.version,
              f.nombre AS flujo, f.familia, f.tratamiento_fiscal AS "tratamientoFiscal",
              to_char(i.creado_en AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "creadoEn"
         FROM instancia i
         JOIN flujo_version fv ON fv.id = i.flujo_version_id AND fv.empresa_id = i.empresa_id
         JOIN flujo f ON f.id = fv.flujo_id AND f.empresa_id = fv.empresa_id
         LEFT JOIN usuario u ON u.id = i.solicitante_id
        WHERE i.empresa_id = empresa_actual()
          AND ($1::boolean = false OR i.estado IN ('en_curso', 'bloqueada'))
          AND ($2::text IS NULL OR i.estado::text = $2::text)
          AND ($3::text IS NULL OR (i.creado_en, i.id) ${comparador} ($3::timestamptz, $4::uuid))
        ORDER BY i.creado_en ${direccion}, i.id ${direccion}
        LIMIT $5`,
      [
        pendientes,
        consulta.estado ?? null,
        desde?.c ?? null,
        desde?.i ?? null,
        // En `todas` no hace falta más que una fila de sobra; en `pendientes` se filtra en memoria.
        pendientes ? TAMANO_LOTE : consulta.limite + 1,
      ],
    );
    const filas = r.rows;
    agotado = filas.length < (pendientes ? TAMANO_LOTE : consulta.limite + 1);

    // Los pasos de las versiones distintas del lote, en UNA consulta.
    const faltan = [...new Set(filas.map((f) => f.flujoVersionId))].filter(
      (id) => !pasosPorVersion.has(id),
    );
    if (faltan.length > 0) {
      const p = await cliente.query<FilaPaso & { flujoVersionId: string }>(
        `SELECT p.flujo_version_id AS "flujoVersionId", p.orden, p.nombre, p.tipo, r.nombre AS rol,
                p.norma, p.evidencia_exigida AS "evidenciaExigida", p.regla, p.modo,
                p.autonomia_limite::text AS "autonomiaLimite", p.criterios, p.configuracion
           FROM paso p LEFT JOIN rol r ON r.id = p.rol_id AND r.empresa_id = p.empresa_id
          WHERE p.flujo_version_id = ANY($1::uuid[]) AND p.empresa_id = empresa_actual()
          ORDER BY p.flujo_version_id, p.orden`,
        [faltan],
      );
      for (const id of faltan) {
        pasosPorVersion.set(id, p.rows.filter((f) => f.flujoVersionId === id).map(filaAPasoDef));
      }
    }

    // Segregación de funciones en el pago (la impone el motor): quien aprobó una decisión de la
    // instancia no la paga. Una sola consulta por lote, solo para las que esperan un pago.
    const porPagar = filas.filter(
      (f) =>
        f.solicitanteId !== usuarioId &&
        esperaPago(f, pasosPorVersion.get(f.flujoVersionId) ?? [], roles),
    );
    const aprobadas = new Set<string>();
    if (porPagar.length > 0) {
      const a = await cliente.query<{ instanciaId: string }>(
        `SELECT DISTINCT a.instancia_id AS "instanciaId"
           FROM accion a JOIN paso p ON p.id = a.paso_id AND p.empresa_id = a.empresa_id
          WHERE a.empresa_id = empresa_actual() AND a.instancia_id = ANY($1::uuid[])
            AND a.usuario_id = $2 AND a.resultado = 'Aprobado' AND p.tipo = 'decision'`,
        [porPagar.map((f) => f.id), usuarioId],
      );
      for (const f of a.rows) aprobadas.add(f.instanciaId);
    }

    for (const fila of filas) {
      desde = { c: fila.creadoEn, i: fila.id };
      const pasos = pasosPorVersion.get(fila.flujoVersionId) ?? [];
      const flujo: FlujoDef = {
        nombre: fila.flujo,
        version: fila.version,
        familia: fila.familia,
        tratamientoFiscal: fila.tratamientoFiscal,
        pasos,
      };
      const instancia: Instancia = {
        estado: fila.estado,
        pasoActual: fila.pasoActual,
        solicitanteId: fila.solicitanteId,
        datos: fila.datos,
      };
      const pendiente = pendienteDe(flujo, instancia, [], entorno);
      const pagoVedado =
        esperaPago(fila, pasos, roles) &&
        (fila.solicitanteId === usuarioId || aprobadas.has(fila.id));
      const corresponde = meCorresponde(fila, pendiente, usuarioId, roles, pagoVedado);
      if (pendientes && !corresponde) continue;
      reunidos.push({
        id: fila.id,
        codigo: fila.codigo,
        flujoId: fila.flujoId,
        flujo: fila.flujo,
        version: fila.version,
        estado: fila.estado,
        pasoActual: fila.pasoActual,
        pasoNombre: pasos.find((p) => p.orden === fila.pasoActual)?.nombre ?? '',
        descripcion: fila.datos.descripcion,
        contraparte: fila.datos.contraparte,
        importe: centavosABsTexto(fila.datos.importe),
        solicitante: fila.solicitante ?? '',
        esSolicitante: fila.solicitanteId === usuarioId,
        creadoEn: fila.creadoEn,
        pendiente,
        meCorresponde: corresponde,
      });
      posiciones.push({ c: fila.creadoEn, i: fila.id });
      if (reunidos.length > consulta.limite) break;
    }
  }

  const hayMas = reunidos.length > consulta.limite;
  const pagina = reunidos.slice(0, consulta.limite);
  const ultima = posiciones[consulta.limite - 1];
  // Tope de lotes alcanzado sin llenar la página: se continúa desde la última fila leída.
  const cursorDeTope = !hayMas && !agotado && desde !== null ? codificarCursor(desde) : null;
  const t = await cliente.query<{ estado: Estado; n: string }>(
    `SELECT estado, count(*)::text AS n FROM instancia
      WHERE empresa_id = empresa_actual() GROUP BY estado`,
  );
  const cuenta = (e: Estado): number => Number(t.rows.find((f) => f.estado === e)?.n ?? 0);
  return {
    elementos: pagina,
    siguienteCursor: hayMas && ultima !== undefined ? codificarCursor(ultima) : cursorDeTope,
    totales: {
      enCurso: cuenta('en_curso'),
      bloqueadas: cuenta('bloqueada'),
      rechazadas: cuenta('rechazada'),
      completadas: cuenta('completada'),
    },
  };
}
