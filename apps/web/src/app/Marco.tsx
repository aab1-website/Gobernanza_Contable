import { Suspense } from 'react';
import { useProveedorIdentidad } from '../identidad/contexto';
import { SelectorEmpresa } from '../empresa/SelectorEmpresa';
import { PANTALLAS } from '../pantallas/registro';
import { VISTAS, hashDeVista, useVista } from './rutas';

/** Cabecera (empresa, persona, salir), navegación por vistas y la pantalla actual. */
export function Marco({ correo }: { correo: string }) {
  const proveedor = useProveedorIdentidad();
  const vista = useVista();
  const Pantalla = PANTALLAS[vista];

  return (
    <>
      <header className="top">
        <div className="wrap">
          <div className="brand">
            <h1>Gobernanza Contable · Bolivia</h1>
            <div className="barra">
              <SelectorEmpresa />
              <span className="small mut">{correo}</span>
              <button
                type="button"
                className="sm"
                onClick={() => {
                  void proveedor.salir();
                }}
              >
                Salir
              </button>
            </div>
          </div>
          <nav aria-label="Vistas">
            {VISTAS.map((v) =>
              'deshabilitada' in v ? (
                <span
                  key={v.id}
                  className="deshabilitada"
                  aria-disabled="true"
                  title="Disponible en la fase 4"
                >
                  {v.titulo}
                </span>
              ) : (
                <a
                  key={v.id}
                  href={hashDeVista(v.id)}
                  className={v.id === vista ? 'on' : undefined}
                  aria-current={v.id === vista ? 'page' : undefined}
                >
                  {v.titulo}
                </a>
              ),
            )}
          </nav>
        </div>
      </header>
      <main className="wrap">
        <Suspense fallback={<p className="mut">Cargando…</p>}>
          <Pantalla />
        </Suspense>
      </main>
    </>
  );
}
