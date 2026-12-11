import {
  FORMATO_NORMA,
  validarFlujo,
  type CodigoControl,
  type Hallazgo,
  type PasoDef,
} from '@gobernanza/motor';
import type { components } from '@gobernanza/contrato';
import { bsACentavos, bsTextoANumero, centavosABsTexto } from '../../ui/dinero';

export type PasoContrato = components['schemas']['Paso'];
export type TipoPaso = PasoContrato['tipo'];
export type Regla = NonNullable<PasoContrato['regla']>;
export type Modo = NonNullable<PasoContrato['modo']>;
export type Autonomia = 'recomienda' | 'decide';

/** Paso en edición: todos los campos son texto o casillas; el contrato se arma al publicar. */
export interface PasoEditable {
  id: number;
  nombre: string;
  tipo: TipoPaso;
  rol: string;
  norma: string;
  evidenciaExigida: string;
  regla: Regla;
  modo: Modo;
  autonomia: Autonomia;
  /** Límite de autonomía en Bs, tal como lo escribe la persona. */
  limiteBs: string;
  criterios: string;
  concepto: string;
  debe: string;
  haber: string;
  pago: boolean;
}

export const NOMBRES_TIPO: Readonly<Record<TipoPaso, string>> = {
  manual: 'Manual',
  automatico: 'Automático',
  decision: 'Decisión',
  registro: 'Registro',
};

export const LETRA_TIPO: Readonly<Record<TipoPaso, string>> = {
  manual: 'M',
  automatico: 'A',
  decision: 'D',
  registro: 'R',
};

export const DESCRIPCION_TIPO: Readonly<Record<TipoPaso, string>> = {
  manual: 'Una persona con el rol indicado ejecuta la acción y adjunta la evidencia.',
  automatico: 'El sistema aplica una regla determinista; no requiere intervención.',
  decision:
    'Se decide con fundamento: por la matriz de autoridad, por una persona o por un agente.',
  registro: 'Cierra el flujo y genera la fila de la tabla unificada de costos e ingresos.',
};

export const REGLAS: Readonly<Record<Regla, string>> = {
  presupuesto: 'Verificar presupuesto',
  contraparte: 'Verificar contraparte',
  documento: 'Validar documento',
  expediente: 'Verificar expediente',
  bancarizacion: 'Control de bancarización',
  impuestos: 'Calcular impuestos y retenciones',
};

export const MODOS: Readonly<Record<Modo, string>> = {
  matriz: 'Por matriz de autoridad',
  humano: 'Una persona',
  agente: 'Un agente de IA',
};

let contadorDePasos = 0;

/** Identificador local (no viaja a la API) de un paso en edición. */
export function nuevoIdPaso(): number {
  contadorDePasos += 1;
  return contadorDePasos;
}

export function pasoNuevo(tipo: TipoPaso): PasoEditable {
  return {
    id: nuevoIdPaso(),
    nombre: `Paso ${NOMBRES_TIPO[tipo].toLowerCase()}`,
    tipo,
    rol: '',
    norma: '',
    evidenciaExigida: '',
    regla: 'documento',
    modo: 'matriz',
    autonomia: 'recomienda',
    limiteBs: '0',
    criterios: '',
    concepto: '',
    debe: '',
    haber: '',
    pago: false,
  };
}

/** Pasos del contrato (versión publicada) a pasos editables. */
export function desdeContrato(pasos: readonly PasoContrato[]): PasoEditable[] {
  return pasos.map((p) => {
    const base = pasoNuevo(p.tipo);
    const c = p.configuracion ?? {};
    let limite = base.limiteBs;
    if (p.autonomiaLimite !== undefined) {
      try {
        limite = centavosABsTexto(bsACentavos(p.autonomiaLimite));
      } catch {
        limite = String(p.autonomiaLimite);
      }
    }
    return {
      ...base,
      nombre: p.nombre,
      rol: p.rol ?? '',
      norma: p.norma ?? '',
      evidenciaExigida: p.evidenciaExigida ?? '',
      regla: p.regla ?? base.regla,
      modo: p.modo ?? base.modo,
      autonomia: c.autonomia ?? base.autonomia,
      limiteBs: limite,
      criterios: p.criterios ?? '',
      concepto: c.concepto ?? '',
      debe: c.debe ?? '',
      haber: c.haber ?? '',
      pago: c.pago ?? false,
    };
  });
}

/** `true` si el paso necesita un rol propio (manual, o decisión que no sale de la matriz). */
export function llevaRol(p: PasoEditable): boolean {
  return p.tipo === 'manual' || (p.tipo === 'decision' && p.modo !== 'matriz');
}

function vacioAUndefined(texto: string): string | undefined {
  const t = texto.trim();
  return t === '' ? undefined : t;
}

