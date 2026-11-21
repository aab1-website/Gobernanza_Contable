import { readFile } from 'node:fs/promises';
import openapiTS, { astToString } from 'openapi-typescript';
import { describe, expect, it } from 'vitest';

const contrato = new URL('../../../api/openapi.yaml', import.meta.url);
const generado = new URL('./esquema.ts', import.meta.url);

describe('contrato', () => {
  it('los tipos generados coinciden con api/openapi.yaml', async () => {
    const esperado = astToString(await openapiTS(contrato));
    const actual = await readFile(generado, 'utf8');
    // La CLI agrega un encabezado de comentarios; se compara desde la primera declaración.
    const cuerpo = (texto: string) => texto.slice(texto.indexOf('export '));
    expect(cuerpo(actual), 'ejecute `pnpm contrato:generar` y confirme el resultado').toBe(
      cuerpo(esperado),
    );
  });
});
