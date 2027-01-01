import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useApi, useEmpresa } from '../../api/contexto';
import { claveConsulta, useMutacionApi } from '../../api/consultas';
import { datosOError } from '../../api/errores';
import { cabecera, useYo } from '../../ui/datos';
import { MensajeError } from '../../ui/MensajeError';
import { Encabezado } from '../../ayuda/Encabezado';

/** Fecha de hoy en La Paz (`AAAA-MM-DD`), la que usa la API para las vigencias. */
export function hoyEnLaPaz(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/La_Paz',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(ahora);
}

function texto(valor: unknown): string {
  if (valor === null || valor === undefined) return '—';
  return typeof valor === 'object' ? JSON.stringify(valor) : String(valor as string | number);
}

interface Parametro {
  clave: string;
  descripcion: string;
  personalizable: boolean;
  sentido?: 'menor_o_igual' | 'mayor_o_igual' | null;
  valorGlobal?: unknown;
  valorEmpresa?: unknown;
  valorVigente?: unknown;
  baseNormativa?: string;
}

type Accion = { tipo: 'fijar'; valor: number; vigenteDesde: string } | { tipo: 'retirar' };

function FilaParametro({ p, esAdministrador }: { p: Parametro; esAdministrador: boolean }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const hoy = hoyEnLaPaz();
  const [valor, setValor] = useState('');
  const [desde, setDesde] = useState(hoy);
  const { mutar, mutacion } = useMutacionApi(
    async (accion: Accion, _clave: string, empresa: string | null) => {
      const header = cabecera(empresa);
      if (accion.tipo === 'fijar') {
        datosOError(
          await api.PUT('/parametros/{clave}', {
            params: { path: { clave: p.clave }, header },
            body: { valor: accion.valor, vigenteDesde: accion.vigenteDesde },
          }),
        );
        setValor('');
      } else {
        datosOError(
          await api.DELETE('/parametros/{clave}', { params: { path: { clave: p.clave }, header } }),
        );
      }
      await queryClient.invalidateQueries({ queryKey: claveConsulta(empresa, 'parametros') });
    },
  );
  // Solo dígitos con hasta 2 decimales: «1e3» y similares no son valores válidos.
  const valorValido = /^\d+(\.\d{1,2})?$/.test(valor.trim());
  const numero = valorValido ? Number(valor.trim()) : 0;
  const fechaValida = desde >= hoy;
  const tienePropio = p.valorEmpresa !== undefined && p.valorEmpresa !== null;

  return (
    <>
      <tr>
        <td>
          <b>{p.descripcion}</b>
          <div className="mono small mut">{p.clave}</div>
          {p.baseNormativa !== undefined && <div className="small mut">{p.baseNormativa}</div>}
        </td>
        <td className="n mono">{texto(p.valorGlobal)}</td>
        <td className="n mono">{texto(p.valorEmpresa)}</td>
        <td className="n mono">
          <b>{texto(p.valorVigente)}</b>
        </td>
        <td>
          {p.personalizable ? (
            <span className="pill p-info">Personalizable</span>
          ) : (
            <span className="pill p-mut">Solo global</span>
          )}
        </td>
        <td>
          {esAdministrador && p.personalizable && (
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <input
                aria-label={`Valor propio de ${p.clave}`}
                inputMode="decimal"
                value={valor}
                style={{ width: 90 }}
                onChange={(e) => {
                  setValor(e.target.value);
                }}
              />
              <input
                aria-label={`Vigente desde, ${p.clave}`}
                type="date"
                min={hoy}
                value={desde}
                onChange={(e) => {
                  setDesde(e.target.value);
                }}
              />
              <button
                type="button"
                className="sm"
                disabled={!valorValido || !fechaValida || mutacion.isPending}
                onClick={() => {
                  mutar({ tipo: 'fijar', valor: numero, vigenteDesde: desde });
                }}
              >
                Fijar
              </button>
              {tienePropio && (
                <button
                  type="button"
                  className="sm bad"
                  disabled={mutacion.isPending}
                  onClick={() => {
                    mutar({ tipo: 'retirar' });
                  }}
                >
                  Retirar
                </button>
              )}
            </div>
          )}
          {!valorValido && valor.trim() !== '' && (
            <div className="small" style={{ color: 'var(--bad)' }}>
              Escriba un número no negativo con hasta 2 decimales, con punto decimal.
            </div>
          )}
          {!fechaValida && (
            <div className="small" style={{ color: 'var(--bad)' }}>
              La vigencia debe ser hoy o posterior.
            </div>
          )}
        </td>
      </tr>
      {mutacion.isError && (
        <tr>
          <td colSpan={6}>
            <MensajeError error={mutacion.error} />
          </td>
        </tr>
      )}
    </>
  );
}

export default function Pantalla() {
  const api = useApi();
  const { empresaId } = useEmpresa();
  const yo = useYo();
  const parametros = useQuery({
    queryKey: claveConsulta(empresaId, 'parametros'),
    enabled: empresaId !== null,
    queryFn: async () =>
      datosOError(
        await api.GET('/parametros', { params: { header: cabecera(empresaId), query: {} } }),
      ),
  });
  const error = parametros.error ?? yo.error;

  return (
    <section>
      <Encabezado vista="parametros" />
      <p className="lead">
        Valor global, valor propio de la empresa y el vigente hoy, con su base normativa. Un valor
        propio solo puede ser más estricto que el global y rige desde hoy o una fecha posterior.
      </p>
      {error !== null && <MensajeError error={error} />}
      {parametros.data === undefined ? (
        error === null && <p className="mut">Cargando parámetros…</p>
      ) : (
        <div className="tw">
          <table>
            <thead>
              <tr>
                <th>Parámetro</th>
                <th className="n">Global</th>
                <th className="n">Propio</th>
                <th className="n">Vigente</th>
                <th>Tipo</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {parametros.data.map((p) => (
                <FilaParametro
                  key={p.clave}
                  p={p}
                  esAdministrador={yo.data?.esAdministrador === true}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
