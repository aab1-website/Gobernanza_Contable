import { CLAVES_POR_REGLA } from '@gobernanza/motor';
import { useState, type FormEvent } from 'react';
import { useApi } from '../../api/contexto';
import { useMutacionApi } from '../../api/consultas';
import { DETALLES_SEGUNDO_FACTOR, ErrorApi, datosOError } from '../../api/errores';
import { useProveedorIdentidad } from '../../identidad/contexto';
import { MensajeError, type Evidencia, type Instancia, type Paso } from './comun';
import { evidenciaDeArchivo } from './evidencia';

const FUNDAMENTO_MINIMO = 10;

interface PropsAccion {
  empresaId: string;
  instancia: Instancia;
  paso: Paso | undefined;
  /** Recarga la bandeja y el detalle de la empresa de la acción registrada. */
  alRegistrar: (empresaId: string | null) => Promise<unknown>;
}

function cabeceras(empresa: string | null, clave: string) {
  return { 'X-Empresa-Id': empresa ?? '', 'Idempotency-Key': clave };
}

/** Paso manual: nota y evidencias. Solo se registra la huella; el archivo no se sube. */
export function AccionManual({ instancia, paso, alRegistrar }: PropsAccion) {
  const api = useApi();
  const [nota, setNota] = useState('');
  const [archivos, setArchivos] = useState<File[]>([]);
  const [tipoEscrito, setTipoEscrito] = useState('');
  const [errorLocal, setErrorLocal] = useState<string | null>(null);
  const tipoExigido = paso?.evidenciaExigida;

  const { mutar, mutacion } = useMutacionApi(
    async (
      variables: { nota: string; tipo: string; archivos: File[] },
      clave: string,
      empresa: string | null,
    ) => {
      const evidencias: Evidencia[] = await Promise.all(
        variables.archivos.map((a) => evidenciaDeArchivo(a, variables.tipo)),
      );
      const accion = datosOError(
        await api.POST('/instancias/{instanciaId}/acciones', {
          params: {
            header: cabeceras(empresa, clave),
            path: { instanciaId: instancia.id },
          },
          body: {
            ...(variables.nota !== '' ? { nota: variables.nota } : {}),
            evidencias,
          },
        }),
      );
      await alRegistrar(empresa);
      return accion;
    },
  );

  function enviar(e: FormEvent) {
    e.preventDefault();
    const tipo = tipoExigido ?? tipoEscrito.trim();
    if (archivos.length > 0 && tipo === '') {
      return setErrorLocal('Indique el tipo de evidencia de los archivos adjuntos.');
    }
    setErrorLocal(null);
    // La empresa y la clave se fijan aquí, antes de calcular las huellas.
    mutar({ nota: nota.trim(), tipo, archivos });
  }

  return (
    <form className="panel stack" onSubmit={enviar}>
      <h3>Registrar el paso{paso ? `: ${paso.nombre}` : ''}</h3>
      <label>
        Nota
        <textarea
          value={nota}
          maxLength={2000}
          onChange={(e) => {
            setNota(e.target.value);
          }}
        />
      </label>
      {!tipoExigido && (
        <label>
          Tipo de evidencia
          <input
            value={tipoEscrito}
            maxLength={300}
            placeholder="Ej.: Factura, contrato o acta"
            onChange={(e) => {
              setTipoEscrito(e.target.value);
            }}
          />
        </label>
      )}
      <label>
        Evidencias{paso?.evidenciaExigida ? ` (${paso.evidenciaExigida})` : ''}
        <input
          type="file"
          multiple
          onChange={(e) => {
            setArchivos(Array.from(e.target.files ?? []));
          }}
        />
      </label>
      <p className="small mut">El archivo no se sube; se registra su huella.</p>
      {errorLocal !== null && (
        <div className="msg m-bad" role="alert">
          {errorLocal}
        </div>
      )}
      {mutacion.isError && <MensajeError error={mutacion.error} />}
      {mutacion.isSuccess && <div className="msg m-ok">Paso registrado.</div>}
      <div>
        <button type="submit" className="pri" disabled={mutacion.isPending}>
          Registrar paso
        </button>
      </div>
    </form>
  );
}

/** Lleva a «Cuenta» (TOTP ausente) o pide ingresar de nuevo (TOTP vencido). */
function AyudaSegundoFactor({ error }: { error: unknown }) {
  const proveedor = useProveedorIdentidad();
  if (!(error instanceof ErrorApi) || error.estado !== 403) return null;
  const detalle = error.detalleOriginal;
  if (detalle === undefined || !DETALLES_SEGUNDO_FACTOR.includes(detalle)) return null;
  if (detalle === DETALLES_SEGUNDO_FACTOR[0]) {
    return (
      <p>
        <a href="#/cuenta">Ir a «Cuenta» para activar la verificación en dos pasos</a>
      </p>
    );
  }
  return (
    <p>
      <button
        type="button"
        onClick={() => {
          void proveedor.salir();
        }}
      >
        Ingresar de nuevo
      </button>
    </p>
  );
}

