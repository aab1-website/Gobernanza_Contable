import type { FastifyInstance, FastifyRequest } from 'fastify';
import { pendienteDe, type DatosInstancia, type Evento } from '@gobernanza/motor';
import { z } from 'zod';
import type { BaseDatos, Transaccion } from '../base-datos.js';
import type { Configuracion } from '../config.js';
import { bsACentavos } from '../dinero.js';
import {
  aplicarYPersistir,
  cargarActor,
  cargarContexto,
  leerAcciones,
  vistaInstancia,
  type OpcionesContexto,
} from '../ejecucion.js';
import { ErrorHttp } from '../errores-bd.js';
import { exigirEmpresaActiva } from '../empresa-activa.js';
import { fechaHoyLaPaz } from '../fecha.js';
import { buscarClave, guardarClave, leerIdempotencia, type Idempotencia } from '../idempotencia.js';
import { contextoEmpresa, esquemaFecha, esquemaUuid, validar } from './comun.js';

// Ejecución de instancias: iniciar, consultar, ejecutar pasos manuales, decidir y corregir. Cada
// escritura es UNA transacción: bloquea la instancia (`FOR UPDATE`), carga el contexto, aplica el
// motor, inserta las acciones en orden y guarda la clave de idempotencia. Quien inicia es el
// solicitante: `solicitante_id` es siempre la persona autenticada, nunca un dato del cuerpo.

const texto = (max: number) => z.string().trim().min(1).max(max);

const esquemaImporte = z
  .number()
  .positive()
  .refine(
    (n) => {
      try {
        bsACentavos(n);
        return true;
      } catch {
        return false;
      }
    },
    { message: 'debe ser un importe en Bs con hasta 2 decimales' },
  );

const esquemaInstancia = z.object({
  flujoId: esquemaUuid,
  descripcion: texto(500),
  contraparte: texto(200),
  importe: esquemaImporte,
  documentoNumero: texto(100).optional(),
  medioPago: z.enum(['transferencia', 'cheque', 'efectivo']).optional(),
  // Sin indicar, se asume con factura (como el prototipo); la regla de documento lo verifica.
  conFactura: z.boolean().default(true),
  // Sin indicar, hoy en La Paz (se aplica después de calcular la huella de idempotencia).
  fechaDocumento: esquemaFecha.optional(),
  tipoCompra: z.enum(['bien', 'servicio']).optional(),
  // Falla cerrada: lo que no se declara, no se da por cumplido.
  contraparteVerificada: z.boolean().default(false),
  dentroPresupuesto: z.boolean().default(false),
});

const esquemaEvidencia = z.object({
  tipo: texto(60),
  nombre: texto(200),
  sha256: z.string().regex(/^[0-9a-f]{64}$/, 'debe ser un SHA-256 en hexadecimal minúscula'),
});

const esquemaPasoManual = z.object({
  nota: z.string().trim().min(1).max(2000).optional(),
  // D5: solo metadatos; el archivo y su almacenamiento llegan en la fase 5.
  evidencias: z.array(esquemaEvidencia).max(20).default([]),
});

const esquemaDecision = z.object({
  aprobar: z.boolean(),
  fundamento: z.string().min(10).max(4000),
});

const esquemaCorreccion = z.object({
  cambios: z.strictObject({
    documentoNumero: texto(100).nullable().optional(),
    medioPago: z.enum(['transferencia', 'cheque', 'efectivo']).nullable().optional(),
    contraparteVerificada: z.boolean().optional(),
    dentroPresupuesto: z.boolean().optional(),
  }),
  fundamento: z.string().min(10).max(4000),
});

function idDeInstancia(solicitud: FastifyRequest): string {
  const r = esquemaUuid.safeParse((solicitud.params as { instanciaId?: unknown }).instanciaId);
  if (!r.success) throw new ErrorHttp(404, 'No encontrado');
  return r.data;
}

export const MENSAJE_SIN_SEGUNDO_FACTOR = 'Se requiere verificación en dos pasos';
export const MENSAJE_SEGUNDO_FACTOR_ANTIGUO = 'Vuelva a verificar en dos pasos';
const MAXIMO_EDAD_SESION_SEGUNDOS = 12 * 3600;

