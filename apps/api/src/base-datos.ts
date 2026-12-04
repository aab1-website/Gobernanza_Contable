import pg from 'pg';
import type { Configuracion } from './config.js';

// Máximo de conexiones por instancia: con 2 instancias de Cloud Run como máximo son 8 por revisión
// y, con 2 revisiones a la vez durante un despliegue, 16; el rol `api` tiene CONNECTION LIMIT 20 en
// la VM (infra/vm/arranque.sh) y PostgreSQL max_connections = 30.
const MAXIMO_CONEXIONES = 4;
const LIMITE_SONDA_MS = 2000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Transaccion = pg.PoolClient;

/** La persona no tiene membresía activa en la empresa indicada (o la empresa no existe). */
export class SinAccesoEmpresa extends Error {
  constructor() {
    super('Sin acceso a la empresa');
    this.name = 'SinAccesoEmpresa';
  }
}

// Valida la membresía dentro de la transacción de la ruta. FOR SHARE bloquea la fila de membresía
// hasta el COMMIT: una desactivación concurrente de la membresía espera a que la ruta termine. La
// desactivación de la PERSONA (usuario.activo) rige desde la siguiente petición (0002). El bloqueo
// de filas evalúa la política `cambio` de `membresia` (empresa_id = empresa_actual()), por eso la
// empresa se fija antes del bloqueo.
const SQL_MEMBRESIA_ACTIVA =
  'SELECT 1 FROM public.membresia m JOIN public.usuario u ON u.id = m.usuario_id AND u.activo ' +
  'WHERE m.empresa_id = $1 AND m.usuario_id = $2 AND m.activa FOR SHARE OF m';

export interface BaseDatos {
  /** `SELECT 1` con tiempo límite de 2 s; rechaza si la base no contesta. */
  sonda(): Promise<void>;
  /**
   * Ejecuta `fn` en una transacción con `app.usuario_id` fijado solo para esa transacción
   * (`set_config(..., true)`) y SIN empresa activa: la seguridad a nivel de fila (db/schema.sql)
   * deja ver solo los datos propios de la persona (sus membresías y las empresas donde la tiene),
   * que es lo que necesita `GET /empresas`. Confirma si `fn` termina y revierte si falla. Fijar una
   * empresa solo es posible con `enTransaccionDeEmpresa`, que antes valida la membresía.
   */
  enTransaccion<T>(usuarioId: string, fn: (cliente: Transaccion) => Promise<T>): Promise<T>;
  /**
   * Como `enTransaccion` con la empresa activa, pero valida en la MISMA transacción que la
   * persona tiene membresía activa en ella (y que está activa), bloqueando la fila de membresía con
   * `FOR SHARE` hasta el final. Si no la tiene lanza `SinAccesoEmpresa`, revierte y no ejecuta `fn`.
   * Es el mecanismo de las rutas de negocio con `X-Empresa-Id` (empresa ya validada en su formato).
   */
  enTransaccionDeEmpresa<T>(
    empresaId: string,
    usuarioId: string,
    fn: (cliente: Transaccion) => Promise<T>,
  ): Promise<T>;
  /**
   * `usuario.id` de la persona ACTIVA con ese `sub` del proveedor de identidad, o `null` si no
   * existe o está inactiva (función `usuario_por_sub`, migración 0002). Se ejecuta antes de saber
   * quién es la persona, por eso no pasa por `enTransaccion`.
   */
  usuarioPorSub(sub: string): Promise<string | null>;
  /**
   * Cuenta una solicitud contra los cupos de la ventana de 60 s (función `consumir_cupos`, migración
   * 0005) y devuelve 0 si se admite o los segundos que faltan para reintentar. Va en una sentencia
   * propia, en autocommit y fuera de toda transacción de negocio: dentro de ella, las solicitudes de
   * una empresa se encolarían sobre la misma fila y un ROLLBACK deshace el conteo. `usuarioId` sale
   * del token verificado; `empresaId` es el UUID de `X-Empresa-Id` (solo cuenta con membresía
   * activa) o `null`.
   */
  consumirCupos(
    usuarioId: string,
    empresaId: string | null,
    esDecision: boolean,
    limiteUsuario: number,
    limiteEmpresa: number,
    limiteDecision: number,
  ): Promise<number>;
  cerrar(): Promise<void>;
}

export interface OpcionesBaseDatos {
  /** Recibe los errores de conexiones inactivas; sin él, pg terminaría el proceso. */
  alError?: (error: Error) => void;
  /** Tope de conexiones del pool; por defecto 4 (las pruebas usan 1 para reutilizar siempre la misma). */
  maximoConexiones?: number;
}

