import {
  EtiquetaEstado,
  MensajeError,
  abreviarHuella,
  formatearFecha,
  useEmpresaActiva,
  type Accion,
  type Instancia,
  type Paso,
} from './comun';
import { AccionCorreccion, AccionDecision, AccionManual } from './Acciones';
import { useAcciones, useInstancia, useRecargarInstancias, useVersion } from './datos';

function Recorrido({ pasos, actual, estado }: { pasos: Paso[]; actual: number; estado: string }) {
  return (
    <ol className="track" aria-label="Recorrido">
      {pasos.map((paso, i) => {
        const orden = i + 1;
        const clase =
          estado === 'completada' || orden < actual ? 'done' : orden === actual ? 'cur' : '';
        return (
          <li
            key={orden}
            className={`step ${clase}`}
            aria-current={orden === actual ? 'step' : undefined}
          >
            <span className="nm">{paso.nombre}</span>
            <span className="sub">
              {paso.tipo}
              {paso.rol ? ` · ${paso.rol}` : ''}
              {paso.norma ? ` · ${paso.norma}` : ''}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Bitacora({ acciones }: { acciones: Accion[] }) {
  return (
    <div className="tl" aria-label="Bitácora">
      {acciones.map((a) => (
        <div key={a.secuencia} className={`a-${a.actorTipo}`}>
          <b>
            #{a.secuencia} {a.paso}
          </b>{' '}
          — {a.resultado}
          <div className="small mut">
            {a.actor ?? a.actorTipo}
            {a.rol ? ` (${a.rol})` : ''} · {formatearFecha(a.creadoEn)}
          </div>
          {a.fundamento && <div className="small">{a.fundamento}</div>}
          {a.evidencias.map((ev) => (
            <div key={ev.sha256} className="small mono">
              {ev.tipo}: {ev.nombre} · {abreviarHuella(ev.sha256)}
            </div>
          ))}
          <div className="small mono mut hash" title={a.huella}>
            huella {abreviarHuella(a.huella)} · previa {abreviarHuella(a.huellaPrevia)}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Fundamento del último bloqueo registrado por el sistema. */
export function motivoDeBloqueo(acciones: readonly Accion[]): string | undefined {
  const bloqueo = acciones.findLast(
    (a) => a.actorTipo === 'sistema' && a.resultado === 'Bloqueado',
  );
  return bloqueo?.fundamento ?? undefined;
}

function AccionPendiente({
  empresaId,
  instancia,
  paso,
  motivo,
}: {
  empresaId: string;
  instancia: Instancia;
  paso: Paso | undefined;
  motivo: string | undefined;
}) {
  const recargar = useRecargarInstancias();
  const comunes = { empresaId, instancia, paso, alRegistrar: recargar };
  // La API no devuelve `pendiente` en una instancia bloqueada: el estado manda.
  if (instancia.estado === 'bloqueada') {
    const detalle = motivo === undefined ? '' : ` Motivo: ${motivo}`;
    return instancia.esSolicitante ? (
      <>
        <div className="msg m-warn">Instancia bloqueada.{detalle}</div>
        <AccionCorreccion {...comunes} />
      </>
    ) : (
      <div className="msg m-warn">
        Instancia bloqueada. Solo el solicitante puede corregirla.{detalle}
      </div>
    );
  }
  const pendiente = instancia.pendiente;
  if (instancia.estado !== 'en_curso' || pendiente === null || pendiente === undefined) {
    return null;
  }
  const clave = `${instancia.id}-${String(instancia.pasoActual)}`;
  return pendiente.tipo === 'manual' ? (
    <AccionManual key={clave} {...comunes} />
  ) : (
    <AccionDecision key={clave} {...comunes} />
  );
}

interface Props {
  id: string;
  onVolver: () => void;
}

export function Detalle({ id, onVolver }: Props) {
  const empresaId = useEmpresaActiva();
  const instancia = useInstancia(empresaId, id);
  const acciones = useAcciones(empresaId, id);
  const version = useVersion(empresaId, instancia.data?.flujoId, instancia.data?.version);
  const datos = instancia.data;
  const pasos = version.data?.pasos ?? [];
  const pasoPendiente = datos ? pasos[datos.pasoActual - 1] : undefined;

  return (
    <div className="stack">
      <div>
        <button type="button" onClick={onVolver}>
          Volver a la bandeja
        </button>
      </div>
      {instancia.isError && <MensajeError error={instancia.error} />}
      {instancia.isPending && <p className="mut">Cargando…</p>}
      {datos && empresaId !== null && (
        <>
          <div className="panel stack">
            <h3>
              {datos.codigo} <EtiquetaEstado estado={datos.estado} />
            </h3>
            <p>
              {datos.datos.descripcion} · {datos.datos.contraparte} · Bs {datos.datos.importe}
            </p>
            <p className="small mut">
              Documento: {datos.datos.documentoNumero ?? 'sin número'} del{' '}
              {datos.datos.fechaDocumento}
              {' · '}
              {datos.datos.conFactura ? 'con factura' : 'sin factura'}
              {datos.datos.medioPago ? ` · ${datos.datos.medioPago}` : ''}
            </p>
            {version.isError && <MensajeError error={version.error} />}
            {pasos.length > 0 && (
              <Recorrido pasos={pasos} actual={datos.pasoActual} estado={datos.estado} />
            )}
          </div>
          <AccionPendiente
            empresaId={empresaId}
            instancia={datos}
            paso={pasoPendiente}
            motivo={motivoDeBloqueo(acciones.data ?? [])}
          />
          <div className="panel stack">
            <h3>Bitácora</h3>
            {acciones.isError && <MensajeError error={acciones.error} />}
            {acciones.data && <Bitacora acciones={acciones.data} />}
          </div>
        </>
      )}
    </div>
  );
}
