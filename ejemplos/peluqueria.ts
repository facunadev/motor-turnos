/**
 * El mismo motor con otro rubro: una peluquería. No se cambia ni una línea del motor.
 * Ejecutar con: npm run ejemplo:peluqueria
 */
import {
  anotarse, bandeja, buscarCupos, canalSimulado, cancelar, conversar, crearDbLocal, crearPersona, ESQUEMA, fechaLegible,
  generarAgenda, reservar, type ConfigNegocio, type Contexto,
} from '@turnos/motor';

const peluqueria: ConfigNegocio = {
  id: 'tijera',
  nombre: 'Peluquería Tijera',
  zonaHoraria: 'America/Argentina/Buenos_Aires',
  vocabulario: { cliente: 'cliente', recurso: 'peluquero' },
  servicios: [
    { id: 'corte', nombre: 'Corte', duracionMin: 30, sinonimos: ['cortarme', 'cortar', 'pelo'] },
    { id: 'color', nombre: 'Color', duracionMin: 90, sinonimos: ['tintura', 'teñir', 'mechas'] },
  ],
  recursos: [
    { id: 'leo', nombre: 'Leo', servicioId: 'corte', lugar: 'Sillón 1', agenda: [{ dias: [2, 3, 4, 5, 6], desde: '10:00', hasta: '19:00' }] },
    { id: 'mica', nombre: 'Mica', servicioId: 'color', lugar: 'Sillón 2', agenda: [{ dias: [4, 5, 6], desde: '10:00', hasta: '19:00' }] },
  ],
  reglas: { diasVisibles: 14, anticipacionMinimaMin: 30, horasMinimasCancelacion: 3, maxReservasActivas: 2, oferta: { maxAvisos: 3, minutosVigencia: 15 } },
  conocimiento: [{ id: 'alergia', titulo: 'Prueba de alergia', texto: 'Antes de la primera tintura hacemos una prueba de alergia 48 horas antes, sin cargo.' }],
  asistente: { nombre: 'Tijerita', instrucciones: 'Tratás a la gente con humor, sin exagerar.', guardias: [] },
};

const ctx: Contexto = { config: peluqueria, db: await crearDbLocal(), canal: canalSimulado, secreto: 'ejemplo', urlBase: 'https://tijera.example', ahora: () => new Date() };
await ctx.db.ejecutarScript(ESQUEMA);
await generarAgenda(ctx);
const ana = await crearPersona(ctx, { documento: '1', nombre: 'Ana', pin: '1111' });
const beto = await crearPersona(ctx, { documento: '2', nombre: 'Beto', pin: '2222' });

const chat = await conversar(ctx, { proveedor: null }, ana, 'Quiero cortarme el pelo a la tarde');
console.log(`Ana: Quiero cortarme el pelo a la tarde\n${peluqueria.asistente.nombre}: ${chat.texto}`);
for (const t of chat.tarjetas) if (t.tipo === 'cupos') for (const c of t.cupos) console.log(`  - ${fechaLegible(c.inicio, peluqueria.zonaHoraria)} con ${c.recurso}`);

const cupo = (await buscarCupos(ctx, { servicioId: 'corte' })).at(-1)!;
const reserva = await reservar(ctx, ana.id, cupo.id);
await anotarse(ctx, beto.id, 'corte', 'cualquiera');
await cancelar(ctx, reserva.reservaId, { personaId: ana.id });
console.log(`\nAna canceló. Mensaje para Beto: ${(await bandeja(ctx, beto.id)).at(-1)!.texto}`);
await ctx.db.cerrar();
