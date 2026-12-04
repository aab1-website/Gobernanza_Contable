import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import { SinAccesoEmpresa, type BaseDatos } from './base-datos.js';
import type { Configuracion } from './config.js';
import { ErrorHttp, traducirErrorBd } from './errores-bd.js';
import { registrarAppCheck, type VerificadorAppCheck } from './app-check.js';
import { registrarIdentidad, type VerificadorIdentidad } from './identidad.js';
import {
  crearLimitadorIp,
  registrarLimitesCupos,
  registrarLimitesIp,
  type LimitadorIp,
} from './limites.js';
import { fechaHoyLaPaz } from './fecha.js';
import { registrarRutasBandeja } from './rutas/bandeja.js';
import { registrarRutasDiseno } from './rutas/diseno.js';
import { registrarRutasGobernanza } from './rutas/gobernanza.js';
import { registrarRutasMatriz } from './rutas/matriz.js';
import { registrarRutasPersonas } from './rutas/personas.js';
import { registrarRutasIntegridad } from './rutas/integridad.js';
import { registrarRutasInstancias } from './rutas/instancias.js';
import { registrarRutasParametros } from './rutas/parametros.js';

// API REST en Fastify para Cloud Run (fase 1, bloques 5 y 6). Infraestructura pública (la raíz, la
// salud y la versión, marcadas `config: { publica: true }`, igual que `security: []` en el
// contrato) e identidad: toda otra ruta exige el token de ID de la persona (src/identidad.ts).
// Los endpoints de negocio llegan en la fase 2.
// No se usa /healthz: Cloud Run reserva las rutas que terminan en «z».

const TIPO_PROBLEMA = 'application/problem+json; charset=utf-8';

// La API no sirve HTML: la política más cerrada posible. HSTS y el resto los exige la prueba de
// humo del estándar (SeguridadGeneral/02-pipelines/workflows/_reusable-dast.yml).
const CABECERAS_SEGURIDAD: Readonly<Record<string, string>> = {
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'geolocation=(), camera=(), microphone=()',
  'cache-control': 'no-store',
};

export interface DependenciasApp {
  readonly config: Configuracion;
  readonly baseDatos: BaseDatos;
  readonly verificador: VerificadorIdentidad;
  /** Verificador de App Check; obligatorio si `config.appCheck.modo` no es `apagado`. */
  readonly verificadorAppCheck?: VerificadorAppCheck;
  /** Limitador por IP; solo las pruebas lo sustituyen (reloj o ventana propios). */
  readonly limitadorIp?: LimitadorIp;
  /** Nivel y destino de los registros; en las pruebas se fija a «silent». */
  readonly nivelRegistro?: string;
  /** Fecha de hoy en La Paz (`AAAA-MM-DD`) de las rutas de `/instancias` (nada más la usa); solo las pruebas la sustituyen, para simular otro día. */
  readonly hoy?: () => string;
}

interface Problema {
  type: string;
  title: string;
  status: number;
  detail?: string;
  errores?: readonly string[];
}

