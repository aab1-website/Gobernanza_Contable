import type { CodigoControl } from '@gobernanza/motor';
import type { PuntosBasicosBo, RegimenIva } from './impuestos.js';

export type ClaveParametro =
  | 'iva_alicuota'
  | 'regimen_iva'
  | 'it_alicuota'
  | 'ret_iue_bienes'
  | 'ret_iue_servicios'
  | 'ret_it'
  | 'umbral_bancarizacion';

export interface DefinicionParametro {
  clave: ClaveParametro;
  descripcion: string;
  tipo: 'numero' | 'texto';
  personalizable: boolean;
  sentido: 'menor_o_igual' | 'mayor_o_igual' | null;
}

export interface ValorParametro {
  clave: ClaveParametro;
  /** Número en la unidad del parámetro (porcentaje o Bs) o texto; en la base va como `{"v": …}`. */
  valor: number | string;
  baseNormativa: string;
  /** `false` marca «CG»: sin validación de un profesional local; no se usa en producción. */
  verificado: boolean;
  vigenteDesde: string;
}

export interface ControlObligatorio {
  codigo: CodigoControl;
  descripcion: string;
  norma: string;
  severidad: 'error' | 'aviso';
}

/** Fecha técnica de arranque de los valores vigentes; la fecha legal real se confirma en la fase 5. */
const DESDE = '2000-01-01';

export const DEFINICIONES_PARAMETROS_BO: readonly DefinicionParametro[] = [
  {
    clave: 'iva_alicuota',
    descripcion: 'Alícuota del IVA, en porcentaje',
    tipo: 'numero',
    personalizable: false,
    sentido: null,
  },
  {
    clave: 'regimen_iva',
    descripcion: 'Régimen del IVA: incluido en el precio o separado sobre el precio neto',
    tipo: 'texto',
    personalizable: false,
    sentido: null,
  },
  {
    clave: 'it_alicuota',
    descripcion: 'Alícuota del IT sobre ingresos, en porcentaje',
    tipo: 'numero',
    personalizable: false,
    sentido: null,
  },
  {
    clave: 'ret_iue_bienes',
    descripcion: 'Retención de IUE en compras de bienes sin factura, en porcentaje',
    tipo: 'numero',
    personalizable: false,
    sentido: null,
  },
  {
    clave: 'ret_iue_servicios',
    descripcion: 'Retención de IUE en compras de servicios sin factura, en porcentaje',
    tipo: 'numero',
    personalizable: false,
    sentido: null,
  },
  {
    clave: 'ret_it',
    descripcion: 'Retención de IT en compras sin factura, en porcentaje',
    tipo: 'numero',
    personalizable: false,
    sentido: null,
  },
  {
    clave: 'umbral_bancarizacion',
    descripcion: 'Importe desde el cual el pago exige un medio bancario, en Bs',
    tipo: 'numero',
    personalizable: true,
    sentido: 'menor_o_igual',
  },
];

export const VALORES_PARAMETROS_BO: readonly ValorParametro[] = [
  {
    clave: 'iva_alicuota',
    valor: 13,
    baseNormativa: 'Ley 843',
    verificado: true,
    vigenteDesde: DESDE,
  },
  {
    clave: 'regimen_iva',
    valor: 'incluido',
    baseNormativa: 'Ley 843; la Ley 1733 pasa al régimen separado desde una fecha aún no fijada',
    verificado: true,
    vigenteDesde: DESDE,
  },
  {
    clave: 'it_alicuota',
    valor: 3,
    baseNormativa: 'Ley 843 (por confirmar)',
    verificado: false,
    vigenteDesde: DESDE,
  },
  {
    clave: 'ret_iue_bienes',
    valor: 5,
    baseNormativa: 'Ley 843 (por confirmar)',
    verificado: false,
    vigenteDesde: DESDE,
  },
  {
    clave: 'ret_iue_servicios',
    valor: 12.5,
    baseNormativa: 'Ley 843 (por confirmar)',
    verificado: false,
    vigenteDesde: DESDE,
  },
  {
    clave: 'ret_it',
    valor: 3,
    baseNormativa: 'Ley 843 (por confirmar)',
    verificado: false,
    vigenteDesde: DESDE,
  },
  {
    clave: 'umbral_bancarizacion',
    valor: 50000,
    baseNormativa: 'DS 27874 (por confirmar)',
    verificado: false,
    vigenteDesde: DESDE,
  },
];

