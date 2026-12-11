import { useQuery } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useApi } from '../../api/contexto';
import { claveConsulta } from '../../api/consultas';
import { datosOError } from '../../api/errores';
import { useProveedorIdentidad, useEstadoIdentidad } from '../../identidad/contexto';
import type { EnrolamientoTotp } from '../../identidad/proveedor';
import { useEmpresaActiva } from '../ejecucion/comun';
import { Encabezado } from '../../ayuda/Encabezado';

function useYo(empresaId: string | null) {
  const api = useApi();
  return useQuery({
    // Lo que dice el token puede cambiar en cualquier momento: no se reutiliza.
    staleTime: 0,
    gcTime: 0,
    queryKey: claveConsulta(empresaId, 'yo'),
    enabled: empresaId !== null,
    queryFn: async () =>
      datosOError(
        await api.GET('/yo', { params: { header: { 'X-Empresa-Id': empresaId ?? '' } } }),
      ),
  });
}

function CodigoQr({ url }: { url: string }) {
  const lienzo = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (lienzo.current !== null) {
      void QRCode.toCanvas(lienzo.current, url, { width: 200 });
    }
  }, [url]);
  return <canvas ref={lienzo} aria-label="Código QR para la aplicación de autenticación" />;
}

function mensajeDe(error: unknown): string {
  return error instanceof Error && error.message !== ''
    ? error.message
    : 'No se pudo completar la operación. Intente de nuevo.';
}

function Enrolamiento() {
  const proveedor = useProveedorIdentidad();
  const [clave, setClave] = useState('');
  const [datos, setDatos] = useState<EnrolamientoTotp | null>(null);
  const [codigo, setCodigo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function iniciar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setOcupado(true);
    try {
      setDatos(await proveedor.enrolarTotp(clave === '' ? undefined : clave));
    } catch (falla) {
      setError(mensajeDe(falla));
    } finally {
      setOcupado(false);
    }
  }

  async function confirmar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setOcupado(true);
    try {
      await proveedor.confirmarEnrolamiento(codigo.trim());
    } catch (falla) {
      setError(mensajeDe(falla));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="panel stack">
      <h3>Verificación en dos pasos (TOTP)</h3>
      {datos === null ? (
        <form
          className="stack"
          onSubmit={(e) => {
            void iniciar(e);
          }}
        >
          <label>
            Contraseña (solo si ingresó con correo y contraseña)
            <input
              type="password"
              autoComplete="current-password"
              value={clave}
              onChange={(e) => {
                setClave(e.target.value);
              }}
            />
          </label>
          <div>
            <button type="submit" className="pri" disabled={ocupado}>
              Activar verificación en dos pasos
            </button>
          </div>
        </form>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            void confirmar(e);
          }}
        >
          <p>Escanee el código con su aplicación de autenticación.</p>
          <CodigoQr url={datos.urlQr} />
          <p>
            Si no puede escanearlo, cargue esta clave a mano:{' '}
            <code className="mono hash">{datos.secreto}</code>
          </p>
          <label>
            Código de 6 dígitos
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              value={codigo}
              onChange={(e) => {
                setCodigo(e.target.value);
              }}
            />
          </label>
          <p className="small mut">
            Al confirmar se cierra la sesión: ingrese de nuevo con el código.
          </p>
          <div>
            <button type="submit" className="pri" disabled={ocupado || codigo.trim() === ''}>
              Confirmar
            </button>
          </div>
        </form>
      )}
      {error !== null && (
        <div className="msg m-bad" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

export default function Pantalla() {
  const empresaId = useEmpresaActiva();
  const estado = useEstadoIdentidad();
  const yo = useYo(empresaId);
  const correo = estado.tipo === 'activo' ? estado.correo : null;

  return (
    <section>
      <Encabezado vista="cuenta" />
      <div className="stack">
        <div className="panel stack">
          {correo !== null && <p>Persona: {correo}</p>}
          {empresaId === null && (
            <p className="mut">Elija una empresa para ver el estado de su verificación.</p>
          )}
          {yo.isPending && empresaId !== null && <p className="mut">Cargando…</p>}
          {yo.isError && (
            <div className="msg m-bad" role="alert">
              No se pudo leer el estado de su sesión.
            </div>
          )}
          {yo.isSuccess &&
            (yo.data.segundoFactor === null ? (
              <div className="msg m-warn">
                La sesión actual no trae verificación en dos pasos. Las decisiones la exigen.
              </div>
            ) : (
              <div className="msg m-ok">La sesión actual trae verificación en dos pasos.</div>
            ))}
        </div>
        <Enrolamiento />
      </div>
    </section>
  );
}