export function construirApp(dependencias: DependenciasApp): FastifyInstance {
  const { config, baseDatos } = dependencias;

  const app = Fastify({
    // Registros JSON de una línea, con la severidad que entiende Cloud Logging. Solo se
    // registran método, ruta sin parámetros de consulta, estado y duración: ni cabeceras, ni
    // cuerpos, ni IP, para no guardar datos personales ni tokens.
    logger: {
      level: dependencias.nivelRegistro ?? config.nivelRegistro,
      messageKey: 'message',
      formatters: { level: (etiqueta) => ({ severity: etiqueta.toUpperCase() }) },
      serializers: {
        req: (req) => ({ method: req.method, url: (req.url ?? '').split('?')[0] ?? '' }),
        res: (res) => ({ statusCode: res.statusCode }),
        err: (error) => ({ type: error.name, message: error.message, stack: error.stack ?? '' }),
      },
    },
    // Cierre ordenado: al cerrar se cortan las conexiones inactivas keep-alive.
    forceCloseConnections: 'idle',
  });

  app.addHook('onSend', async (_solicitud, respuesta, carga) => {
    for (const [nombre, valor] of Object.entries(CABECERAS_SEGURIDAD)) {
      void respuesta.header(nombre, valor);
    }
    return carga;
  });

  // Orden de los ganchos `onRequest`: primero el límite por IP (una IP limitada no gasta
  // verificaciones), luego App Check y por último la identidad. Los cupos de la base van en
  // `preHandler`, ya con la persona autenticada.
  if (config.limitesTasa) {
    registrarLimitesIp(app, {
      limitador: dependencias.limitadorIp ?? crearLimitadorIp(),
      ipSaltosProxy: config.ipSaltosProxy,
    });
  }
  registrarAppCheck(app, {
    modo: config.appCheck.modo,
    verificador: dependencias.verificadorAppCheck ?? null,
  });
  registrarIdentidad(app, { verificador: dependencias.verificador, baseDatos });
  if (config.limitesTasa) registrarLimitesCupos(app, { baseDatos });

  app.addHook('onClose', async () => {
    await baseDatos.cerrar();
  });

  function problema(estado: number, titulo: string, detalle?: string): Problema {
    const cuerpo: Problema = { type: 'about:blank', title: titulo, status: estado };
    if (detalle !== undefined) cuerpo.detail = detalle;
    return cuerpo;
  }

  app.setNotFoundHandler(async (_solicitud, respuesta) => {
    return respuesta.code(404).type(TIPO_PROBLEMA).send(problema(404, 'No encontrado'));
  });

  app.setErrorHandler(async (error: FastifyError, solicitud, respuesta) => {
    if (error instanceof SinAccesoEmpresa) {
      return respuesta.code(403).type(TIPO_PROBLEMA).send(problema(403, 'Sin acceso a la empresa'));
    }
    // Errores de negocio (403, 404, 422 con lista) y los de la base que son una respuesta del
    // esquema (disparadores y restricciones): 4xx con mensaje útil y sin detalle técnico.
    const negocio = error instanceof ErrorHttp ? error : traducirErrorBd(error);
    if (negocio !== null) {
      const cuerpo = problema(negocio.estado, negocio.titulo, negocio.detalle);
      if (negocio.errores !== undefined) cuerpo.errores = negocio.errores;
      return respuesta.code(negocio.estado).type(TIPO_PROBLEMA).send(cuerpo);
    }
    const estado =
      error.statusCode !== undefined && error.statusCode >= 400 ? error.statusCode : 500;
    if (estado >= 500) {
      // El detalle técnico va solo al registro; el cliente recibe un mensaje genérico.
      solicitud.log.error({ err: error }, 'error no controlado');
      return respuesta.code(estado).type(TIPO_PROBLEMA).send(problema(estado, 'Error interno'));
    }
    return respuesta
      .code(estado)
      .type(TIPO_PROBLEMA)
      .send(problema(estado, 'Solicitud inválida', error.message));
  });

  const esquemaProblema = {
    type: 'object',
    properties: {
      type: { type: 'string' },
      title: { type: 'string' },
      status: { type: 'integer' },
      detail: { type: 'string' },
    },
    required: ['type', 'title', 'status'],
  } as const;

  const respuestaRaiz = {
    type: 'object',
    properties: { servicio: { type: 'string' }, estado: { type: 'string' } },
    required: ['servicio', 'estado'],
  } as const;

  app.get(
    '/',
    { config: { publica: true }, schema: { response: { 200: respuestaRaiz } } },
    async () => ({
      servicio: 'gobernanza-contable-api',
      estado: 'activo',
    }),
  );

  app.get(
    '/salud',
    {
      config: { publica: true },
      schema: {
        response: {
          200: {
            type: 'object',
            properties: { estado: { type: 'string' }, baseDatos: { type: 'string' } },
            required: ['estado', 'baseDatos'],
          },
          503: esquemaProblema,
        },
      },
    },
    async (solicitud, respuesta) => {
      try {
        await baseDatos.sonda();
      } catch (error) {
        solicitud.log.error({ err: error }, 'la base de datos no responde');
        return respuesta
          .code(503)
          .type(TIPO_PROBLEMA)
          .send(problema(503, 'Servicio no disponible', 'La base de datos no responde.'));
      }
      return { estado: 'ok', baseDatos: 'ok' };
    },
  );

  app.get(
    '/version',
    {
      config: { publica: true },
      schema: {
        response: {
          200: {
            type: 'object',
            properties: {
              version: { type: 'string' },
              ambiente: { type: 'string' },
              commit: { type: 'string' },
            },
            required: ['version', 'ambiente', 'commit'],
          },
        },
      },
    },
    async () => ({ version: config.version, ambiente: config.ambiente, commit: config.commit }),
  );

  // Rutas de negocio bajo /v1 (el contrato declara `servers: /v1`; solo la raíz, la salud y la versión
  // se sirven en la raíz). La identidad se exige por el gancho del contexto raíz, que hereda este
  // plugin: aquí no hace falta repetirla y una ruta olvidada sin `publica` queda denegada.
  // GET /empresas (listarMisEmpresas): no lleva X-Empresa-Id. Sin empresa activa, la seguridad a
  // nivel de fila deja ver solo las empresas donde la persona tiene membresía activa; el JOIN
  // explícito repite ese filtro para no depender de una sola capa.
  void app.register(
    async (v1) => {
      v1.get(
        '/empresas',
        {
          schema: {
            response: {
              200: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    razonSocial: { type: 'string' },
                    nit: { type: 'string' },
                    pais: { type: 'string' },
                  },
                  required: ['id', 'razonSocial', 'nit', 'pais'],
                },
              },
            },
          },
        },
        async (solicitud) => {
          const usuarioId = solicitud.usuarioId;
          if (usuarioId === null) throw new Error('identidad no resuelta');
          return baseDatos.enTransaccion(usuarioId, async (cliente) => {
            const r = await cliente.query<{
              id: string;
              razonSocial: string;
              nit: string;
              pais: string;
            }>(
              `SELECT e.id, e.razon_social AS "razonSocial", e.nit, e.pais
               FROM empresa e
               JOIN membresia m ON m.empresa_id = e.id AND m.usuario_id = $1 AND m.activa
              ORDER BY e.razon_social, e.id`,
              [usuarioId],
            );
            return r.rows;
          });
        },
      );
      registrarRutasDiseno(v1, { baseDatos });
      registrarRutasParametros(v1, { baseDatos });
      registrarRutasGobernanza(v1, { baseDatos });
      registrarRutasPersonas(v1, { baseDatos });
      registrarRutasMatriz(v1, { baseDatos });
      registrarRutasBandeja(v1, { baseDatos, hoy: dependencias.hoy ?? fechaHoyLaPaz });
      registrarRutasInstancias(v1, { baseDatos, config, hoy: dependencias.hoy ?? fechaHoyLaPaz });
      registrarRutasIntegridad(v1, baseDatos);
    },
    { prefix: '/v1' },
  );

  return app;
}
