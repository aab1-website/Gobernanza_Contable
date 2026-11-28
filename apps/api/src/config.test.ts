import { describe, expect, it } from 'vitest';
import { cargarConfiguracion } from './config.js';

const base = {
  IDP_PROYECTO: 'gobernanza-contable',
  PGHOST: 'localhost',
  PGDATABASE: 'gobernanza',
  PGUSER: 'api',
  PGPASSWORD: 'valor-secreto-de-prueba',
};

describe('cargarConfiguracion', () => {
  it('aplica los valores por defecto y exige TLS', () => {
    const c = cargarConfiguracion(base);
    expect(c).toMatchObject({
      ambiente: 'local',
      puerto: 8080,
      baseDatos: { puerto: 5432, tls: true },
    });
  });

  it('informa solo los nombres de las variables inválidas, nunca sus valores', () => {
    let mensaje = '';
    try {
      cargarConfiguracion({ ...base, PGPORT: 'no-numero', PGHOST: '' });
    } catch (error) {
      mensaje = (error as Error).message;
    }
    expect(mensaje).toContain('PGPORT');
    expect(mensaje).toContain('PGHOST');
    expect(mensaje).not.toContain('valor-secreto-de-prueba');
    expect(mensaje).not.toContain('no-numero');
  });

  it('exige IDP_PROYECTO con formato de proyecto de Google Cloud y lo expone', () => {
    expect(cargarConfiguracion(base).idpProyecto).toBe('gobernanza-contable');
    expect(() => cargarConfiguracion({ ...base, IDP_PROYECTO: undefined })).toThrow(/IDP_PROYECTO/);
    expect(() => cargarConfiguracion({ ...base, IDP_PROYECTO: 'Mal Proyecto/..' })).toThrow(
      /IDP_PROYECTO/,
    );
  });

  it('falta la contraseña: error sin valores', () => {
    expect(() =>
      cargarConfiguracion({
        IDP_PROYECTO: 'gobernanza-contable',
        PGHOST: 'x',
        PGDATABASE: 'y',
        PGUSER: 'z',
      }),
    ).toThrow(/PGPASSWORD/);
  });

  it('permite desactivar TLS solo en local y en pruebas', () => {
    expect(
      cargarConfiguracion({ ...base, APP_ENV: 'test', PGSSLMODE: 'disable' }).baseDatos.tls,
    ).toBe(false);
    expect(() =>
      cargarConfiguracion({ ...base, APP_ENV: 'staging', PGSSLMODE: 'disable' }),
    ).toThrow(/PGSSLMODE/);
    expect(() =>
      cargarConfiguracion({ ...base, APP_ENV: 'production', PGSSLMODE: 'disable' }),
    ).toThrow(/PGSSLMODE/);
  });
});
