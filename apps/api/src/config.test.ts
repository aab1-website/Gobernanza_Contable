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

describe('App Check y límites de tasa (bloque 20)', () => {
  const appCheck = {
    APPCHECK_PROYECTO_NUMERO: '1062033118366',
    APPCHECK_APP_IDS: '1:1062033118366:web:aaa',
  };

  it('por defecto: App Check apagado, límites activos y un salto de proxy', () => {
    expect(cargarConfiguracion(base)).toMatchObject({
      appCheck: { modo: 'apagado', proyectoNumero: null, appIds: [] },
      limitesTasa: true,
      ipSaltosProxy: 1,
    });
  });

  it('observar y exigir piden el número del proyecto y al menos una app', () => {
    for (const modo of ['observar', 'exigir']) {
      expect(() => cargarConfiguracion({ ...base, APPCHECK_MODO: modo })).toThrow(
        /APPCHECK_PROYECTO_NUMERO, APPCHECK_APP_IDS/,
      );
    }
    const c = cargarConfiguracion({
      ...base,
      APPCHECK_MODO: 'observar',
      APPCHECK_PROYECTO_NUMERO: '1062033118366',
      APPCHECK_APP_IDS: '1:1062033118366:web:aaa, 1:1062033118366:web:bbb,',
    });
    expect(c.appCheck).toEqual({
      modo: 'observar',
      proyectoNumero: '1062033118366',
      appIds: ['1:1062033118366:web:aaa', '1:1062033118366:web:bbb'],
    });
  });

  it('rechaza un número de proyecto que no son dígitos y un modo desconocido', () => {
    expect(() =>
      cargarConfiguracion({
        ...base,
        APPCHECK_MODO: 'observar',
        APPCHECK_PROYECTO_NUMERO: 'gobernanza-contable',
        APPCHECK_APP_IDS: 'a',
      }),
    ).toThrow(/APPCHECK_PROYECTO_NUMERO/);
    expect(() => cargarConfiguracion({ ...base, APPCHECK_MODO: 'quizas' })).toThrow(
      /APPCHECK_MODO/,
    );
  });

  it('producción rechaza App Check apagado y admite exigir', () => {
    expect(() => cargarConfiguracion({ ...base, APP_ENV: 'production' })).toThrow(/APPCHECK_MODO/);
    expect(
      cargarConfiguracion({ ...base, ...appCheck, APP_ENV: 'production', APPCHECK_MODO: 'exigir' })
        .appCheck.modo,
    ).toBe('exigir');
  });

  it('LIMITES_TASA e IP_SALTOS_PROXY: valores válidos y rangos', () => {
    expect(cargarConfiguracion({ ...base, LIMITES_TASA: 'apagado' }).limitesTasa).toBe(false);
    expect(() => cargarConfiguracion({ ...base, LIMITES_TASA: 'no' })).toThrow(/LIMITES_TASA/);
    expect(cargarConfiguracion({ ...base, IP_SALTOS_PROXY: '0' }).ipSaltosProxy).toBe(0);
    expect(cargarConfiguracion({ ...base, IP_SALTOS_PROXY: '3' }).ipSaltosProxy).toBe(3);
    expect(() => cargarConfiguracion({ ...base, IP_SALTOS_PROXY: '4' })).toThrow(/IP_SALTOS_PROXY/);
    expect(() => cargarConfiguracion({ ...base, IP_SALTOS_PROXY: '-1' })).toThrow(
      /IP_SALTOS_PROXY/,
    );
  });
});
