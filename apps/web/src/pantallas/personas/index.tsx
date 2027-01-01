import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useApi, useEmpresa } from '../../api/contexto';
import { claveConsulta, useMutacionApi } from '../../api/consultas';
import { datosOError } from '../../api/errores';
import { cabecera, useRoles, useYo } from '../../ui/datos';
import { MensajeError } from '../../ui/MensajeError';
import { Encabezado } from '../../ayuda/Encabezado';

type Accion =
  | { tipo: 'asignar'; usuarioId: string; rolId: string }
  | { tipo: 'retirar'; usuarioId: string; rolId: string }
  | { tipo: 'membresia'; usuarioId: string; activa: boolean }
  | { tipo: 'crearRol'; nombre: string };

interface Rol {
  id: string;
  nombre: string;
  reservado: boolean;
}

function SelectorDeRol({
  roles,
  alAsignar,
  deshabilitado,
}: {
  roles: readonly Rol[];
  alAsignar: (rolId: string) => void;
  deshabilitado: boolean;
}) {
  const [rolId, setRolId] = useState('');
  return (
    <div className="row">
      <select
        aria-label="Rol por asignar"
        value={rolId}
        onChange={(e) => {
          setRolId(e.target.value);
        }}
      >
        <option value="">Asignar rol…</option>
        {roles.map((r) => (
          <option key={r.id} value={r.id}>
            {r.nombre}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="sm"
        disabled={rolId === '' || deshabilitado}
        onClick={() => {
          alAsignar(rolId);
          setRolId('');
        }}
      >
        Asignar
      </button>
    </div>
  );
}

export default function Pantalla() {
  const api = useApi();
  const { empresaId } = useEmpresa();
  const queryClient = useQueryClient();
  const yo = useYo();
  const roles = useRoles();
  const personas = useQuery({
    queryKey: claveConsulta(empresaId, 'personas'),
    enabled: empresaId !== null,
    queryFn: async () =>
      datosOError(await api.GET('/personas', { params: { header: cabecera(empresaId) } })),
  });
  const [nombreRol, setNombreRol] = useState('');

  const { mutar, mutacion } = useMutacionApi(
    async (accion: Accion, _clave: string, empresa: string | null) => {
      const header = cabecera(empresa);
      switch (accion.tipo) {
        case 'asignar':
          datosOError(
            await api.POST('/personas/{usuarioId}/roles', {
              params: { path: { usuarioId: accion.usuarioId }, header },
              body: { rolId: accion.rolId },
            }),
          );
          break;
        case 'retirar':
          datosOError(
            await api.DELETE('/personas/{usuarioId}/roles/{rolId}', {
              params: { path: { usuarioId: accion.usuarioId, rolId: accion.rolId }, header },
            }),
          );
          break;
        case 'membresia':
          datosOError(
            await api.PATCH('/personas/{usuarioId}', {
              params: { path: { usuarioId: accion.usuarioId }, header },
              body: { activa: accion.activa },
            }),
          );
          break;
        case 'crearRol':
          datosOError(
            await api.POST('/roles', { params: { header }, body: { nombre: accion.nombre } }),
          );
          setNombreRol('');
          break;
      }
      await queryClient.invalidateQueries({ queryKey: claveConsulta(empresa, 'personas') });
      await queryClient.invalidateQueries({ queryKey: claveConsulta(empresa, 'roles') });
    },
  );

  const esAdministrador = yo.data?.esAdministrador === true;
  const yoId = yo.data?.usuarioId?.toLowerCase();
  const error = personas.error ?? roles.error ?? yo.error;
  const listaRoles = roles.data ?? [];

  const crearRol = (e: FormEvent) => {
    e.preventDefault();
    const nombre = nombreRol.trim();
    if (nombre.length >= 2) mutar({ tipo: 'crearRol', nombre });
  };

  return (
    <section>
      <Encabezado vista="personas" />
      <p className="lead">
        La invitación de personas nuevas la hace el administrador de la plataforma. Aquí se asignan
        sus roles y se activa o desactiva su membresía en la empresa.
      </p>
      {error !== null && <MensajeError error={error} />}
      {mutacion.isError && <MensajeError error={mutacion.error} />}
      {personas.data === undefined ? (
        error === null && <p className="mut">Cargando personas…</p>
      ) : (
        <div className="tw">
          <table>
            <thead>
              <tr>
                <th>Persona</th>
                <th>Membresía</th>
                <th>Roles vigentes</th>
                {esAdministrador && <th />}
              </tr>
            </thead>
            <tbody>
              {personas.data.map((p) => {
                const esPropia = p.usuarioId.toLowerCase() === yoId;
                return (
                  <tr key={p.usuarioId}>
                    <td>
                      <b>{p.nombre}</b>
                      <div className="mut small">Desde {p.desde}</div>
                    </td>
                    <td>
                      <span className={`pill ${p.activa ? 'p-ok' : 'p-mut'}`}>
                        {p.activa ? 'Activa' : 'Inactiva'}
                      </span>
                    </td>
                    <td>
                      <div className="row" style={{ flexWrap: 'wrap' }}>
                        {p.roles.length === 0 && <span className="mut small">Sin roles</span>}
                        {p.roles.map((r) => (
                          <span key={`${r.rolId}-${r.desde}`} className="pill p-info">
                            {r.rol}
                            {esAdministrador && !esPropia && (
                              <button
                                type="button"
                                className="sm bad"
                                aria-label={`Retirar el rol ${r.rol} a ${p.nombre}`}
                                disabled={mutacion.isPending}
                                onClick={() => {
                                  mutar({
                                    tipo: 'retirar',
                                    usuarioId: p.usuarioId,
                                    rolId: r.rolId,
                                  });
                                }}
                              >
                                ×
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                    </td>
                    {esAdministrador && (
                      <td>
                        {esPropia ? (
                          <span className="small mut">
                            Sus propios roles y su membresía los cambia otro administrador.
                          </span>
                        ) : (
                          <div className="stack" style={{ gap: 6 }}>
                            <SelectorDeRol
                              roles={listaRoles}
                              deshabilitado={mutacion.isPending}
                              alAsignar={(rolId) => {
                                mutar({ tipo: 'asignar', usuarioId: p.usuarioId, rolId });
                              }}
                            />
                            <button
                              type="button"
                              className="sm"
                              disabled={mutacion.isPending}
                              onClick={() => {
                                mutar({
                                  tipo: 'membresia',
                                  usuarioId: p.usuarioId,
                                  activa: !p.activa,
                                });
                              }}
                            >
                              {p.activa ? 'Desactivar membresía' : 'Activar membresía'}
                            </button>
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <h3 style={{ marginTop: 20 }}>Roles de la empresa</h3>
      <div className="row" style={{ flexWrap: 'wrap', marginBottom: 10 }}>
        {listaRoles.map((r) => (
          <span key={r.id} className="pill p-mut">
            {r.nombre}
          </span>
        ))}
      </div>
      {esAdministrador && (
        <form className="row" onSubmit={crearRol}>
          <label>
            Nuevo rol
            <input
              value={nombreRol}
              maxLength={120}
              onChange={(e) => {
                setNombreRol(e.target.value);
              }}
            />
          </label>
          <button
            type="submit"
            className="sm"
            style={{ alignSelf: 'end' }}
            disabled={nombreRol.trim().length < 2 || mutacion.isPending}
          >
            Crear rol
          </button>
        </form>
      )}
    </section>
  );
}
