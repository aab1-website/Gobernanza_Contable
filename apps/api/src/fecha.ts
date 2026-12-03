// La fecha de negocio es la de La Paz (UTC-4, sin horario de verano), no la del servidor, que corre en UTC.

const FORMATO = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/La_Paz',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Fecha de hoy en La Paz como `AAAA-MM-DD`. `ahora` solo se inyecta en las pruebas. */
export function fechaHoyLaPaz(ahora: Date = new Date()): string {
  return FORMATO.format(ahora);
}