/** Paso editable a paso del contrato: solo viajan los campos que corresponden al tipo. */
export function aPasoContrato(p: PasoEditable): PasoContrato {
  const paso: PasoContrato = { nombre: p.nombre.trim(), tipo: p.tipo };
  const norma = vacioAUndefined(p.norma);
  if (norma !== undefined) paso.norma = norma;
  if (llevaRol(p)) {
    const rol = vacioAUndefined(p.rol);
    if (rol !== undefined) paso.rol = rol;
  }
  if (p.tipo === 'manual') {
    const evidencia = vacioAUndefined(p.evidenciaExigida);
    if (evidencia !== undefined) paso.evidenciaExigida = evidencia;
    if (p.pago) paso.configuracion = { pago: true };
  }
  if (p.tipo === 'automatico') paso.regla = p.regla;
  if (p.tipo === 'decision') {
    paso.modo = p.modo;
    const criterios = vacioAUndefined(p.criterios);
    if (criterios !== undefined) paso.criterios = criterios;
    if (p.modo === 'agente') {
      paso.configuracion = { autonomia: p.autonomia };
      const limite = bsTextoANumero(p.limiteBs);
      if (limite !== null) paso.autonomiaLimite = limite;
    }
  }
  if (p.tipo === 'registro') {
    const configuracion: NonNullable<PasoContrato['configuracion']> = {};
    const concepto = vacioAUndefined(p.concepto);
    const debe = vacioAUndefined(p.debe);
    const haber = vacioAUndefined(p.haber);
    if (concepto !== undefined) configuracion.concepto = concepto;
    if (debe !== undefined) configuracion.debe = debe;
    if (haber !== undefined) configuracion.haber = haber;
    if (Object.keys(configuracion).length > 0) paso.configuracion = configuracion;
  }
  return paso;
}

/** Paso editable a la definición del motor (importes en centavos). */
export function aPasoDef(p: PasoEditable, orden: number): PasoDef {
  const contrato = aPasoContrato(p);
  const c = contrato.configuracion ?? {};
  const limite = contrato.autonomiaLimite;
  return {
    orden,
    nombre: contrato.nombre,
    tipo: contrato.tipo,
    rol: contrato.rol ?? null,
    norma: contrato.norma ?? '',
    evidenciaExigida: contrato.evidenciaExigida ?? null,
    regla: contrato.regla ?? null,
    modo: contrato.modo ?? null,
    autonomia: c.autonomia ?? null,
    autonomiaLimite: limite === undefined ? null : bsACentavos(String(limite)),
    criterios: contrato.criterios ?? null,
    configuracion: {
      ...(c.concepto === undefined ? {} : { concepto: c.concepto }),
      ...(c.debe === undefined ? {} : { debe: c.debe }),
      ...(c.haber === undefined ? {} : { haber: c.haber }),
      ...(c.pago === undefined ? {} : { pago: c.pago }),
    },
  };
}

export interface Observacion {
  severidad: 'error' | 'aviso';
  mensaje: string;
  /** Posición (1 = primero) del paso al que se refiere, o `null` si es del flujo entero. */
  paso: number | null;
}

export interface DatosFlujo {
  nombre: string;
  familia: 'costo' | 'ingreso';
  tratamientoFiscal: 'iva' | 'sin_iva';
  version: number;
}

/**
 * Validación en vivo: los controles del motor con las severidades de `GET /controles`, más los
 * errores propios del cliente (límite de autonomía mal escrito y rol inexistente).
 */
export function validarDiseno(
  flujo: DatosFlujo,
  pasos: readonly PasoEditable[],
  severidades: ReadonlyMap<CodigoControl, 'error' | 'aviso'>,
  rolesExistentes: readonly string[],
): Observacion[] {
  const observaciones: Observacion[] = [];
  pasos.forEach((p, i) => {
    if (hayLimiteInvalido([p])) {
      observaciones.push({
        severidad: 'error',
        mensaje: `«${p.nombre}»: el límite de autonomía debe ser un importe en Bs no negativo con hasta 2 decimales.`,
        paso: i + 1,
      });
    }
    const rol = llevaRol(p) ? p.rol.trim() : '';
    if (rol !== '' && !rolesExistentes.includes(rol)) {
      observaciones.push({
        severidad: 'error',
        mensaje: `«${p.nombre}»: el rol «${rol}» no existe en la empresa.`,
        paso: i + 1,
      });
    }
  });
  const hallazgos: Hallazgo[] = validarFlujo(
    {
      nombre: flujo.nombre,
      version: flujo.version,
      familia: flujo.familia,
      tratamientoFiscal: flujo.tratamientoFiscal,
      pasos: pasos.map((p, i) => aPasoDef(p, i + 1)),
    },
    severidades,
  );
  for (const h of hallazgos) {
    observaciones.push({ severidad: h.severidad, mensaje: h.mensaje, paso: h.pasoOrden });
  }
  return observaciones;
}

/** `true` si la norma no está vacía y no cumple el formato `Norma:edición, cláusula`. */
export function normaConFormatoInvalido(norma: string): boolean {
  return norma.trim() !== '' && !FORMATO_NORMA.test(norma.trim());
}

/** Hay un límite de autonomía que no se puede convertir: bloquea la publicación. */
export function hayLimiteInvalido(pasos: readonly PasoEditable[]): boolean {
  return pasos.some(
    (p) => p.tipo === 'decision' && p.modo === 'agente' && bsTextoANumero(p.limiteBs) === null,
  );
}
