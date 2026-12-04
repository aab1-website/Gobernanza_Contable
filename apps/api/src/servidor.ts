import { construirApp } from './app.js';
import { crearVerificadorAppCheck } from './app-check.js';
import { crearBaseDatos } from './base-datos.js';
import { cargarConfiguracion } from './config.js';
import { crearVerificador } from './identidad.js';

// Punto de entrada del contenedor: node dist/servidor.js

let config;
try {
  config = cargarConfiguracion(process.env);
} catch (error) {
  // El mensaje solo nombra variables; nunca incluye valores.
  console.error(JSON.stringify({ severity: 'CRITICAL', message: (error as Error).message }));
  process.exit(1);
}

// La función de registro de Fastify se crea con la app; el error de conexiones inactivas del
// pool se enruta a ella con una referencia tardía.
const registro: { error: (obj: unknown, mensaje: string) => void } = { error: () => undefined };
const baseDatos = crearBaseDatos(config, {
  alError: (error) => registro.error({ err: error }, 'error en una conexión inactiva de la base'),
});
const app = construirApp({
  config,
  baseDatos,
  verificador: crearVerificador({ proyecto: config.idpProyecto }),
  // Con `apagado` no se crea (la configuración no exige el número del proyecto).
  ...(config.appCheck.modo !== 'apagado' && config.appCheck.proyectoNumero !== null
    ? {
        verificadorAppCheck: crearVerificadorAppCheck({
          proyectoNumero: config.appCheck.proyectoNumero,
          appIds: config.appCheck.appIds,
        }),
      }
    : {}),
});
registro.error = (obj, mensaje) => app.log.error(obj, mensaje);

let cerrando = false;
async function cerrar(senal: string): Promise<void> {
  if (cerrando) return;
  cerrando = true;
  app.log.info({ senal }, 'cierre ordenado');
  try {
    await app.close(); // deja de aceptar conexiones, espera las en curso y cierra el pool
    process.exit(0);
  } catch (error) {
    app.log.error({ err: error }, 'fallo al cerrar');
    process.exit(1);
  }
}
process.on('SIGTERM', () => void cerrar('SIGTERM'));
process.on('SIGINT', () => void cerrar('SIGINT'));

try {
  await app.listen({ port: config.puerto, host: '0.0.0.0' });
} catch (error) {
  app.log.error({ err: error }, 'no se pudo iniciar el servidor');
  process.exit(1);
}