export function crearBaseDatos(config: Configuracion, opciones: OpcionesBaseDatos = {}): BaseDatos {
  const bd = config.baseDatos;
  const pool = new pg.Pool({
    host: bd.host,
    port: bd.puerto,
    database: bd.base,
    user: bd.usuario,
    password: bd.contrasena,
    max: opciones.maximoConexiones ?? MAXIMO_CONEXIONES,
    connectionTimeoutMillis: LIMITE_SONDA_MS,
    idleTimeoutMillis: 30_000,
    // Tope en el servidor para que una consulta colgada no retenga una conexión del pool.
    statement_timeout: 10_000,
    // sslmode=require: cifra el canal pero no verifica el certificado (la VM usa el
    // autofirmado «snakeoil»). Decisión vigente hasta la fase 7, cuando Cloud SQL permita
    // verificación completa con CA propia (docs/05-gcp-nivel-gratuito.md).
    ssl: bd.tls ? { rejectUnauthorized: false } : false,
    // SCRAM-SHA-256-PLUS: ata la autenticación al canal TLS cuando el servidor lo ofrece (la
    // VM, con PostgreSQL 16 y TLS). No sustituye a la verificación del certificado (fase 7),
    // pero impide reenviar la autenticación a otro servidor que intermedie el canal.
    enableChannelBinding: bd.tls,
  });
  pool.on('error', (error) => opciones.alError?.(error));

  // Interna: es la única que fija la empresa, y solo la usa `enTransaccionDeEmpresa`.
  async function transaccion<T>(
    empresaId: string | null,
    usuarioId: string,
    fn: (cliente: Transaccion) => Promise<T>,
  ): Promise<T> {
    if ((empresaId !== null && !UUID.test(empresaId)) || !UUID.test(usuarioId)) {
      throw new TypeError('empresaId y usuarioId deben ser UUID');
    }
    const cliente = await pool.connect();
    let descartar = false;
    try {
      await cliente.query('BEGIN');
      // `app.rol_plataforma` se fija vacío en cada transacción: una conexión del pool nunca
      // hereda el rol de administración de la plataforma (db/schema.sql: es_admin_plataforma)
      // de un SET de sesión hecho por una llamada anterior.
      await cliente.query(
        "SELECT set_config('app.empresa_id', $1, true), set_config('app.usuario_id', $2, true), set_config('app.rol_plataforma', '', true)",
        [empresaId ?? '', usuarioId],
      );
      const resultado = await fn(cliente);
      await cliente.query('COMMIT');
      return resultado;
    } catch (error) {
      try {
        await cliente.query('ROLLBACK');
      } catch {
        // La conexión quedó inservible: se descarta del pool en vez de reutilizarla.
        descartar = true;
      }
      throw error;
    } finally {
      if (!descartar) {
        try {
          // Deja la sesión como nueva antes de devolver la conexión al pool. Se usa DISCARD ALL
          // y no RESET ALL: RESET ALL NO restablece `role` ni `session_authorization` (tienen la
          // marca GUC_NO_RESET_ALL), de modo que un `SET ROLE` de `fn` sobreviviría. DISCARD ALL
          // incluye RESET SESSION AUTHORIZATION (y con él el rol), RESET ALL, y descarta
          // sentencias preparadas, tablas temporales, secuencias, LISTEN y candados consultivos.
          // Es seguro con pg: esta API no usa sentencias con nombre ni LISTEN, y DISCARD ALL va
          // fuera de transacción (aquí ya se confirmó o revirtió).
          await cliente.query('DISCARD ALL');
        } catch {
          descartar = true;
        }
      }
      cliente.release(descartar ? true : undefined);
    }
  }

  return {
    async sonda() {
      let temporizador: NodeJS.Timeout | undefined;
      const limite = new Promise<never>((_, rechazar) => {
        temporizador = setTimeout(
          () => rechazar(new Error('la sonda superó el tiempo límite')),
          LIMITE_SONDA_MS,
        );
      });
      try {
        await Promise.race([pool.query('SELECT 1'), limite]);
      } finally {
        clearTimeout(temporizador);
      }
    },

    enTransaccion(usuarioId, fn) {
      return transaccion(null, usuarioId, fn);
    },

    enTransaccionDeEmpresa(empresaId, usuarioId, fn) {
      return transaccion(empresaId, usuarioId, async (cliente) => {
        const r = await cliente.query(SQL_MEMBRESIA_ACTIVA, [empresaId, usuarioId]);
        if ((r.rowCount ?? 0) === 0) throw new SinAccesoEmpresa();
        return fn(cliente);
      });
    },

    async usuarioPorSub(sub) {
      const r = await pool.query<{ id: string | null }>('SELECT usuario_por_sub($1::text) AS id', [
        sub,
      ]);
      return r.rows[0]?.id ?? null;
    },

    async consumirCupos(
      usuarioId,
      empresaId,
      esDecision,
      limiteUsuario,
      limiteEmpresa,
      limiteDecision,
    ) {
      if (!UUID.test(usuarioId) || (empresaId !== null && !UUID.test(empresaId))) {
        throw new TypeError('empresaId y usuarioId deben ser UUID');
      }
      const r = await pool.query<{ espera: number }>(
        `SELECT consumir_cupos($1::uuid, $2::uuid, $3::boolean, $4::integer, $5::integer, $6::integer) AS espera`,
        [usuarioId, empresaId, esDecision, limiteUsuario, limiteEmpresa, limiteDecision],
      );
      return r.rows[0]?.espera ?? 0;
    },

    async cerrar() {
      await pool.end();
    },
  };
}
