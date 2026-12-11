import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useApi, useEmpresa } from '../../api/contexto';
import { claveConsulta, useMutacionApi } from '../../api/consultas';
import { datosOError } from '../../api/errores';
import { cabecera, useFlujos, useYo } from '../../ui/datos';
import { irA } from '../../ui/hash';
import { MensajeError } from '../../ui/MensajeError';
import { Encabezado } from '../../ayuda/Encabezado';

type Familia = 'costo' | 'ingreso';
type Tratamiento = 'iva' | 'sin_iva';

interface NuevoFlujo {
  nombre: string;
  familia: Familia;
  tratamientoFiscal: Tratamiento;
}

function FormularioNuevoFlujo({ alCerrar }: { alCerrar: () => void }) {
  const api = useApi();
  const { empresaId } = useEmpresa();
  const queryClient = useQueryClient();
  const [nombre, setNombre] = useState('');
  const [familia, setFamilia] = useState<Familia>('costo');
  const [tratamiento, setTratamiento] = useState<Tratamiento>('iva');
  const { mutar, mutacion } = useMutacionApi(
    async (cuerpo: NuevoFlujo, clave: string, empresa: string | null) => {
      const flujo = datosOError(
        await api.POST('/flujos', {
          params: { header: { ...cabecera(empresa), 'Idempotency-Key': clave } },
          body: cuerpo,
        }),
      );
      await queryClient.invalidateQueries({ queryKey: claveConsulta(empresaId, 'flujos') });
      alCerrar();
      return flujo;
    },
  );
  const nombreValido = nombre.trim().length >= 3 && nombre.trim().length <= 120;
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    if (nombreValido) mutar({ nombre: nombre.trim(), familia, tratamientoFiscal: tratamiento });
  };
  return (
    <form className="panel" style={{ marginBottom: 12 }} onSubmit={enviar}>
      <h3>Nuevo flujo</h3>
      <div className="form">
        <label className="full">
          Nombre
          <input
            value={nombre}
            maxLength={120}
            onChange={(e) => {
              setNombre(e.target.value);
            }}
          />
        </label>
        <label>
          Familia
          <select
            value={familia}
            onChange={(e) => {
              setFamilia(e.target.value as Familia);
            }}
          >
            <option value="costo">Costo</option>
            <option value="ingreso">Ingreso</option>
          </select>
        </label>
        <label>
          Tratamiento fiscal
          <select
            value={tratamiento}
            onChange={(e) => {
              setTratamiento(e.target.value as Tratamiento);
            }}
          >
            <option value="iva">Con IVA</option>
            <option value="sin_iva">Sin IVA</option>
          </select>
        </label>
      </div>
      {mutacion.isError && <MensajeError error={mutacion.error} />}
      <div className="row" style={{ marginTop: 10 }}>
        <button type="submit" className="pri" disabled={!nombreValido || mutacion.isPending}>
          Crear flujo
        </button>
        <button type="button" onClick={alCerrar}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

export default function Pantalla() {
  const flujos = useFlujos();
  const esAdministrador = useYo().data?.esAdministrador === true;
  const [creando, setCreando] = useState(false);

  return (
    <section>
      <Encabezado vista="flujos" />
      <p className="lead">
        Cada empresa parte de las plantillas globales de flujos estándar y las adapta a su
        gobernanza. Los cambios son solo suyos; las instancias en curso conservan la versión con la
        que nacieron.
      </p>
      {esAdministrador && (
        <div className="row" style={{ marginBottom: 12 }}>
          <button
            type="button"
            className="pri"
            onClick={() => {
              setCreando(true);
            }}
          >
            Nuevo flujo
          </button>
        </div>
      )}
      {creando && (
        <FormularioNuevoFlujo
          alCerrar={() => {
            setCreando(false);
          }}
        />
      )}
      {flujos.isError && <MensajeError error={flujos.error} />}
      {flujos.data === undefined ? (
        !flujos.isError && <p className="mut">Cargando flujos…</p>
      ) : (
        <div className="tw">
          <table>
            <thead>
              <tr>
                <th>Flujo</th>
                <th>Familia</th>
                <th>Tratamiento</th>
                <th>Versión</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {flujos.data.map((f) => (
                <tr key={f.id}>
                  <td>
                    <b>{f.nombre}</b>
                    {f.codigoApqc !== undefined && <div className="mut small">{f.codigoApqc}</div>}
                  </td>
                  <td>
                    <span className={`pill ${f.familia === 'costo' ? 'p-warn' : 'p-info'}`}>
                      {f.familia === 'costo' ? 'Costo' : 'Ingreso'}
                    </span>
                  </td>
                  <td>{f.tratamientoFiscal === 'iva' ? 'Con IVA' : 'Sin IVA'}</td>
                  <td className="mono">
                    {f.versionVigente === null ? 'Sin publicar' : `v${String(f.versionVigente)}`}
                  </td>
                  <td>
                    <div className="row">
                      <button
                        type="button"
                        className="sm"
                        onClick={() => {
                          irA('disenador', { flujo: f.id });
                        }}
                      >
                        Diseñar
                      </button>
                      <button
                        type="button"
                        className="sm"
                        onClick={() => {
                          irA('ejecucion', { flujo: f.id });
                        }}
                      >
                        Ejecutar
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {flujos.data.length === 0 && (
                <tr>
                  <td colSpan={5} className="mut">
                    La empresa aún no tiene flujos.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
