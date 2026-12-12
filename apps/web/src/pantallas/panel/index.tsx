import { useQuery } from '@tanstack/react-query';
import { useApi } from '../../api/contexto';
import { OPCIONES_DATOS_DE_CONTROL, claveConsulta, useMutacionApi } from '../../api/consultas';
import { datosOError } from '../../api/errores';
import { useBandeja, useFlujos } from '../ejecucion/datos';
import {
  EtiquetaEstado,
  MensajeError,
  SinEmpresa,
  formatearFecha,
  useEmpresaActiva,
} from '../ejecucion/comun';
import { Encabezado } from '../../ayuda/Encabezado';

const LIMITE_CAMBIOS = 20;

function useCambios(empresaId: string | null) {
  const api = useApi();
  return useQuery({
    ...OPCIONES_DATOS_DE_CONTROL,
    queryKey: claveConsulta(empresaId, 'cambios', LIMITE_CAMBIOS),
    enabled: empresaId !== null,
    queryFn: async () =>
      datosOError(
        await api.GET('/cambios', {
          params: {
            header: { 'X-Empresa-Id': empresaId ?? '' },
            query: { limite: LIMITE_CAMBIOS },
          },
        }),
      ),
  });
}

/** Mensaje del prototipo para el resultado de la verificación de la cadena. */
export function mensajeIntegridad(r: {
  integra: boolean;
  acciones: number;
  primeraAlterada?: number | null;
}): string {
  return r.integra
    ? `Cadena íntegra: ${String(r.acciones)} acciones verificadas`
    : `Cadena alterada desde la acción ${String(r.primeraAlterada ?? '?')}`;
}

function VerificarIntegridad() {
  const api = useApi();
  const { mutar, mutacion } = useMutacionApi(
    async (_: null, _clave: string, empresa: string | null) =>
      datosOError(
        await api.POST('/integridad/verificaciones', {
          params: { header: { 'X-Empresa-Id': empresa ?? '' } },
        }),
      ),
  );
  return (
    <div className="panel stack">
      <h3>Integridad de la bitácora</h3>
      <div>
        <button
          type="button"
          disabled={mutacion.isPending}
          onClick={() => {
            mutar(null);
          }}
        >
          Verificar integridad
        </button>
      </div>
      {mutacion.isError && <MensajeError error={mutacion.error} />}
      {mutacion.isSuccess && (
        <div className={`msg ${mutacion.data.integra ? 'm-ok' : 'm-bad'}`} role="status">
          {mensajeIntegridad(mutacion.data)}
        </div>
      )}
    </div>
  );
}

export default function Pantalla() {
  const empresaId = useEmpresaActiva();
  const bandeja = useBandeja(empresaId, 'pendientes', '', 10);
  const flujos = useFlujos(empresaId);
  const cambios = useCambios(empresaId);

  if (empresaId === null) {
    return (
      <section>
        <Encabezado vista="panel" />
        <SinEmpresa />
      </section>
    );
  }
  const primera = bandeja.data?.pages[0];
  const totales = primera?.totales;
  const mias = (primera?.elementos ?? []).filter((i) => i.meCorresponde);

  return (
    <section>
      <Encabezado vista="panel" />
      <div className="kpis">
        <div className="kpi">
          <b>{totales?.enCurso ?? '–'}</b>
          <span>En curso</span>
        </div>
        <div className="kpi">
          <b>{totales?.bloqueadas ?? '–'}</b>
          <span>Bloqueadas</span>
        </div>
        <div className="kpi">
          <b>{totales?.rechazadas ?? '–'}</b>
          <span>Rechazadas</span>
        </div>
        <div className="kpi">
          <b>{totales?.completadas ?? '–'}</b>
          <span>Completadas</span>
        </div>
        <div className="kpi">
          <b>{flujos.data?.length ?? '–'}</b>
          <span>Flujos</span>
        </div>
      </div>
      {bandeja.isError && <MensajeError error={bandeja.error} />}
      {flujos.isError && <MensajeError error={flujos.error} />}
      <div className="grid2 wide">
        <div className="panel stack">
          <h3>Me corresponden</h3>
          {bandeja.isSuccess && mias.length === 0 && (
            <p className="mut">No tiene instancias pendientes.</p>
          )}
          {mias.map((i) => (
            <div key={i.id} className="item">
              <b>
                {i.codigo} · {i.flujo}
              </b>{' '}
              <EtiquetaEstado estado={i.estado} />
              <div className="small mut">
                {i.descripcion} · Bs {i.importe}
                {i.pasoNombre !== '' && ` · Paso: ${i.pasoNombre}`}
              </div>
            </div>
          ))}
          <p className="small">
            <a href="#/ejecucion">Ir a Ejecución</a>
          </p>
        </div>
        <VerificarIntegridad key={empresaId} />
      </div>
      <div className="panel stack">
        <h3>Últimos cambios de gobernanza</h3>
        {cambios.isError && <MensajeError error={cambios.error} />}
        {cambios.isSuccess && cambios.data.elementos.length === 0 && (
          <p className="mut">Todavía no hay cambios.</p>
        )}
        {cambios.data && cambios.data.elementos.length > 0 && (
          <div className="tw">
            <table>
              <thead>
                <tr>
                  <th>N.º</th>
                  <th>Objeto</th>
                  <th>Resultado</th>
                  <th>Actor</th>
                  <th>Fecha</th>
                </tr>
              </thead>
              <tbody>
                {cambios.data.elementos.map((c) => (
                  <tr key={c.secuencia}>
                    <td>{c.secuencia}</td>
                    <td>{c.objeto}</td>
                    <td>{c.resultado}</td>
                    <td>{c.actor}</td>
                    <td>{formatearFecha(c.creadoEn)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
