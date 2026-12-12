import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { CodigoControl } from '@gobernanza/motor';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApi, useEmpresa } from '../../api/contexto';
import { claveConsulta, useMutacionApi } from '../../api/consultas';
import { datosOError } from '../../api/errores';
import { cabecera, useControles, useFlujos, useRoles, useYo } from '../../ui/datos';
import { irA, useParametroHash } from '../../ui/hash';
import { ListaAvisos, MensajeError } from '../../ui/MensajeError';
import { Lienzo } from './Lienzo';
import {
  LETRA_TIPO,
  NOMBRES_TIPO,
  aPasoContrato,
  desdeContrato,
  hayLimiteInvalido,
  pasoNuevo,
  validarDiseno,
  type PasoContrato,
  type PasoEditable,
  type TipoPaso,
} from './modelo';
import { Propiedades } from './Propiedades';
import { Encabezado } from '../../ayuda/Encabezado';

interface Flujo {
  id: string;
  nombre: string;
  familia: 'costo' | 'ingreso';
  tratamientoFiscal: 'iva' | 'sin_iva';
  versionVigente: number | null;
}

const TIPOS: readonly TipoPaso[] = ['manual', 'automatico', 'decision', 'registro'];

function Editor({
  flujo,
  inicial,
  severidades,
  roles,
}: {
  flujo: Flujo;
  inicial: readonly PasoContrato[];
  severidades: ReadonlyMap<CodigoControl, 'error' | 'aviso'>;
  roles: readonly string[];
}) {
  const api = useApi();
  const { empresaId } = useEmpresa();
  const queryClient = useQueryClient();
  const esAdministrador = useYo().data?.esAdministrador === true;
  const [pasos, setPasos] = useState<PasoEditable[]>(() => desdeContrato(inicial));
  const [seleccionado, setSeleccionado] = useState<number | null>(null);
  const [version, setVersion] = useState(flujo.versionVigente ?? 0);
  const [publicado, setPublicado] = useState(() =>
    JSON.stringify(desdeContrato(inicial).map(aPasoContrato)),
  );
  const [avisos, setAvisos] = useState<readonly string[]>([]);
  const [mensajeExito, setMensajeExito] = useState<string | null>(null);

  const contrato = useMemo(() => pasos.map(aPasoContrato), [pasos]);
  const hayCambios = JSON.stringify(contrato) !== publicado;

  useEffect(() => {
    if (!hayCambios) return undefined;
    const alSalir = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', alSalir);
    return () => {
      window.removeEventListener('beforeunload', alSalir);
    };
  }, [hayCambios]);

  const observaciones = useMemo(
    () =>
      validarDiseno(
        {
          nombre: flujo.nombre,
          familia: flujo.familia,
          tratamientoFiscal: flujo.tratamientoFiscal,
          version,
        },
        pasos,
        severidades,
        roles,
      ),
    [flujo, pasos, severidades, roles, version],
  );

  const { mutar, mutacion } = useMutacionApi(
    async (cuerpo: PasoContrato[], clave: string, empresa: string | null) => {
      const r = datosOError(
        await api.POST('/flujos/{flujoId}/versiones', {
          params: {
            path: { flujoId: flujo.id },
            header: { ...cabecera(empresa), 'Idempotency-Key': clave },
          },
          body: { pasos: cuerpo },
        }),
      );
      setVersion(r.version);
      setPublicado(JSON.stringify(cuerpo));
      setAvisos(r.avisos);
      setMensajeExito(`Versión ${String(r.version)} publicada.`);
      await queryClient.invalidateQueries({ queryKey: claveConsulta(empresaId, 'flujos') });
      return r;
    },
  );

  const mover = useCallback((indice: number, delta: -1 | 1) => {
    setPasos((actuales) => {
      const destino = indice + delta;
      const a = actuales[indice];
      const b = actuales[destino];
      if (a === undefined || b === undefined) return actuales;
      const copia = [...actuales];
      copia[indice] = b;
      copia[destino] = a;
      return copia;
    });
  }, []);
  const quitar = useCallback((id: number) => {
    setPasos((actuales) => actuales.filter((p) => p.id !== id));
    setSeleccionado((actual) => (actual === id ? null : actual));
  }, []);
  const actual = pasos.find((p) => p.id === seleccionado) ?? null;
  const puedePublicar = pasos.length >= 2 && !hayLimiteInvalido(pasos) && !mutacion.isPending;

  return (
    <div className="grid2 wide">
      <div className="stack">
        <div className="legend">
          {TIPOS.map((t) => (
            <span key={t} className={`t-${t === 'automatico' ? 'auto' : t}`}>
              <span className="ico" style={{ width: 22, height: 22 }}>
                <i>{LETRA_TIPO[t]}</i>
              </span>{' '}
              {NOMBRES_TIPO[t]}
            </span>
          ))}
        </div>
        <Lienzo
          pasos={pasos}
          seleccionado={seleccionado}
          alSeleccionar={setSeleccionado}
          alMover={mover}
          alQuitar={quitar}
        />
        <div className="row">
          <span className="mut small">Agregar paso:</span>
          {TIPOS.map((t) => (
            <button
              key={t}
              type="button"
              className="sm"
              onClick={() => {
                const paso = pasoNuevo(t);
                setPasos((actuales) => [...actuales, paso]);
                setSeleccionado(paso.id);
              }}
            >
              {NOMBRES_TIPO[t]}
            </button>
          ))}
        </div>
        <div className="row">
          <span className="mono">v{version}</span>
          {esAdministrador && (
            <button
              type="button"
              className="pri"
              disabled={!puedePublicar}
              onClick={() => {
                setMensajeExito(null);
                setAvisos([]);
                mutar(contrato);
              }}
            >
              {`Publicar versión ${String(version + 1)}`}
            </button>
          )}
          {hayCambios && <span className="pill p-warn">Cambios sin publicar</span>}
        </div>
        {pasos.length < 2 && (
          <div className="small mut">Un flujo necesita al menos dos pasos para publicarse.</div>
        )}
        {mutacion.isError && <MensajeError error={mutacion.error} confirmarSalida={hayCambios} />}
        {mensajeExito !== null && <div className="msg m-ok">{mensajeExito}</div>}
        <ListaAvisos titulo="Avisos de la validación" avisos={avisos} />
      </div>
      <div className="stack">
        <div className="panel">
          <h3>Propiedades del paso</h3>
          {actual === null ? (
            <p className="mut">
              Seleccione un paso para editar sus propiedades, o agregue uno nuevo.
            </p>
          ) : (
            <Propiedades
              paso={actual}
              roles={roles}
              alCambiar={(cambios) => {
                setPasos((actuales) =>
                  actuales.map((p) => (p.id === actual.id ? { ...p, ...cambios } : p)),
                );
              }}
            />
          )}
        </div>
        <div className="panel">
          <h3>Validación del diseño</h3>
          <div className="stack" style={{ gap: 6 }}>
            {observaciones.length === 0 ? (
              <div className="msg m-ok">El diseño cumple los controles de referencia.</div>
            ) : (
              observaciones.map((o, i) => (
                <div
                  key={`${String(i)}-${o.mensaje}`}
                  className={`msg ${o.severidad === 'error' ? 'm-bad' : 'm-warn'}`}
                >
                  {o.mensaje}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Carga la versión vigente (un flujo sin versión empieza vacío) y monta el editor. */
function EditorDeFlujo({ flujo }: { flujo: Flujo }) {
  const api = useApi();
  const { empresaId } = useEmpresa();
  const roles = useRoles();
  const controles = useControles();
  // La versión se fija al montar: recargar `/flujos` tras publicar no debe desmontar el editor.
  const [version] = useState(flujo.versionVigente);
  const detalle = useQuery({
    queryKey: claveConsulta(empresaId, 'flujo-version', flujo.id, version),
    enabled: empresaId !== null && version !== null,
    queryFn: async () =>
      datosOError(
        await api.GET('/flujos/{flujoId}/versiones/{version}', {
          params: {
            path: { flujoId: flujo.id, version: version ?? 1 },
            header: cabecera(empresaId),
          },
        }),
      ),
  });
  const severidades = useMemo(
    () =>
      new Map<CodigoControl, 'error' | 'aviso'>(
        (controles.data ?? []).map((c) => [c.codigo as CodigoControl, c.severidad]),
      ),
    [controles.data],
  );
  const nombresRoles = useMemo(() => (roles.data ?? []).map((r) => r.nombre), [roles.data]);

  const error = detalle.error ?? roles.error ?? controles.error;
  if (error !== null) return <MensajeError error={error} />;
  const cargando =
    roles.isPending || controles.isPending || (version !== null && detalle.isPending);
  if (cargando) return <p className="mut">Cargando el diseño…</p>;
  return (
    <Editor
      key={flujo.id}
      flujo={flujo}
      inicial={detalle.data?.pasos ?? []}
      severidades={severidades}
      roles={nombresRoles}
    />
  );
}

export default function Pantalla() {
  const flujos = useFlujos();
  const idElegido = useParametroHash('flujo');
  const lista = flujos.data ?? [];
  const flujo = lista.find((f) => f.id === idElegido) ?? null;

  return (
    <section>
      <Encabezado vista="disenador" />
      <p className="lead">
        Arme el flujo combinando pasos manuales, automáticos y decisiones fundamentadas. El diseño
        se valida contra los controles de referencia mientras lo edita.
      </p>
      {flujos.isError && <MensajeError error={flujos.error} />}
      {flujos.isPending ? (
        <p className="mut">Cargando flujos…</p>
      ) : (
        <div className="panel" style={{ marginBottom: 16 }}>
          <div className="form">
            <label>
              Flujo
              <select
                value={flujo?.id ?? ''}
                onChange={(e) => {
                  if (e.target.value !== '') irA('disenador', { flujo: e.target.value });
                }}
              >
                <option value="">Elija un flujo…</option>
                {lista.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.nombre}
                  </option>
                ))}
              </select>
            </label>
            {flujo !== null && (
              <>
                <div>
                  <span className="small mut">Familia</span>
                  <div>{flujo.familia === 'costo' ? 'Costo' : 'Ingreso'}</div>
                </div>
                <div>
                  <span className="small mut">Tratamiento fiscal</span>
                  <div>{flujo.tratamientoFiscal === 'iva' ? 'Con IVA' : 'Sin IVA'}</div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {flujo !== null && <EditorDeFlujo key={flujo.id} flujo={flujo} />}
    </section>
  );
}
