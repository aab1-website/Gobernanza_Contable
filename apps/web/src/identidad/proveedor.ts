// Contrato de identidad de la web. La implementación real (firebase.ts) y la de prueba
// (prueba.ts) lo cumplen; las pantallas solo conocen esta interfaz.

export type EstadoIdentidad =
  | { tipo: 'cargando' }
  | { tipo: 'sinSesion'; aviso?: string }
  | { tipo: 'segundoFactor' }
  | { tipo: 'activo'; correo: string };

/** Fuente observable compatible con `useSyncExternalStore`. */
export interface EstadoObservable {
  actual(): EstadoIdentidad;
  suscribir(oyente: () => void): () => void;
}

export interface EnrolamientoTotp {
  /** Clave en texto, para cargarla a mano en la aplicación de autenticación. */
  secreto: string;
  /** URL `otpauth://` para dibujar el código QR. */
  urlQr: string;
}

export interface ProveedorIdentidad {
  estado$: EstadoObservable;
  ingresarConCorreo(correo: string, clave: string): Promise<void>;
  ingresarConGoogle(): Promise<void>;
  resolverTotp(codigo: string): Promise<void>;
  /** `clave` solo se usa para reautenticar a quien ingresó con correo y contraseña. */
  enrolarTotp(clave?: string): Promise<EnrolamientoTotp>;
  /** Confirma el código y cierra la sesión: hay que ingresar de nuevo con el código. */
  confirmarEnrolamiento(codigo: string): Promise<void>;
  salir(): Promise<void>;
  tokenDeId(): Promise<string>;
}

/** Almacén mínimo de estado que implementan ambos proveedores. */
export function crearEstado(inicial: EstadoIdentidad): {
  estado$: EstadoObservable;
  fijar(nuevo: EstadoIdentidad): void;
} {
  let actual = inicial;
  const oyentes = new Set<() => void>();
  return {
    estado$: {
      actual: () => actual,
      suscribir(oyente) {
        oyentes.add(oyente);
        return () => {
          oyentes.delete(oyente);
        };
      },
    },
    fijar(nuevo) {
      actual = nuevo;
      oyentes.forEach((oyente) => {
        oyente();
      });
    },
  };
}
