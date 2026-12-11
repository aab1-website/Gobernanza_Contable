// Esta prueba conserva el entorno Node (sin jsdom): lanza procesos y usa el sistema de archivos reales.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT = new URL('../scripts/verificar-dist.mjs', import.meta.url).pathname;
const carpetas: string[] = [];

function dist(archivos: Record<string, string>): string {
  const carpeta = mkdtempSync(join(tmpdir(), 'dist-'));
  carpetas.push(carpeta);
  for (const [nombre, contenido] of Object.entries(archivos)) {
    const ruta = join(carpeta, nombre);
    mkdirSync(join(ruta, '..'), { recursive: true });
    writeFileSync(ruta, contenido);
  }
  return carpeta;
}

function correr(carpeta: string) {
  return spawnSync(process.execPath, [SCRIPT, carpeta], { encoding: 'utf8' });
}

afterEach(() => {
  for (const carpeta of carpetas.splice(0)) rmSync(carpeta, { recursive: true, force: true });
});

describe('verificar-dist', () => {
  it('pasa con un dist limpio', () => {
    const salida = execFileSync(
      process.execPath,
      [SCRIPT, dist({ 'index.html': '<html></html>', 'assets/app.js': 'console.log(1)' })],
      { encoding: 'utf8' },
    );
    expect(salida).toContain('dist limpio');
  });

  it('falla si dist contiene __prueba', () => {
    const resultado = correr(dist({ 'assets/app.js': 'fetch("/__prueba/token")' }));
    expect(resultado.status).toBe(1);
    expect(resultado.stderr).toContain('dist contaminado');
    expect(resultado.stderr).toContain('__prueba');
  });

  it('falla si dist contiene VITE_IDENTIDAD, aunque sea en una subcarpeta', () => {
    const resultado = correr(dist({ 'a/b/c.js': 'import.meta.env.VITE_IDENTIDAD' }));
    expect(resultado.status).toBe(1);
    expect(resultado.stderr).toContain('VITE_IDENTIDAD');
  });

  it('falla si dist no existe', () => {
    const resultado = correr(join(tmpdir(), 'no-existe-dist-gc'));
    expect(resultado.status).toBe(1);
    expect(resultado.stderr).toContain('compile primero');
  });
});
