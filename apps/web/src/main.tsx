import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Aplicacion } from './app/Aplicacion';
import { leerConfiguracion } from './configuracion';
import type { ProveedorIdentidad } from './identidad/proveedor';
import './estilos.css';

// Vite sustituye esta constante al compilar: fuera del modo `e2e` la rama de prueba desaparece.
const identidadDePrueba = import.meta.env.VITE_IDENTIDAD === 'prueba';

async function arrancar(): Promise<void> {
  const contenedor = document.getElementById('raiz');
  if (contenedor === null) throw new Error('Falta el elemento raíz.');
  const raiz = createRoot(contenedor);
  try {
    let proveedor: ProveedorIdentidad;
    let tokenAppCheck: (() => Promise<string | null>) | undefined;
    if (identidadDePrueba) {
      const { crearProveedorPrueba } = await import('./identidad/prueba');
      proveedor = crearProveedorPrueba();
    } else {
      // Se pasan solo las cuatro variables: el objeto `import.meta.env` completo llevaría
      // VITE_IDENTIDAD al paquete y `verificar-dist` lo rechaza.
      const config = leerConfiguracion({
        VITE_FIREBASE_PROJECT_ID: import.meta.env.VITE_FIREBASE_PROJECT_ID,
        VITE_FIREBASE_API_KEY: import.meta.env.VITE_FIREBASE_API_KEY,
        VITE_FIREBASE_APP_ID: import.meta.env.VITE_FIREBASE_APP_ID,
        VITE_RECAPTCHA_SITE_KEY: import.meta.env.VITE_RECAPTCHA_SITE_KEY,
      });
      const { crearProveedorFirebase } = await import('./identidad/firebase');
      const { iniciarAppCheck } = await import('./appcheck');
      const creado = crearProveedorFirebase(config);
      proveedor = creado.proveedor;
      tokenAppCheck = iniciarAppCheck(creado.app, config.claveSitioRecaptcha);
    }
    raiz.render(
      <StrictMode>
        <Aplicacion proveedor={proveedor} {...(tokenAppCheck ? { tokenAppCheck } : {})} />
      </StrictMode>,
    );
  } catch (error) {
    // Nunca se muestra el detalle técnico completo: solo qué falta configurar.
    const mensaje = error instanceof Error ? error.message : 'Error de arranque.';
    raiz.render(<p role="alert">No se pudo iniciar la aplicación. {mensaje}</p>);
  }
}

void arrancar();