export function registrarRutasInstancias(
  v1: FastifyInstance,
  { baseDatos, config }: { baseDatos: BaseDatos; config: Configuracion },
): void {
  const exigirVerificados = config.ambiente === 'production';
  const opciones = (bloquear: boolean, hoy: string): OpcionesContexto => ({
    bloquear,
    exigirVerificados,
    hoy,
  });

  // Aplica un evento de la persona a una instancia existente y responde con la primera acción
  // insertada (la de la persona). Con la misma Idempotency-Key devuelve esa acción leída de nuevo.
  async function escribirAccion<E extends z.ZodType>(
    solicitud: FastifyRequest,
    operacion: string,
    esquema: E,
    armar: (entrada: z.output<E>, actor: Awaited<ReturnType<typeof cargarActor>>) => Evento,
  ): Promise<Record<string, unknown>> {
    const { usuarioId, empresaId } = contextoEmpresa(solicitud);
    const hoy = fechaHoyLaPaz();
    return baseDatos.enTransaccionDeEmpresa(empresaId, usuarioId, async (cliente) => {
      const instanciaId = idDeInstancia(solicitud);
      const entrada = validar(esquema, solicitud.body);
      const idem = leerIdempotencia(solicitud, operacion, { instanciaId, entrada });
      const ctx = await cargarContexto(cliente, instanciaId, opciones(true, hoy));
      if (idem !== null) {
        const previa = await buscarClave(cliente, idem);
        if (previa?.recursoId != null) {
          const [accion] = await leerAcciones(cliente, instanciaId, [previa.recursoId]);
          if (accion !== undefined) return accion;
        }
      }
      const actor = await cargarActor(cliente, usuarioId, hoy);
      const r = await aplicarYPersistir(cliente, empresaId, ctx, armar(entrada, actor));
      const primera = r.accionIds[0];
      if (primera === undefined) throw new Error('el evento no generó acciones');
      if (idem !== null) {
        await guardarClave(cliente, empresaId, usuarioId, idem, 201, 'accion', primera);
      }
      const [accion] = await leerAcciones(cliente, instanciaId, [primera]);
      if (accion === undefined) throw new Error('la acción insertada no se pudo leer');
      return accion;
    });
  }

  async function vistaGuardada(
    cliente: Transaccion,
    instanciaId: string,
    hoy: string,
  ): Promise<Record<string, unknown>> {
    const ctx = await cargarContexto(cliente, instanciaId, opciones(false, hoy));
    return vistaInstancia(
      ctx,
      ctx.instancia,
      pendienteDe(ctx.flujo, ctx.instancia, ctx.previas, ctx.entorno),
    );
  }

  v1.post('/instancias', { preHandler: exigirEmpresaActiva }, async (solicitud, respuesta) => {
    const { usuarioId, empresaId } = contextoEmpresa(solicitud);
    const hoy = fechaHoyLaPaz();
    const cuerpo = await baseDatos.enTransaccionDeEmpresa(empresaId, usuarioId, async (cliente) => {
      const entrada = validar(esquemaInstancia, solicitud.body);
      // La fecha del documento rige los parámetros: una fecha futura no es válida.
      if (entrada.fechaDocumento !== undefined && entrada.fechaDocumento > hoy) {
        throw new ErrorHttp(422, 'Solicitud no válida', 'La solicitud no cumple el esquema.', [
          'fechaDocumento: no puede ser posterior a hoy',
        ]);
      }
      const idem: Idempotencia | null = leerIdempotencia(solicitud, 'iniciarInstancia', entrada);
      if (idem !== null) {
        const previa = await buscarClave(cliente, idem);
        if (previa?.recursoId != null) return vistaGuardada(cliente, previa.recursoId, hoy);
      }

      // Versión vigente: la última publicada. La instancia la conserva aunque se publique otra.
      const v = await cliente.query<{ id: string | null }>(
        `SELECT fv.id
           FROM flujo f
           LEFT JOIN flujo_version fv ON fv.flujo_id = f.id AND fv.empresa_id = f.empresa_id
                                     AND fv.publicada_en IS NOT NULL
          WHERE f.id = $1 AND f.empresa_id = empresa_actual()
          ORDER BY fv.version DESC NULLS LAST LIMIT 1`,
        [entrada.flujoId],
      );
      const fila = v.rows[0];
      if (fila === undefined) throw new ErrorHttp(404, 'No encontrado');
      if (fila.id === null) {
        throw new ErrorHttp(422, 'Solicitud no válida', 'El flujo no tiene una versión publicada.');
      }

      const datos: DatosInstancia = {
        descripcion: entrada.descripcion,
        contraparte: entrada.contraparte,
        // Los importes de la instancia, como en el motor, van en centavos enteros.
        importe: bsACentavos(entrada.importe),
        documentoNumero: entrada.documentoNumero ?? null,
        fechaDocumento: entrada.fechaDocumento ?? hoy,
        medioPago: entrada.medioPago ?? null,
        conFactura: entrada.conFactura,
        tipoCompra: entrada.tipoCompra ?? null,
        contraparteVerificada: entrada.contraparteVerificada,
        dentroPresupuesto: entrada.dentroPresupuesto,
      };
      const n = await cliente.query<{ n: number }>(
        "SELECT siguiente_correlativo('instancia') AS n",
      );
      const numero = n.rows[0]?.n;
      if (numero === undefined) throw new Error('el correlativo no devolvió número');
      const creada = await cliente.query<{ id: string }>(
        `INSERT INTO instancia (empresa_id, codigo, flujo_version_id, solicitante_id, paso_actual, datos)
         VALUES ($1, $2, $3, $4,
                 coalesce((SELECT min(orden) FROM paso WHERE flujo_version_id = $3 AND empresa_id = $1), 1),
                 $5::jsonb)
         RETURNING id`,
        [
          empresaId,
          `I-${String(numero).padStart(4, '0')}`,
          fila.id,
          usuarioId,
          JSON.stringify(datos),
        ],
      );
      const instanciaId = creada.rows[0]?.id;
      if (instanciaId === undefined) throw new Error('la instancia creada no devolvió su id');

      const ctx = await cargarContexto(cliente, instanciaId, opciones(true, hoy));
      const actor = await cargarActor(cliente, usuarioId, hoy);
      const r = await aplicarYPersistir(cliente, empresaId, ctx, { tipo: 'iniciar', actor });
      if (idem !== null) {
        await guardarClave(cliente, empresaId, usuarioId, idem, 201, 'instancia', instanciaId);
      }
      return vistaInstancia(ctx, r.instancia, r.pendiente);
    });
    return respuesta.code(201).send(cuerpo);
  });

  v1.get('/instancias/:instanciaId', { preHandler: exigirEmpresaActiva }, async (solicitud) => {
    const { usuarioId, empresaId } = contextoEmpresa(solicitud);
    const hoy = fechaHoyLaPaz();
    return baseDatos.enTransaccionDeEmpresa(empresaId, usuarioId, async (cliente) =>
      vistaGuardada(cliente, idDeInstancia(solicitud), hoy),
    );
  });

  v1.get(
    '/instancias/:instanciaId/acciones',
    { preHandler: exigirEmpresaActiva },
    async (solicitud) => {
      const { usuarioId, empresaId } = contextoEmpresa(solicitud);
      return baseDatos.enTransaccionDeEmpresa(empresaId, usuarioId, async (cliente) => {
        const instanciaId = idDeInstancia(solicitud);
        const existe = await cliente.query(
          'SELECT 1 FROM instancia WHERE id = $1 AND empresa_id = empresa_actual()',
          [instanciaId],
        );
        if ((existe.rowCount ?? 0) === 0) throw new ErrorHttp(404, 'No encontrado');
        return leerAcciones(cliente, instanciaId, null);
      });
    },
  );

  v1.post(
    '/instancias/:instanciaId/acciones',
    { preHandler: exigirEmpresaActiva },
    async (solicitud, respuesta) => {
      const cuerpo = await escribirAccion(
        solicitud,
        'ejecutarPasoManual',
        esquemaPasoManual,
        (e, actor) => ({
          tipo: 'ejecutar_manual',
          actor,
          nota: e.nota ?? null,
          evidencias: e.evidencias,
        }),
      );
      return respuesta.code(201).send(cuerpo);
    },
  );

  v1.post(
    '/instancias/:instanciaId/decisiones',
    { preHandler: exigirEmpresaActiva },
    async (solicitud, respuesta) => {
      // D2: decidir exige haber iniciado sesión con un segundo factor TOTP. Se comprueba antes de
      // tocar la base: sin él, ni siquiera se evalúa la decisión.
      if (solicitud.segundoFactor !== 'totp') {
        throw new ErrorHttp(403, 'Sin permiso', MENSAJE_SIN_SEGUNDO_FACTOR);
      }
      // El segundo factor debe ser reciente: la sesión no puede tener más de 12 horas (`auth_time`).
      if (
        solicitud.authTime === null ||
        Date.now() / 1000 - solicitud.authTime > MAXIMO_EDAD_SESION_SEGUNDOS
      ) {
        throw new ErrorHttp(403, 'Sin permiso', MENSAJE_SEGUNDO_FACTOR_ANTIGUO);
      }
      const cuerpo = await escribirAccion(solicitud, 'decidir', esquemaDecision, (e, actor) => ({
        tipo: 'decidir',
        actor,
        aprobar: e.aprobar,
        fundamento: e.fundamento,
      }));
      return respuesta.code(201).send(cuerpo);
    },
  );

  v1.post(
    '/instancias/:instanciaId/correcciones',
    { preHandler: exigirEmpresaActiva },
    async (solicitud, respuesta) => {
      const cuerpo = await escribirAccion(
        solicitud,
        'corregir',
        esquemaCorreccion,
        (e, actor): Evento => {
          // Con `exactOptionalPropertyTypes`, solo se pasan las claves indicadas.
          const cambios: Extract<Evento, { tipo: 'corregir' }>['cambios'] = {};
          if (e.cambios.documentoNumero !== undefined) {
            cambios.documentoNumero = e.cambios.documentoNumero;
          }
          if (e.cambios.medioPago !== undefined) cambios.medioPago = e.cambios.medioPago;
          if (e.cambios.contraparteVerificada !== undefined) {
            cambios.contraparteVerificada = e.cambios.contraparteVerificada;
          }
          if (e.cambios.dentroPresupuesto !== undefined) {
            cambios.dentroPresupuesto = e.cambios.dentroPresupuesto;
          }
          return { tipo: 'corregir', actor, cambios, fundamento: e.fundamento };
        },
      );
      return respuesta.code(201).send(cuerpo);
    },
  );
}
