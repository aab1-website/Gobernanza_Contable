import { useState, type FormEvent } from 'react';
import { useEstadoIdentidad, useProveedorIdentidad } from './contexto';
import { traducirErrorIdentidad } from './errores-identidad';

/** Pantalla de ingreso: correo y contraseña, Google y, si se exige, el código TOTP. */
export function Ingreso() {
  const proveedor = useProveedorIdentidad();
  const estado = useEstadoIdentidad();
  const [correo, setCorreo] = useState('');
  const [clave, setClave] = useState('');
  const [codigo, setCodigo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function ejecutar(accion: () => Promise<void>) {
    setError(null);
    setOcupado(true);
    try {
      await accion();
    } catch (causa) {
      setError(traducirErrorIdentidad(causa));
    } finally {
      setOcupado(false);
    }
  }

  function enviarCredenciales(evento: FormEvent) {
    evento.preventDefault();
    void ejecutar(() => proveedor.ingresarConCorreo(correo, clave));
  }

  function enviarCodigo(evento: FormEvent) {
    evento.preventDefault();
    void ejecutar(async () => {
      await proveedor.resolverTotp(codigo.trim());
      setCodigo('');
    });
  }

  return (
    <main className="wrap ingreso">
      <div className="panel stack">
        <h1>Gobernanza Contable</h1>
        {estado.tipo === 'sinSesion' && estado.aviso !== undefined && (
          <p className="msg m-ok" role="status">
            {estado.aviso}
          </p>
        )}
        {estado.tipo === 'segundoFactor' ? (
          <form className="stack" onSubmit={enviarCodigo}>
            <h2>Verificación en dos pasos</h2>
            <label>
              Código de su aplicación de autenticación
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                value={codigo}
                onChange={(e) => {
                  setCodigo(e.target.value);
                }}
              />
            </label>
            <button className="pri" type="submit" disabled={ocupado || codigo.trim() === ''}>
              Verificar
            </button>
            <button
              type="button"
              disabled={ocupado}
              onClick={() => void ejecutar(() => proveedor.salir())}
            >
              Cancelar
            </button>
          </form>
        ) : (
          <form className="stack" onSubmit={enviarCredenciales}>
            <h2>Ingresar</h2>
            <p className="lead">El acceso es solo por invitación.</p>
            <label>
              Correo electrónico
              <input
                type="email"
                autoComplete="username"
                value={correo}
                onChange={(e) => {
                  setCorreo(e.target.value);
                }}
              />
            </label>
            <label>
              Contraseña
              <input
                type="password"
                autoComplete="current-password"
                value={clave}
                onChange={(e) => {
                  setClave(e.target.value);
                }}
              />
            </label>
            <button className="pri" type="submit" disabled={ocupado || correo === ''}>
              Ingresar
            </button>
            <button
              type="button"
              disabled={ocupado}
              onClick={() => void ejecutar(() => proveedor.ingresarConGoogle())}
            >
              Ingresar con Google
            </button>
          </form>
        )}
        {error !== null && (
          <p className="msg m-bad" role="alert">
            {error}
          </p>
        )}
      </div>
    </main>
  );
}
