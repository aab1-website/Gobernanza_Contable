import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/coverage/**',
      '**/test-results/**',
      '**/playwright-report/**',
      'prototipo/**',
      'packages/contrato/src/esquema.ts',
      '.security-reports/**',
      '.trivy-cache/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  { ...reactHooks.configs.flat.recommended, files: ['apps/web/**/*.tsx'] },
);
