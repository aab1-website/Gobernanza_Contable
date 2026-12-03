import { CONTROLES_BO, DEFINICIONES_PARAMETROS_BO, VALORES_PARAMETROS_BO } from './parametros.js';
import { PLANTILLAS_BO, pasoAContrato } from './plantillas.js';

const lit = (t: string): string => `'${t.replaceAll("'", "''")}'`;
const bool = (b: boolean): string => (b ? 'true' : 'false');

/**
 * SQL de las semillas de Bolivia. Se aplica como superusuario, fuera de las migraciones (D3), solo en
 * pruebas y staging. Idempotente: `ON CONFLICT DO NOTHING`.
 */
export function generarSemillasSql(): string {
  const l: string[] = [
    '-- Semillas de Bolivia (fase 2, bloque 9). GENERADO por `pnpm semillas:generar`: no se edita a mano.',
    '-- Fuera de las migraciones (D3): se aplica como superusuario, solo en pruebas y staging.',
    '-- Los valores «CG» llevan verificado=false y no se usan en producción sin validación profesional.',
    'BEGIN;',
    '',
  ];

  DEFINICIONES_PARAMETROS_BO.forEach((d) => {
    l.push(
      'INSERT INTO parametro_def (clave, descripcion, tipo, personalizable, sentido) VALUES (' +
        `${lit(d.clave)}, ${lit(d.descripcion)}, ${lit(d.tipo)}, ${bool(d.personalizable)}, ` +
        `${d.sentido === null ? 'NULL' : lit(d.sentido)}) ON CONFLICT DO NOTHING;`,
    );
  });
  l.push('');

  VALORES_PARAMETROS_BO.forEach((v) => {
    l.push(
      'INSERT INTO parametro_pais (pais, clave, valor, base_normativa, verificado, vigente_desde) VALUES (' +
        `'BO', ${lit(v.clave)}, ${lit(JSON.stringify({ v: v.valor }))}::jsonb, ${lit(v.baseNormativa)}, ` +
        `${bool(v.verificado)}, ${lit(v.vigenteDesde)}) ON CONFLICT DO NOTHING;`,
    );
  });
  l.push('');

  CONTROLES_BO.forEach((c) => {
    l.push(
      'INSERT INTO control_obligatorio (codigo, descripcion, norma, severidad) VALUES (' +
        `${lit(c.codigo)}, ${lit(c.descripcion)}, ${lit(c.norma)}, ${lit(c.severidad)}) ON CONFLICT DO NOTHING;`,
    );
  });
  l.push('');

  PLANTILLAS_BO.forEach((p) => {
    const definicion = JSON.stringify(p.pasos.map(pasoAContrato));
    l.push(
      'INSERT INTO plantilla_flujo (pais, nombre, familia, tratamiento_fiscal, codigo_apqc, version, definicion) VALUES (' +
        `'BO', ${lit(p.nombre)}, ${lit(p.familia)}, ${lit(p.tratamientoFiscal)}, ` +
        `${p.codigoApqc === null ? 'NULL' : lit(p.codigoApqc)}, ${String(p.version)}, ` +
        `${lit(definicion)}::jsonb) ON CONFLICT DO NOTHING;`,
    );
  });
  l.push('', 'COMMIT;', '');
  return l.join('\n');
}
