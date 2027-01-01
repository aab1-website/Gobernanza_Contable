import { Suspense, useEffect, useRef, useState } from 'react';
import { useProveedorIdentidad } from '../identidad/contexto';
import { SelectorEmpresa } from '../empresa/SelectorEmpresa';
import { PANTALLAS } from '../pantallas/registro';
import { Icono, IconoMenu } from './Iconos';
import { guardarPreferencia, leerPreferencia, useEsAngosto, type PreferenciaMenu } from './menu';
import { VISTAS, hashDeVista, useVista } from './rutas';
import { confirmarSalida } from '../ui/salida';

/** Cabecera (empresa, persona, salir), menú lateral colapsable y la pantalla actual. */
export function Marco({ correo }: { correo: string }) {
  const proveedor = useProveedorIdentidad();
  const vista = useVista();
  const Pantalla = PANTALLAS[vista];
  const angosto = useEsAngosto();
  const [preferencia, setPreferencia] = useState<PreferenciaMenu>(leerPreferencia);
  const [abiertoMovil, setAbiertoMovil] = useState(false);
  const botonMenu = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLElement>(null);

  const panelAbierto = angosto && abiertoMovil;
  const expandido = angosto ? abiertoMovil : preferencia === 'expandido';
  const modoIconos = !angosto && preferencia === 'iconos';

  const alternar = () => {
    if (angosto) {
      setAbiertoMovil((abierto) => !abierto);
      return;
    }
    const siguiente: PreferenciaMenu = preferencia === 'expandido' ? 'iconos' : 'expandido';
    setPreferencia(siguiente);
    guardarPreferencia(siguiente);
  };

  // Al abrir el panel en pantalla angosta, el foco va al primer enlace.
  useEffect(() => {
    if (panelAbierto) menu.current?.querySelector<HTMLElement>('a')?.focus();
  }, [panelAbierto]);

  // Escape cierra el panel y devuelve el foco al botón; solo escucha mientras está abierto.
  useEffect(() => {
    if (!panelAbierto) return;
    const alTeclear = (evento: KeyboardEvent) => {
      if (evento.key !== 'Escape') return;
      setAbiertoMovil(false);
      botonMenu.current?.focus();
    };
    document.addEventListener('keydown', alTeclear);
    return () => {
      document.removeEventListener('keydown', alTeclear);
    };
  }, [panelAbierto]);

  return (
    <>
      <header className="top">
        <div className="barra-superior">
          <button
            ref={botonMenu}
            type="button"
            className="boton-menu"
            aria-label="Menú"
            aria-controls="menu-lateral"
            aria-expanded={expandido}
            onClick={alternar}
          >
            <IconoMenu />
          </button>
          <h1>Gobernanza Contable · Bolivia</h1>
          <div className="barra">
            <SelectorEmpresa />
            <span className="small mut">{correo}</span>
            <button
              type="button"
              className="sm"
              onClick={() => {
                if (confirmarSalida()) void proveedor.salir();
              }}
            >
              Salir
            </button>
          </div>
        </div>
      </header>
      <div
        className="cuerpo"
        data-menu={modoIconos ? 'iconos' : 'expandido'}
        data-movil-abierto={panelAbierto ? 'true' : 'false'}
      >
        <nav
          ref={menu}
          id="menu-lateral"
          className="menu-lateral"
          aria-label="Vistas"
          hidden={angosto && !abiertoMovil}
        >
          {VISTAS.map((v) =>
            'deshabilitada' in v ? (
              <span
                key={v.id}
                className="deshabilitada"
                aria-disabled="true"
                title="Disponible en la fase 4"
              >
                <Icono vista={v.id} />
                <span className="etiqueta">{v.titulo}</span>
              </span>
            ) : (
              <a
                key={v.id}
                href={hashDeVista(v.id)}
                className={v.id === vista ? 'on' : undefined}
                aria-current={v.id === vista ? 'page' : undefined}
                title={modoIconos ? v.titulo : undefined}
                onClick={() => {
                  setAbiertoMovil(false);
                }}
              >
                <Icono vista={v.id} />
                <span className="etiqueta">{v.titulo}</span>
              </a>
            ),
          )}
        </nav>
        {panelAbierto && (
          <div
            className="velo"
            aria-hidden="true"
            onClick={() => {
              setAbiertoMovil(false);
            }}
          />
        )}
        <main className="contenido">
          <Suspense fallback={<p className="mut">Cargando…</p>}>
            <Pantalla />
          </Suspense>
        </main>
      </div>
    </>
  );
}
