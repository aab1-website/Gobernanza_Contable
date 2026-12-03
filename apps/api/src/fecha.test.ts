import { describe, expect, it } from 'vitest';
import { fechaHoyLaPaz } from './fecha.js';

describe('fechaHoyLaPaz', () => {
  it('usa el día de La Paz (UTC-4), no el de UTC', () => {
    // 01:00 UTC del día 3 son las 21:00 del día 2 en La Paz.
    expect(fechaHoyLaPaz(new Date('2026-12-03T01:00:00Z'))).toBe('2026-12-02');
    expect(fechaHoyLaPaz(new Date('2026-12-03T04:00:00Z'))).toBe('2026-12-03');
    expect(fechaHoyLaPaz(new Date('2026-12-03T03:59:59Z'))).toBe('2026-12-02');
  });

  it('sin argumento devuelve una fecha AAAA-MM-DD', () => {
    expect(fechaHoyLaPaz()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
