import type { components } from '@gobernanza/contrato';
import { useEffect, useState, type FormEvent } from 'react';
import { useApi } from '../../api/contexto';
import { datosOError } from '../../api/errores';
import { useMutacionApi } from '../../api/consultas';
import { MensajeError, SinEmpresa, hoyEnLaPaz, useEmpresaActiva, type Instancia } from './comun';
import { useFlujos, useRecargarInstancias } from './datos';

type EntradaInstancia = components['schemas']['InstanciaEntrada'];
type MedioPago = '' | 'transferencia' | 'cheque' | 'efectivo';

/** Importe en Bs con hasta 2 decimales (acepta coma o punto); `null` si no es válido. */
export function leerImporte(texto: string): number | null {
  const limpio = texto.trim().replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(limpio)) return null;
  const valor = Number(limpio);
  return valor > 0 ? valor : null;
}

interface Props {
  /** Flujo preseleccionado (`?flujo=`). */
  flujoInicial?: string;
  onCreada: (instancia: Instancia) => void;
  onCancelar: () => void;
}

export function NuevaInstancia({ flujoInicial = '', onCreada, onCancelar }: Props) {
  const api = useApi();
  const empresaId = useEmpresaActiva();
  const flujos = useFlujos(empresaId);
  const recargar = useRecargarInstancias();
  const hoy = hoyEnLaPaz();
  const [flujoId, setFlujoId] = useState(flujoInicial);
  const [descripcion, setDescripcion] = useState('');
  const [contraparte, setContraparte] = useState('');
  const [importe, setImporte] = useState('');
  const [documentoNumero, setDocumentoNumero] = useState('');
  const [fechaDocumento, setFechaDocumento] = useState(hoy);
  const [medioPago, setMedioPago] = useState<MedioPago>('');
  const [conFactura, setConFactura] = useState(true);
  const [tipoCompra, setTipoCompra] = useState<'' | 'bien' | 'servicio'>('');
  const [contraparteVerificada, setContraparteVerificada] = useState(false);
  const [dentroPresupuesto, setDentroPresupuesto] = useState(false);
  const [errorLocal, setErrorLocal] = useState<string | null>(null);

  const publicados = (flujos.data ?? []).filter((f) => f.versionVigente !== null);
  const flujo = publicados.find((f) => f.id === flujoId);
  const inicialSinVersion =
    flujoInicial !== '' && flujoId === flujoInicial && flujos.isSuccess && flujo === undefined;
  const esCostoConIva = flujo?.familia === 'costo' && flujo.tratamientoFiscal === 'iva';

  const { mutar, mutacion } = useMutacionApi(
    async (cuerpo: EntradaInstancia, clave: string, empresa: string | null) => {
      const creada = datosOError(
        await api.POST('/instancias', {
          params: { header: { 'X-Empresa-Id': empresa ?? '', 'Idempotency-Key': clave } },
          body: cuerpo,
        }),
      );
      await recargar(empresa);
      return creada;
    },
  );
  const { isSuccess, data: creada } = mutacion;
  useEffect(() => {
    if (isSuccess) onCreada(creada);
    // `onCreada` solo se invoca una vez por instancia creada.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSuccess, creada]);

  if (empresaId === null) return <SinEmpresa />;

  function enviar(e: FormEvent) {
    e.preventDefault();
    const monto = leerImporte(importe);
    if (flujo === undefined) return setErrorLocal('Elija un flujo.');
    if (descripcion.trim() === '' || contraparte.trim() === '') {
      return setErrorLocal('La descripción y la contraparte son obligatorias.');
    }
    if (monto === null) {
      return setErrorLocal('El importe debe ser mayor que cero, con hasta 2 decimales.');
    }
    if (fechaDocumento > hoy) {
      return setErrorLocal('La fecha del documento no puede ser posterior a hoy.');
    }
    setErrorLocal(null);
    mutar({
      flujoId: flujo.id,
      descripcion: descripcion.trim(),
      contraparte: contraparte.trim(),
      importe: monto,
      ...(documentoNumero.trim() !== '' ? { documentoNumero: documentoNumero.trim() } : {}),
      ...(fechaDocumento !== '' ? { fechaDocumento } : {}),
      ...(medioPago !== '' ? { medioPago } : {}),
      conFactura,
      ...(esCostoConIva && tipoCompra !== '' ? { tipoCompra } : {}),
      contraparteVerificada,
      dentroPresupuesto,
    });
  }

  return (
    <form className="panel stack" onSubmit={enviar}>
      <h3>Nueva instancia</h3>
      {inicialSinVersion && (
        <div className="msg m-warn">
          El flujo indicado no tiene una versión publicada en esta empresa. Elija otro flujo o
          publíquelo en el Diseñador.
        </div>
      )}
      <div className="form">
        <label className="full">
          Flujo
          <select
            value={flujoId}
            onChange={(e) => {
              setFlujoId(e.target.value);
            }}
          >
            <option value="">Elija un flujo</option>
            {publicados.map((f) => (
              <option key={f.id} value={f.id}>
                {f.nombre}
              </option>
            ))}
          </select>
        </label>
        <label className="full">
          Descripción
          <input
            value={descripcion}
            maxLength={500}
            onChange={(e) => {
              setDescripcion(e.target.value);
            }}
          />
        </label>
        <label>
          Contraparte
          <input
            value={contraparte}
            maxLength={200}
            onChange={(e) => {
              setContraparte(e.target.value);
            }}
          />
        </label>
        <label>
          Importe (Bs)
          <input
            inputMode="decimal"
            value={importe}
            onChange={(e) => {
              setImporte(e.target.value);
            }}
          />
        </label>
        <label>
          Número de documento
          <input
            value={documentoNumero}
            maxLength={100}
            onChange={(e) => {
              setDocumentoNumero(e.target.value);
            }}
          />
        </label>
        <label>
          Fecha del documento
          <input
            type="date"
            max={hoy}
            value={fechaDocumento}
            onChange={(e) => {
              setFechaDocumento(e.target.value);
            }}
          />
        </label>
        <label>
          Medio de pago
          <select
            value={medioPago}
            onChange={(e) => {
              setMedioPago(e.target.value as MedioPago);
            }}
          >
            <option value="">Sin indicar</option>
            <option value="transferencia">Transferencia</option>
            <option value="cheque">Cheque</option>
            <option value="efectivo">Efectivo</option>
          </select>
        </label>
        {esCostoConIva && (
          <label>
            Tipo de compra
            <select
              value={tipoCompra}
              onChange={(e) => {
                setTipoCompra(e.target.value as '' | 'bien' | 'servicio');
              }}
            >
              <option value="">Sin indicar</option>
              <option value="bien">Bien</option>
              <option value="servicio">Servicio</option>
            </select>
          </label>
        )}
        <label>
          <input
            type="checkbox"
            checked={conFactura}
            onChange={(e) => {
              setConFactura(e.target.checked);
            }}
          />{' '}
          Con factura
        </label>
      </div>
      <fieldset>
        <legend>Declaraciones del solicitante</legend>
        <label>
          <input
            type="checkbox"
            checked={contraparteVerificada}
            onChange={(e) => {
              setContraparteVerificada(e.target.checked);
            }}
          />{' '}
          La contraparte está verificada
        </label>
        <br />
        <label>
          <input
            type="checkbox"
            checked={dentroPresupuesto}
            onChange={(e) => {
              setDentroPresupuesto(e.target.checked);
            }}
          />{' '}
          El gasto está dentro del presupuesto
        </label>
        <p className="small mut">Declarado por el solicitante.</p>
      </fieldset>
      {errorLocal !== null && (
        <div className="msg m-bad" role="alert">
          {errorLocal}
        </div>
      )}
      {mutacion.isError && <MensajeError error={mutacion.error} />}
      <div className="row">
        <button type="submit" className="pri" disabled={mutacion.isPending}>
          Iniciar instancia
        </button>
        <button type="button" onClick={onCancelar}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
