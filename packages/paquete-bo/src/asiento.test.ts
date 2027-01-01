import { describe, expect, it } from 'vitest';
import { validarFlujo } from '@gobernanza/motor';
import {
  ASIENTO_BO_VERIFICADO,
  CUENTA_POR_ASIGNAR,
  PLANTILLAS_BO,
  SEVERIDADES_BO,
  calcularImpuestos,
  flujoDePlantilla,
  parametrosBoPorDefecto,
  proponerAsiento,
} from './index.js';
import type { EntradaImpuestos, LineaAsiento } from './index.js';

const P = parametrosBoPorDefecto();
const impuestos = (o: Partial<EntradaImpuestos> = {}) =>
  calcularImpuestos({
    familia: 'costo',
    tratamientoFiscal: 'iva',
    importe: 1850000,
    conFactura: true,
    tipoCompra: 'bien',
    regimenIva: 'incluido',
    pb: P.pb,
    ...o,
  });

const resumen = (lineas: LineaAsiento[]) =>
  lineas.map((l) => [l.linea, l.cuenta, l.debe, l.haber] as const);

describe('proponerAsiento', () => {
  it('compra con factura e IVA incluido', () => {
    const lineas = proponerAsiento({
      familia: 'costo',
      cuentaDebe: 'Gastos / Inventarios',
      cuentaHaber: 'Bancos',
      impuestos: impuestos(),
    });
    expect(resumen(lineas)).toEqual([
      [1, 'Gastos / Inventarios', 1609500, 0],
      [2, 'Crédito fiscal IVA', 240500, 0],
      [3, 'Bancos', 0, 1850000],
    ]);
  });

  it('venta con factura e IVA incluido', () => {
    const lineas = proponerAsiento({
      familia: 'ingreso',
      cuentaDebe: 'Bancos',
      cuentaHaber: 'Ingresos por ventas',
      impuestos: impuestos({ familia: 'ingreso', importe: 1000000 }),
    });
    expect(resumen(lineas)).toEqual([
      [1, 'Bancos', 1000000, 0],
      [2, 'Ingresos por ventas', 0, 870000],
      [3, 'Débito fiscal IVA', 0, 130000],
      [4, 'Impuesto a las transacciones', 30000, 0],
      [5, 'IT por pagar', 0, 30000],
    ]);
  });

  it('compra de un servicio sin factura: retenciones de IUE y de IT', () => {
    const lineas = proponerAsiento({
      familia: 'costo',
      cuentaDebe: 'Gastos operativos',
      cuentaHaber: 'Bancos',
      impuestos: impuestos({ importe: 100000, conFactura: false, tipoCompra: 'servicio' }),
    });
    expect(resumen(lineas)).toEqual([
      [1, 'Gastos operativos', 100000, 0],
      [2, 'Bancos', 0, 84500],
      [3, 'Retenciones IUE por pagar', 0, 12500],
      [4, 'Retenciones IT por pagar', 0, 3000],
    ]);
  });

  it('régimen de IVA separado', () => {
    const lineas = proponerAsiento({
      familia: 'costo',
      cuentaDebe: 'Gastos / Inventarios',
      cuentaHaber: 'Bancos',
      impuestos: impuestos({ regimenIva: 'separado' }),
    });
    expect(resumen(lineas)).toEqual([
      [1, 'Gastos / Inventarios', 1637168, 0],
      [2, 'Crédito fiscal IVA', 212832, 0],
      [3, 'Bancos', 0, 1850000],
    ]);
  });

  it.each(['costo', 'ingreso'] as const)('%s sin IVA: dos líneas', (familia) => {
    const lineas = proponerAsiento({
      familia,
      cuentaDebe: 'Debe',
      cuentaHaber: 'Haber',
      impuestos: impuestos({ familia, tratamientoFiscal: 'sin_iva' }),
    });
    expect(resumen(lineas)).toEqual([
      [1, 'Debe', 1850000, 0],
      [2, 'Haber', 0, 1850000],
    ]);
  });

  it.each([undefined, null, '', '   '])('cuenta vacía (%j): «Cuenta por asignar»', (cuenta) => {
    const lineas = proponerAsiento({
      familia: 'costo',
      cuentaDebe: cuenta,
      cuentaHaber: cuenta,
      impuestos: impuestos({ tratamientoFiscal: 'sin_iva' }),
    });
    expect(lineas.map((l) => l.cuenta)).toEqual([CUENTA_POR_ASIGNAR, CUENTA_POR_ASIGNAR]);
  });

  it('lanza un error si el asiento no cuadra', () => {
    expect(() =>
      proponerAsiento({ familia: 'costo', impuestos: { ...impuestos(), liquido: 1 } }),
    ).toThrow('El asiento propuesto no cuadra');
  });

  it('el tratamiento contable sigue sin verificar (CG)', () => {
    expect(ASIENTO_BO_VERIFICADO).toBe(false);
  });

  it('propiedad: siempre cuadra y ninguna línea queda en cero', () => {
    // Generador mulberry32 con semilla fija: la corrida es reproducible.
    let estado = 20270101;
    const aleatorio32 = (): number => {
      estado = (estado + 0x6d2b79f5) | 0;
      let t = Math.imul(estado ^ (estado >>> 15), 1 | estado);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return (t ^ (t >>> 14)) >>> 0;
    };
    const importeAleatorio = (): number =>
      Number(((BigInt(aleatorio32()) << 32n) | BigInt(aleatorio32())) % 100_000_000_000n) + 1;
    const combinaciones = [
      { familia: 'costo', conFactura: true },
      { familia: 'costo', conFactura: false },
      { familia: 'ingreso', conFactura: true },
      { familia: 'ingreso', conFactura: false },
    ] as const;
    const fallos: unknown[] = [];
    for (const combinacion of combinaciones) {
      for (let n = 0; n < 2000; n++) {
        const importe = importeAleatorio();
        const regimenIva = n % 2 === 0 ? 'incluido' : 'separado';
        const tipoCompra = n % 4 < 2 ? 'bien' : 'servicio';
        const lineas = proponerAsiento({
          familia: combinacion.familia,
          impuestos: impuestos({ ...combinacion, importe, regimenIva, tipoCompra }),
        });
        const debe = lineas.reduce((s, l) => s + l.debe, 0);
        const haber = lineas.reduce((s, l) => s + l.haber, 0);
        const conCero = lineas.some((l) => l.debe === 0 && l.haber === 0);
        if (debe !== haber || debe === 0 || conCero) {
          fallos.push({ ...combinacion, importe, regimenIva, tipoCompra });
        }
      }
    }
    expect(fallos).toEqual([]);
  });
});

describe('control cuentas_registro en las plantillas', () => {
  it('las 7 plantillas indican las cuentas del Registro', () => {
    const codigos = PLANTILLAS_BO.flatMap((p) =>
      validarFlujo(flujoDePlantilla(p), SEVERIDADES_BO).map((h) => h.codigo),
    );
    expect(PLANTILLAS_BO).toHaveLength(7);
    expect(codigos).not.toContain('cuentas_registro');
  });
});
