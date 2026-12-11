import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// La compilación sale a la carpeta `dist` de la raíz del repositorio: el componente de Firebase
// compila y despliega desde `ruta: ./`.
const raiz = fileURLToPath(new URL('../../', import.meta.url));

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  resolve: {
    alias: {
      // Como en Vitest: los paquetes exportan `dist/`, que no existe en un clon limpio.
      '@gobernanza/motor': `${raiz}packages/motor/src/index.ts`,
    },
  },
  // La identidad de prueba solo existe en el modo `e2e`; en los demás, Vite elimina esa rama.
  define: {
    'import.meta.env.VITE_IDENTIDAD': JSON.stringify(mode === 'e2e' ? 'prueba' : ''),
  },
  build: {
    outDir: `${raiz}dist`,
    emptyOutDir: true,
  },
  preview: {
    proxy: {
      '/v1': 'http://localhost:8080',
      '/__prueba': 'http://localhost:8080',
    },
  },
}));
