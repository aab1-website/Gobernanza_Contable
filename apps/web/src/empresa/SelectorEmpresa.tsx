import { useQuery } from '@tanstack/react-query';
import { useApi, useEmpresa } from '../api/contexto';
import { claveConsulta } from '../api/consultas';
import { datosOError } from '../api/errores';
import { confirmarSalida } from '../ui/salida';

/** Selector de la cabecera: lista `GET /empresas`; al cambiar, la caché se vacía. */
export function SelectorEmpresa() {
  const api = useApi();
  const { empresaId, seleccionar } = useEmpresa();
  const empresas = useQuery({
    queryKey: claveConsulta(null, 'empresas'),
    retry: false,
    queryFn: async () => datosOError(await api.GET('/empresas')),
  });

  return (
    <label className="selector-empresa">
      Empresa
      <select
        value={empresaId ?? ''}
        disabled={empresas.isPending}
        onChange={(e) => {
          if (!confirmarSalida()) return;
          seleccionar(e.target.value === '' ? null : e.target.value);
        }}
      >
        <option value="">
          {empresas.isError ? 'No se pudieron cargar las empresas' : 'Seleccione una empresa'}
        </option>
        {empresas.data?.map((empresa) => (
          <option key={empresa.id} value={empresa.id}>
            {empresa.razonSocial}
          </option>
        ))}
      </select>
    </label>
  );
}
