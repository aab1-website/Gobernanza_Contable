import { exigirCentavos } from './dinero.js';
import type { Centavos, EvaluadorAgente, PasoDef } from './tipos.js';

/** Hasta la fase 6 no hay agente: siempre escala a una persona. */
export const SIN_AGENTE: EvaluadorAgente = {
  evaluar: () => ({
    tipo: 'escalar',
    motivo: 'Agente de IA no habilitado hasta la fase 6; decide una persona.',
  }),
};

/** El menor de los tres límites: el del paso, el de la empresa y el global. Un límite nulo vale 0. */
export function limiteEfectivoAgente(
  p: PasoDef,
  topeEmpresa: Centavos,
  topeGlobal: Centavos,
): Centavos {
  const delPaso = p.autonomiaLimite ?? 0;
  exigirCentavos(delPaso, 'límite del paso');
  exigirCentavos(topeEmpresa, 'tope de la empresa');
  exigirCentavos(topeGlobal, 'tope global');
  return Math.min(delPaso, topeEmpresa, topeGlobal);
}