/** Los 13 controles de diseño. Severidad: la bancarización y la evidencia son error (D7). */
export const CONTROLES_BO: readonly ControlObligatorio[] = [
  {
    codigo: 'estructura',
    descripcion: 'Un paso automático lleva regla y una decisión lleva su modo',
    norma: 'ISO 9001:2026, 4.4',
    severidad: 'error',
  },
  {
    codigo: 'registro_final',
    descripcion: 'El flujo termina en un paso de Registro',
    norma: 'ISO 21378:2019, 4.5',
    severidad: 'error',
  },
  {
    codigo: 'registro_ultimo',
    descripcion: 'El paso de Registro es el último del flujo',
    norma: 'ISO 21378:2019, 4.5',
    severidad: 'aviso',
  },
  {
    codigo: 'decision_previa_registro',
    descripcion: 'Hay una decisión fundamentada antes del registro',
    norma: 'COSO:2013, principio 10',
    severidad: 'error',
  },
  {
    codigo: 'segregacion_funciones',
    descripcion: 'El rol que aprueba no es el que solicita',
    norma: 'ISO 37001:2025, 8.3',
    severidad: 'error',
  },
  {
    codigo: 'criterios_decision',
    descripcion: 'Toda decisión tiene criterios escritos',
    norma: 'COSO:2013, principio 10',
    severidad: 'aviso',
  },
  {
    codigo: 'limite_agente',
    descripcion: 'Un agente con autonomía tiene un límite de importe mayor a cero',
    norma: 'ISO 37001:2025, 5.3.3',
    severidad: 'error',
  },
  {
    codigo: 'rol_en_pasos',
    descripcion: 'Todo paso manual y toda decisión no matricial tienen rol',
    norma: 'ISO 9001:2026, 5.3',
    severidad: 'error',
  },
  {
    codigo: 'bancarizacion_en_pagos',
    descripcion: 'Los flujos de costos con pago incluyen la regla de bancarización',
    norma: 'DS 27874:por confirmar, por confirmar',
    severidad: 'error',
  },
  {
    codigo: 'impuestos_con_iva',
    descripcion: 'Los flujos con IVA incluyen el cálculo de impuestos y retenciones',
    norma: 'Ley 843:por confirmar, por confirmar',
    severidad: 'aviso',
  },
  {
    codigo: 'evidencia_documental',
    descripcion: 'Al menos un paso exige evidencia documental',
    norma: 'ISO 15489-1:2016, 5.2.2',
    severidad: 'error',
  },
  {
    codigo: 'norma_citada',
    descripcion: 'Cada paso cita su norma con el formato «Norma:edición, cláusula»',
    norma: 'ISO 9001:2026, 7.5',
    severidad: 'error',
  },
  {
    codigo: 'cuentas_registro',
    descripcion: 'El paso de Registro indica las cuentas sugeridas al debe y al haber',
    norma: 'ISO 21378:2019, 4.5',
    severidad: 'aviso',
  },
];

export const SEVERIDADES_BO: ReadonlyMap<CodigoControl, 'error' | 'aviso'> = new Map(
  CONTROLES_BO.map((c) => [c.codigo, c.severidad]),
);

/** Parámetros efectivos de Bolivia para las reglas y los impuestos. Los importes, en centavos. */
export interface ParametrosBo {
  pb: PuntosBasicosBo;
  regimenIva: RegimenIva;
  umbralBancarizacion: number;
  verificados: Readonly<Record<ClaveParametro, boolean>>;
}

function valorDe(clave: ClaveParametro): ValorParametro {
  const v = VALORES_PARAMETROS_BO.find((x) => x.clave === clave);
  if (!v) throw new Error(`Falta el valor del parámetro ${clave}.`);
  return v;
}

function numeroDe(clave: ClaveParametro): number {
  const v = valorDe(clave).valor;
  if (typeof v !== 'number') throw new Error(`El parámetro ${clave} debe ser numérico.`);
  return v;
}

/** Porcentaje a puntos básicos (13 -> 1300; 12,5 -> 1250). */
export function aPuntosBasicos(porcentaje: number): number {
  return Math.round(porcentaje * 100);
}

/** Bs a centavos. */
export function bsACentavos(bs: number): number {
  return Math.round(bs * 100);
}

export function parametrosBoPorDefecto(): ParametrosBo {
  const regimen = valorDe('regimen_iva').valor;
  return {
    pb: {
      iva: aPuntosBasicos(numeroDe('iva_alicuota')),
      it: aPuntosBasicos(numeroDe('it_alicuota')),
      retIueBienes: aPuntosBasicos(numeroDe('ret_iue_bienes')),
      retIueServicios: aPuntosBasicos(numeroDe('ret_iue_servicios')),
      retIt: aPuntosBasicos(numeroDe('ret_it')),
    },
    regimenIva: regimen === 'separado' ? 'separado' : 'incluido',
    umbralBancarizacion: bsACentavos(numeroDe('umbral_bancarizacion')),
    verificados: Object.fromEntries(
      VALORES_PARAMETROS_BO.map((v) => [v.clave, v.verificado]),
    ) as Record<ClaveParametro, boolean>,
  };
}
