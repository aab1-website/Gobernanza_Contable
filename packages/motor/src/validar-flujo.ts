import type { CodigoControl, FlujoDef, Hallazgo, PasoDef } from './tipos.js';

/** Formato de una norma citada: `Norma:edición, cláusula`. */
export const FORMATO_NORMA: RegExp = /^[^:\s][^:]*:[^,]+, .+$/;

/** Controles de diseño. Un control ausente del mapa vale `error` (falla cerrada); `estructura` siempre es error. */
export function validarFlujo(
  f: FlujoDef,
  severidades: ReadonlyMap<CodigoControl, 'error' | 'aviso'>,
): Hallazgo[] {
  const hallazgos: Hallazgo[] = [];
  const agregar = (codigo: CodigoControl, mensaje: string, paso: PasoDef | null): void => {
    const severidad = codigo === 'estructura' ? 'error' : (severidades.get(codigo) ?? 'error');
    hallazgos.push({ codigo, severidad, mensaje, pasoOrden: paso ? paso.orden : null });
  };
  const ps = [...f.pasos].sort((a, b) => a.orden - b.orden);

  ps.forEach((p) => {
    if (p.tipo === 'automatico' && p.regla === null) {
      agregar('estructura', `«${p.nombre}»: un paso automático necesita una regla.`, p);
    }
    if (p.tipo === 'decision' && p.modo === null) {
      agregar('estructura', `«${p.nombre}»: una decisión necesita su modo.`, p);
    }
  });

  const iReg = ps.findIndex((p) => p.tipo === 'registro');
  if (iReg < 0) {
    agregar(
      'registro_final',
      'El flujo no termina en un paso de Registro: no alimentará la tabla unificada.',
      null,
    );
  } else if (iReg !== ps.length - 1) {
    agregar(
      'registro_ultimo',
      'El paso de Registro debería ser el último del flujo.',
      ps[iReg] ?? null,
    );
  }

  if (!ps.some((p, i) => p.tipo === 'decision' && (iReg < 0 || i < iReg))) {
    agregar(
      'decision_previa_registro',
      'No hay una decisión fundamentada antes del registro.',
      null,
    );
  }

  const primero = ps[0];
  const solicitante = primero && primero.tipo === 'manual' ? primero.rol : null;
  ps.forEach((p) => {
    if (p.tipo === 'decision') {
      if (p.modo !== 'matriz' && solicitante !== null && p.rol === solicitante) {
        agregar(
          'segregacion_funciones',
          `«${p.nombre}»: el rol que aprueba es el mismo que solicita. Falta segregación de funciones.`,
          p,
        );
      }
      if (!p.criterios) {
        agregar(
          'criterios_decision',
          `«${p.nombre}»: defina los criterios de decisión para que el fundamento sea verificable.`,
          p,
        );
      }
      if (
        p.modo === 'agente' &&
        p.autonomia === 'decide' &&
        !(p.autonomiaLimite !== null && p.autonomiaLimite > 0)
      ) {
        agregar(
          'limite_agente',
          `«${p.nombre}»: un agente con autonomía necesita un límite de importe mayor a cero.`,
          p,
        );
      }
      if (p.modo !== 'matriz' && !p.rol) {
        agregar('rol_en_pasos', `«${p.nombre}»: indique el rol que decide o confirma.`, p);
      }
    }
    if (p.tipo === 'manual' && !p.rol) {
      agregar('rol_en_pasos', `«${p.nombre}»: falta el rol responsable.`, p);
    }
    if (p.tipo === 'registro' && !(p.configuracion.debe?.trim() && p.configuracion.haber?.trim())) {
      agregar(
        'cuentas_registro',
        `«${p.nombre}»: indique la cuenta sugerida al debe y al haber; sin ellas, el asiento propuesto usará «Cuenta por asignar».`,
        p,
      );
    }
  });

  const iPago = ps.findIndex((p) => p.tipo === 'manual' && p.configuracion.pago === true);
  if (
    f.familia === 'costo' &&
    iPago >= 0 &&
    !ps.some((p, i) => i < iPago && p.regla === 'bancarizacion')
  ) {
    agregar(
      'bancarizacion_en_pagos',
      'Hay un pago sin regla de bancarización previa.',
      ps[iPago] ?? null,
    );
  }

  if (f.tratamientoFiscal === 'iva' && !ps.some((p) => p.regla === 'impuestos')) {
    agregar(
      'impuestos_con_iva',
      'El flujo lleva IVA pero no tiene el paso de cálculo de impuestos y retenciones.',
      null,
    );
  }

  if (!ps.some((p) => p.evidenciaExigida)) {
    agregar('evidencia_documental', 'Ningún paso exige evidencia documental.', null);
  }

  ps.forEach((p) => {
    if (!FORMATO_NORMA.test(p.norma)) {
      agregar(
        'norma_citada',
        `«${p.nombre}»: la norma debe citarse con el formato «Norma:edición, cláusula».`,
        p,
      );
    }
  });

  return hallazgos;
}
