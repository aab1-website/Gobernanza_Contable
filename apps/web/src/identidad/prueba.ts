// Identidad de prueba para el E2E del CI. Solo se carga con VITE_IDENTIDAD === 'prueba' (modo
// `e2e`); en cualquier otra compilación Vite elimina este módulo y `verificar-dist` lo exige.
import { ErrorIdentidad } from './errores-identidad';
import { crearEstado, type ProveedorIdentidad } from './proveedor';

export interface PersonaDePrueba {
  /** `sub` con el que el servidor de prueba firma el token. */
  sub: string;
  nombre: string;
  correo: string;
}

/** Personas sembradas por `db/pruebas/preparar_e2e.sh` (bloque 25). */
export const PERSONAS_DE_PRUEBA: readonly PersonaDePrueba[] = [
  { sub: 'e2e-ana', nombre: 'Ana', correo: 'ana@e2e.invalid' },
  { sub: 'e2e-bruno', nombre: 'Bruno', correo: 'bruno@e2e.invalid' },
  { sub: 'e2e-carla', nombre: 'Carla', correo: 'carla@e2e.invalid' },
  { sub: 'e2e-diego', nombre: 'Diego', correo: 'diego@e2e.invalid' },
];

export function crearProveedorPrueba(
  personas: readonly PersonaDePrueba[] = PERSONAS_DE_PRUEBA,
  llamar: typeof fetch = (...args) => fetch(...args),
): ProveedorIdentidad {
  const { estado$, fijar } = crearEstado({ tipo: 'sinSesion' });
  let pendiente: PersonaDePrueba | null = null;
  let token: string | null = null;

  async function pedirToken(persona: PersonaDePrueba, totp: boolean): Promise<string> {
    const respuesta = await llamar('/__prueba/token', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sub: persona.sub, totp }),
    });
    if (!respuesta.ok) throw new ErrorIdentidad('auth/internal-error');
    const cuerpo = (await respuesta.json()) as { token?: unknown };
    if (typeof cuerpo.token !== 'string') throw new ErrorIdentidad('auth/internal-error');
    return cuerpo.token;
  }

  return {
    estado$,
    ingresarConCorreo(correo) {
      const persona = personas.find((p) => p.correo === correo);
      if (persona === undefined) return Promise.reject(new ErrorIdentidad('auth/user-not-found'));
      pendiente = persona;
      fijar({ tipo: 'segundoFactor' });
      return Promise.resolve();
    },
    ingresarConGoogle: () => Promise.reject(new ErrorIdentidad('auth/operation-not-allowed')),
    async resolverTotp() {
      if (pendiente === null) throw new ErrorIdentidad('auth/no-current-user');
      token = await pedirToken(pendiente, true);
      fijar({ tipo: 'activo', correo: pendiente.correo });
      pendiente = null;
    },
    enrolarTotp: () =>
      Promise.resolve({
        secreto: 'PRUEBAPRUEBAPRUEBA',
        urlQr: 'otpauth://totp/Gobernanza%20Contable:prueba?secret=PRUEBAPRUEBAPRUEBA',
      }),
    confirmarEnrolamiento() {
      token = null;
      fijar({ tipo: 'sinSesion', aviso: 'Verificación en dos pasos activada (prueba).' });
      return Promise.resolve();
    },
    salir() {
      token = null;
      pendiente = null;
      fijar({ tipo: 'sinSesion' });
      return Promise.resolve();
    },
    tokenDeId() {
      return token === null
        ? Promise.reject(new ErrorIdentidad('auth/no-current-user'))
        : Promise.resolve(token);
    },
  };
}
