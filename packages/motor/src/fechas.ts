const MINUTO = 60_000;

/** Fecha local "AAAA-MM-DD" de un instante en una zona horaria. */
export function fechaLocal(instante: Date, zona: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zona, dateStyle: 'short' }).format(instante);
}

export function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

export function diaSemana(fecha: string): number {
  return new Date(`${fecha}T00:00:00Z`).getUTCDay();
}

function desfaseMs(instante: Date, zona: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: zona, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric',
    }).formatToParts(instante).map((x) => [x.type, Number(x.value)]),
  ) as Record<string, number>;
  const local = Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
  return local - Math.floor(instante.getTime() / 1000) * 1000;
}

/** Convierte una fecha y hora locales en un instante exacto. */
export function aInstante(fecha: string, hora: string, zona: string): Date {
  const supuesto = Date.parse(`${fecha}T${hora}:00Z`);
  const primera = supuesto - desfaseMs(new Date(supuesto), zona);
  // Segunda pasada: cubre las zonas con cambio de horario.
  return new Date(supuesto - desfaseMs(new Date(primera), zona));
}

export function sumarMinutos(d: Date, minutos: number): Date {
  return new Date(d.getTime() + minutos * MINUTO);
}

/** "lunes 5 de enero, 10:30" */
export function fechaLegible(instante: string | Date, zona: string): string {
  const d = new Date(instante);
  const dia = new Intl.DateTimeFormat('es-AR', { timeZone: zona, weekday: 'long', day: 'numeric', month: 'long' }).format(d);
  const hora = new Intl.DateTimeFormat('es-AR', { timeZone: zona, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  return `${dia.replace(',', '')}, ${hora}`;
}
