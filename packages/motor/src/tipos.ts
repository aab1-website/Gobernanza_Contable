// Tipos públicos del motor de flujos. Sin E/S: las fechas y los importes entran como datos.

/** Importe en centavos: entero seguro. */
export type Centavos = number;
export type TipoPaso = 'manual' | 'automatico' | 'decision' | 'registro';
export type ModoDecision = 'matriz' | 'humano' | 'agente';
export type CodigoRegla =
  'presupuesto' | 'contraparte' | 'documento' | 'expediente' | 'bancarizacion' | 'impuestos';

export interface PasoDef {
  orden: number;
  nombre: string;
  tipo: TipoPaso;
  rol: string | null;
  norma: string;
  evidenciaExigida: string | null;
  regla: CodigoRegla | null;
  modo: ModoDecision | null;
  autonomia: 'recomienda' | 'decide' | null;
  autonomiaLimite: Centavos | null;
  criterios: string | null;
  configuracion: { concepto?: string; debe?: string; haber?: string; pago?: boolean };
}

export interface FlujoDef {
  nombre: string;
  version: number;
  familia: 'costo' | 'ingreso';
  tratamientoFiscal: 'iva' | 'sin_iva';
  pasos: readonly PasoDef[];
}

export interface DatosInstancia {
  descripcion: string;
  contraparte: string;
  importe: Centavos;
  documentoNumero: string | null;
  fechaDocumento: string;
  medioPago: 'transferencia' | 'cheque' | 'efectivo' | null;
  conFactura: boolean;
  tipoCompra: 'bien' | 'servicio' | null;
  contraparteVerificada: boolean;
  dentroPresupuesto: boolean;
}

export interface Instancia {
  estado: 'en_curso' | 'bloqueada' | 'rechazada' | 'completada';
  pasoActual: number;
  solicitanteId: string;
  datos: DatosInstancia;
}

export interface Evidencia {
  tipo: string;
  nombre: string;
  sha256: string;
}

export interface AccionPrevia {
  pasoOrden: number | null;
  resultado: string;
  usuarioId: string | null;
  evidencias: readonly Evidencia[];
}

export interface Actor {
  usuarioId: string;
  nombre: string;
  roles: readonly string[];
}

export interface ReglaAutoridad {
  familia: 'costo' | 'ingreso';
  desde: Centavos;
  hasta: Centavos | null;
  rol: string;
}

export interface ResultadoRegla {
  conforme: boolean;
  fundamento: string;
  datos?: Record<string, unknown>;
}

export interface ContextoRegla {
  flujo: FlujoDef;
  instancia: Instancia;
  acciones: readonly AccionPrevia[];
}

export interface PuertoReglas {
  evaluar(regla: CodigoRegla, ctx: ContextoRegla): ResultadoRegla;
}

export type RecomendacionAgente =
  { tipo: 'escalar'; motivo: string } | { tipo: 'aprobar'; fundamento: string; modelo: string };

export interface EvaluadorAgente {
  evaluar(paso: PasoDef, ctx: ContextoRegla, limite: Centavos): RecomendacionAgente;
}

export type Evento =
  | { tipo: 'iniciar'; actor: Actor }
  | {
      tipo: 'ejecutar_manual';
      actor: Actor;
      nota: string | null;
      evidencias: readonly Evidencia[];
    }
  | { tipo: 'decidir'; actor: Actor; aprobar: boolean; fundamento: string }
  | {
      tipo: 'corregir';
      actor: Actor;
      cambios: Partial<
        Pick<
          DatosInstancia,
          'documentoNumero' | 'medioPago' | 'contraparteVerificada' | 'dentroPresupuesto'
        >
      >;
      fundamento: string;
    };

export interface AccionNueva {
  pasoOrden: number | null;
  pasoNombre: string;
  actorTipo: 'persona' | 'sistema' | 'agente';
  usuarioId: string | null;
  rolNombre: string | null;
  agenteModelo: string | null;
  resultado: string;
  fundamento: string | null;
  norma: string | null;
  datos: Record<string, unknown>;
}

export interface Pendiente {
  tipo: 'manual' | 'decision';
  pasoOrden: number;
  /** Rol que debe actuar; `null` si no se puede determinar (solo con `bloqueo`). */
  rolExigido: string | null;
  origen: 'rol' | 'matriz' | 'agente';
  recomendacionAgente: string | null;
  /** `null` en el caso normal; con valor si el paso no se puede resolver y la instancia debe bloquearse. */
  bloqueo: {
    motivo: 'sin_regla' | 'matriz_ambigua' | 'sin_modo' | 'sin_rol';
    mensaje: string;
  } | null;
}

export interface Entorno {
  matriz: readonly ReglaAutoridad[];
  topeAgenteEmpresa: Centavos;
  topeAgenteGlobal: Centavos;
  reglas: PuertoReglas;
  agente: EvaluadorAgente;
}

export type ErrorMotor =
  | 'estado_terminal'
  | 'instancia_no_bloqueada'
  | 'paso_no_esperado'
  | 'rol_no_autorizado'
  | 'segregacion_funciones'
  | 'evidencia_faltante'
  | 'fundamento_insuficiente'
  | 'correccion_no_permitida';

export type ResultadoMotor =
  | {
      ok: true;
      acciones: AccionNueva[];
      instancia: Instancia;
      pendiente: Pendiente | null;
      cierre: { pasoOrden: number } | null;
    }
  | { ok: false; error: ErrorMotor; mensaje: string };

export type CodigoControl =
  | 'estructura'
  | 'registro_final'
  | 'registro_ultimo'
  | 'decision_previa_registro'
  | 'segregacion_funciones'
  | 'criterios_decision'
  | 'limite_agente'
  | 'rol_en_pasos'
  | 'bancarizacion_en_pagos'
  | 'impuestos_con_iva'
  | 'evidencia_documental'
  | 'norma_citada'
  | 'cuentas_registro';

export interface Hallazgo {
  codigo: CodigoControl;
  severidad: 'error' | 'aviso';
  mensaje: string;
  pasoOrden: number | null;
}