/** Paso de decisión: criterios, fundamento de 10 caracteres o más y Aprobar o Rechazar. */
export function AccionDecision({ instancia, paso, alRegistrar }: PropsAccion) {
  const api = useApi();
  const [fundamento, setFundamento] = useState('');
  const { mutar, mutacion } = useMutacionApi(
    async (
      variables: { aprobar: boolean; fundamento: string },
      clave: string,
      empresa: string | null,
    ) => {
      const accion = datosOError(
        await api.POST('/instancias/{instanciaId}/decisiones', {
          params: {
            header: cabeceras(empresa, clave),
            path: { instanciaId: instancia.id },
          },
          body: variables,
        }),
      );
      await alRegistrar(empresa);
      return accion;
    },
  );
  const valido = fundamento.trim().length >= FUNDAMENTO_MINIMO;

  return (
    <div className="panel stack">
      <h3>Decisión{paso ? `: ${paso.nombre}` : ''}</h3>
      {paso?.criterios && (
        <p>
          <b>Criterios:</b> {paso.criterios}
        </p>
      )}
      {instancia.pendiente?.recomendacionAgente && (
        <p className="small mut">
          Recomendación del agente: {instancia.pendiente.recomendacionAgente}
        </p>
      )}
      <label>
        Fundamento (mínimo {FUNDAMENTO_MINIMO} caracteres)
        <textarea
          value={fundamento}
          maxLength={4000}
          onChange={(e) => {
            setFundamento(e.target.value);
          }}
        />
      </label>
      {mutacion.isError && (
        <>
          <MensajeError error={mutacion.error} />
          <AyudaSegundoFactor error={mutacion.error} />
        </>
      )}
      {mutacion.isSuccess && <div className="msg m-ok">Decisión registrada.</div>}
      <div className="row">
        <button
          type="button"
          className="pri"
          disabled={!valido || mutacion.isPending}
          onClick={() => {
            mutar({ aprobar: true, fundamento: fundamento.trim() });
          }}
        >
          Aprobar
        </button>
        <button
          type="button"
          className="bad"
          disabled={!valido || mutacion.isPending}
          onClick={() => {
            mutar({ aprobar: false, fundamento: fundamento.trim() });
          }}
        >
          Rechazar
        </button>
      </div>
    </div>
  );
}

interface Cambios {
  documentoNumero?: string | null;
  medioPago?: 'transferencia' | 'cheque' | 'efectivo' | null;
  contraparteVerificada?: boolean;
  dentroPresupuesto?: boolean;
}

/** Clave corregible según la regla del paso bloqueado; `undefined` si solo se reintenta. */
export function claveCorregible(paso: Paso | undefined): string | undefined {
  return paso?.regla === undefined ? undefined : CLAVES_POR_REGLA[paso.regla];
}

/** Corrección del dato que usa la regla bloqueada (solo el solicitante). */
export function AccionCorreccion({ instancia, paso, alRegistrar }: PropsAccion) {
  const api = useApi();
  const clave = claveCorregible(paso);
  const [texto, setTexto] = useState('');
  const [medio, setMedio] = useState<'transferencia' | 'cheque' | 'efectivo'>('transferencia');
  const [marcado, setMarcado] = useState(false);
  const [fundamento, setFundamento] = useState('');

  const { mutar, mutacion } = useMutacionApi(
    async (
      variables: { cambios: Cambios; fundamento: string },
      claveIdempotencia: string,
      empresa: string | null,
    ) => {
      const accion = datosOError(
        await api.POST('/instancias/{instanciaId}/correcciones', {
          params: {
            header: cabeceras(empresa, claveIdempotencia),
            path: { instanciaId: instancia.id },
          },
          body: variables,
        }),
      );
      await alRegistrar(empresa);
      return accion;
    },
  );

  function cambios(): Cambios {
    switch (clave) {
      case 'documentoNumero':
        return { documentoNumero: texto.trim() };
      case 'medioPago':
        return { medioPago: medio };
      case 'contraparteVerificada':
        return { contraparteVerificada: marcado };
      case 'dentroPresupuesto':
        return { dentroPresupuesto: marcado };
      default:
        return {};
    }
  }

  const valido =
    fundamento.trim().length >= FUNDAMENTO_MINIMO &&
    (clave !== 'documentoNumero' || texto.trim() !== '');

  return (
    <div className="panel stack">
      <h3>Corregir y reintentar</h3>
      {clave === 'documentoNumero' && (
        <label>
          Número de documento
          <input
            value={texto}
            maxLength={100}
            onChange={(e) => {
              setTexto(e.target.value);
            }}
          />
        </label>
      )}
      {clave === 'medioPago' && (
        <label>
          Medio de pago
          <select
            value={medio}
            onChange={(e) => {
              setMedio(e.target.value as typeof medio);
            }}
          >
            <option value="transferencia">Transferencia</option>
            <option value="cheque">Cheque</option>
            <option value="efectivo">Efectivo</option>
          </select>
        </label>
      )}
      {(clave === 'contraparteVerificada' || clave === 'dentroPresupuesto') && (
        <label>
          <input
            type="checkbox"
            checked={marcado}
            onChange={(e) => {
              setMarcado(e.target.checked);
            }}
          />{' '}
          {clave === 'contraparteVerificada'
            ? 'La contraparte está verificada'
            : 'El gasto está dentro del presupuesto'}{' '}
          (declarado por el solicitante)
        </label>
      )}
      {clave === undefined && (
        <p className="small mut">
          Este bloqueo no admite cambios de datos: se reintenta sin corregir nada.
        </p>
      )}
      <label>
        Fundamento (mínimo {FUNDAMENTO_MINIMO} caracteres)
        <textarea
          value={fundamento}
          maxLength={4000}
          onChange={(e) => {
            setFundamento(e.target.value);
          }}
        />
      </label>
      {mutacion.isError && <MensajeError error={mutacion.error} />}
      {mutacion.isSuccess && <div className="msg m-ok">Corrección registrada.</div>}
      <div>
        <button
          type="button"
          className="pri"
          disabled={!valido || mutacion.isPending}
          onClick={() => {
            mutar({ cambios: cambios(), fundamento: fundamento.trim() });
          }}
        >
          Corregir y reintentar
        </button>
      </div>
    </div>
  );
}
