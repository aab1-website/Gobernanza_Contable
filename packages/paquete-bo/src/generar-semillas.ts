// Escribe db/semillas/0001_bolivia.sql. Uso: `pnpm semillas:generar` desde la raíz.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generarSemillasSql } from './semillas.js';

const destino = fileURLToPath(new URL('../../../db/semillas/0001_bolivia.sql', import.meta.url));
mkdirSync(dirname(destino), { recursive: true });
writeFileSync(destino, generarSemillasSql(), 'utf8');
