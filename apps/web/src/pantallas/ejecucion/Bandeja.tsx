import { useState } from 'react';
import { EtiquetaEstado, MensajeError, SinEmpresa, useEmpresaActiva } from './comun';
import { useBandeja, type FiltroEstado, type VistaBandeja } from './datos';

interface Props {
  onAbrir: (id: string, esSolicitante: boolean) => void;
  onNueva: () => void;
}

export function Bandeja({ onAbrir, onNueva }: Props) {
  const empresaId = useEmpresaActiva();
  const [vista, setVista] = useState<VistaBandeja>('pendientes');
  const [estado, setEstado] = useState<FiltroEstado>('');
  const consulta = useBandeja(empresaId, vista, estado);
  if (empresaId === null) return <SinEmpresa />;
  const elementos = consulta.data?.pages.flatMap((p) => p.elementos) ?? [];
  const totales = consulta.data?.pages[0]?.totales;

  return (
    <div className="stack">
      <div className="row">
        <div role="tablist" aria-label="Bandeja" className="row">
          <button
            type="button"
            role="tab"
            aria-selected={vista === 'pendientes'}
            className={vista === 'pendientes' ? 'pri' : ''}
            onClick={() => {
              setVista('pendientes');
              setEstado('');
            }}
          >
            Me corresponden
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={vista === 'todas'}
            className={vista === 'todas' ? 'pri' : ''}
            onClick={() => {
              setVista('todas');
            }}
          >
            Todas
          </button>
        </div>
        {vista === 'todas' && (
          <label className="small">
            Estado{' '}
            <select
              value={estado}
              onChange={(e) => {
                setEstado(e.target.value as FiltroEstado);
              }}
            >
              <option value="">Todos</option>
              <option value="en_curso">En curso</option>
              <option value="bloqueada">Bloqueada</option>
              <option value="rechazada">Rechazada</option>
              <option value="completada">Completada</option>
            </select>
          </label>
        )}
        <button type="button" className="pri" onClick={onNueva}>
          Nueva instancia
        </button>
      </div>
      {totales && (
        <p className="small mut">
          En curso: {totales.enCurso} · Bloqueadas: {totales.bloqueadas} · Rechazadas:{' '}
          {totales.rechazadas} · Completadas: {totales.completadas}
        </p>
      )}
      {consulta.isError && <MensajeError error={consulta.error} />}
      {consulta.isPending && <p className="mut">Cargando…</p>}
      {consulta.isSuccess && elementos.length === 0 && (
        <p className="mut">No hay instancias para mostrar.</p>
      )}
      {elementos.map((i) => (
        <button
          key={i.id}
          type="button"
          className="item"
          onClick={() => {
            onAbrir(i.id, i.esSolicitante);
          }}
        >
          <b>
            {i.codigo} · {i.flujo}
          </b>{' '}
          <EtiquetaEstado estado={i.estado} />
          {i.meCorresponde && <span className="pill p-ok">Le corresponde</span>}
          <div className="small mut">
            {i.descripcion} · {i.contraparte} · Bs {i.importe} · {i.solicitante}
            {i.pasoNombre !== '' && ` · Paso: ${i.pasoNombre}`}
          </div>
        </button>
      ))}
      {consulta.hasNextPage && (
        <button
          type="button"
          disabled={consulta.isFetchingNextPage}
          onClick={() => {
            void consulta.fetchNextPage();
          }}
        >
          Cargar más
        </button>
      )}
    </div>
  );
}
