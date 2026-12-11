import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useApi, useEmpresa } from '../../api/contexto';
import { claveConsulta, useMutacionApi } from '../../api/consultas';
import { datosOError } from '../../api/errores';
import { cabecera, useRoles, useYo } from '../../ui/datos';
import { ListaAvisos, MensajeError } from '../../ui/MensajeError';
import { analizarTramos, nuevaClaveFila, type FilaTramo } from './modelo';
import { Encabezado } from '../../ayuda/Encabezado';

type Familia = 'costo' | 'ingreso';

interface Tramo {
  familia: Familia;
  desde: number;
  hasta: number | null;
  rol: string;
}

function TablaFamilia({
  familia,
  tramos,
  roles,
  esAdministrador,
}: {
  familia: Familia;
  tramos: readonly Tramo[];
  roles: readonly string[];
  esAdministrador: boolean;
}) {
  const api = useApi();
  const { empresaId } = useEmpresa();
  const queryClient = useQueryClient();
  const aFilas = (origen: readonly Tramo[]): FilaTramo[] =>
    origen.map((t) => ({
      clave: nuevaClaveFila(),
      desde: String(t.desde),
      hasta: t.hasta === null ? '' : String(t.hasta),
      rol: t.rol,
    }));
  const [filas, setFilas] = useState<FilaTramo[]>(() => aFilas(tramos));
  const [avisos, setAvisos] = useState<readonly string[]>([]);
  const [guardada, setGuardada] = useState(false);
  const analisis = useMemo(() => analizarTramos(filas), [filas]);

  const { mutar, mutacion } = useMutacionApi(
    async (cuerpo: { desde: number; hasta: number | null; rol: string }[], _clave, empresa) => {
      const r = datosOError(
        await api.PUT('/matriz/{familia}', {
          params: { path: { familia }, header: cabecera(empresa) },
          body: { tramos: cuerpo },
        }),
      );
      setFilas(aFilas(r.tramos));
      setAvisos(r.avisos);
      setGuardada(true);
      await queryClient.invalidateQueries({ queryKey: claveConsulta(empresaId, 'matriz') });
      return r;
    },
  );

  const cambiar = (clave: number, cambios: Partial<FilaTramo>) => {
    setGuardada(false);
    setFilas((actuales) => actuales.map((f) => (f.clave === clave ? { ...f, ...cambios } : f)));
  };

  return (
    <div className="stack" style={{ marginBottom: 20 }}>
      <h3>{familia === 'costo' ? 'Costos' : 'Ingresos'}</h3>
      <div className="tw">
        <table>
          <thead>
            <tr>
              <th className="n">Desde Bs</th>
              <th className="n">Hasta Bs (excluido)</th>
              <th>Rol que aprueba</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {filas.map((f, i) => (
              <tr key={f.clave}>
                <td>
                  <input
                    aria-label={`${familia}: desde, fila ${String(i + 1)}`}
                    inputMode="decimal"
                    value={f.desde}
                    disabled={!esAdministrador}
                    onChange={(e) => {
                      cambiar(f.clave, { desde: e.target.value });
                    }}
                  />
                </td>
                <td>
                  <input
                    aria-label={`${familia}: hasta, fila ${String(i + 1)}`}
                    inputMode="decimal"
                    value={f.hasta}
                    placeholder="Sin límite"
                    disabled={!esAdministrador}
                    onChange={(e) => {
                      cambiar(f.clave, { hasta: e.target.value });
                    }}
                  />
                </td>
                <td>
                  <select
                    aria-label={`${familia}: rol, fila ${String(i + 1)}`}
                    value={f.rol}
                    disabled={!esAdministrador}
                    onChange={(e) => {
                      cambiar(f.clave, { rol: e.target.value });
                    }}
                  >
                    <option value="">—</option>
                    {(f.rol !== '' && !roles.includes(f.rol) ? [...roles, f.rol] : roles).map(
                      (r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ),
                    )}
                  </select>
                </td>
                <td>
                  {esAdministrador && (
                    <button
                      type="button"
                      className="sm bad"
                      onClick={() => {
                        setGuardada(false);
                        setFilas((actuales) => actuales.filter((x) => x.clave !== f.clave));
                      }}
                    >
                      Quitar
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {filas.length === 0 && (
              <tr>
                <td colSpan={4} className="mut">
                  Sin tramos: ninguna instancia de esta familia podrá decidirse por matriz.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {analisis.errores.length > 0 && (
        <div className="msg m-bad" role="alert">
          <ul className="clean">
            {analisis.errores.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}
      {mutacion.isError && <MensajeError error={mutacion.error} />}
      {guardada && <div className="msg m-ok">Matriz de {familia} guardada.</div>}
      <ListaAvisos titulo="Avisos de la matriz" avisos={avisos} />
      {esAdministrador && (
        <div className="row">
          <button
            type="button"
            onClick={() => {
              setGuardada(false);
              const clave = nuevaClaveFila();
              setFilas((actuales) => [...actuales, { clave, desde: '0', hasta: '', rol: '' }]);
            }}
          >
            Agregar tramo
          </button>
          <button
            type="button"
            className="pri"
            disabled={analisis.tramos === null || mutacion.isPending}
            onClick={() => {
              if (analisis.tramos !== null) mutar(analisis.tramos);
            }}
          >
            Guardar
          </button>
        </div>
      )}
    </div>
  );
}

export default function Pantalla() {
  const api = useApi();
  const { empresaId } = useEmpresa();
  const yo = useYo();
  const roles = useRoles();
  const matriz = useQuery({
    queryKey: claveConsulta(empresaId, 'matriz'),
    enabled: empresaId !== null,
    queryFn: async () =>
      datosOError(await api.GET('/matriz', { params: { header: cabecera(empresaId) } })),
  });
  const nombresRoles = useMemo(() => (roles.data ?? []).map((r) => r.nombre), [roles.data]);
  const error = matriz.error ?? roles.error ?? yo.error;

  return (
    <section>
      <Encabezado vista="matriz" />
      <p className="lead">
        Define qué rol aprueba según la familia y el importe. Los pasos de decisión configurados
        «por matriz» la consultan al ejecutarse (COSO, principio 3; ISO 37001, 5.3.3).
      </p>
      {error !== null && <MensajeError error={error} />}
      {matriz.data === undefined || roles.isPending || yo.isPending
        ? error === null && <p className="mut">Cargando la matriz…</p>
        : (['costo', 'ingreso'] as const).map((familia) => (
            <TablaFamilia
              key={familia}
              familia={familia}
              tramos={matriz.data.filter((t) => t.familia === familia)}
              roles={nombresRoles}
              esAdministrador={yo.data?.esAdministrador === true}
            />
          ))}
    </section>
  );
}
