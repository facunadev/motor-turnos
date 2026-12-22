import { randomUUID } from 'node:crypto';
import { canalSimulado, crearDbLocal, crearDbPostgres, crearPersona, ESQUEMA, generarAgenda } from '@turnos/motor';
import type { ConfigNegocio, Contexto, Db } from '@turnos/motor';

/** Un negocio que no es de salud, para comprobar que el motor no depende del rubro. */
export const cancha: ConfigNegocio = {
  id: 'cancha',
  nombre: 'Club de prueba',
  zonaHoraria: 'America/Argentina/Buenos_Aires',
  vocabulario: { cliente: 'socio', recurso: 'cancha' },
  servicios: [
    { id: 'padel', nombre: 'Pádel', duracionMin: 60, sinonimos: ['paddle'] },
    { id: 'futbol', nombre: 'Fútbol 5', duracionMin: 60, sinonimos: ['futbol', 'fulbito'] },
  ],
  recursos: [
    { id: 'p1', nombre: 'Cancha 1', servicioId: 'padel', lugar: 'Sede Norte', agenda: [{ dias: [1, 2, 3, 4, 5], desde: '09:00', hasta: '12:00' }, { dias: [1, 3], desde: '18:00', hasta: '20:00' }] },
    { id: 'f1', nombre: 'Cancha 2', servicioId: 'futbol', lugar: 'Sede Norte', agenda: [{ dias: [1, 2, 3, 4, 5], desde: '09:30', hasta: '12:30' }] },
  ],
  reglas: { diasVisibles: 7, anticipacionMinimaMin: 60, horasMinimasCancelacion: 24, maxReservasActivas: 3, oferta: { maxAvisos: 3, minutosVigencia: 20 } },
  conocimiento: [
    { id: 'lluvia', titulo: 'Lluvia', texto: 'Si llueve, las canchas descubiertas se reprograman sin costo.' },
    { id: 'pagos', titulo: 'Medios de pago', texto: 'Se paga en efectivo o con transferencia al llegar.' },
  ],
  asistente: { nombre: 'Canchero', instrucciones: 'Hablás de deportes.', guardias: [{ patron: /me lesion[eé]/i, respuesta: 'Llamá a emergencias.' }] },
};

/** Lunes 4 de enero de 2027, 08:30 en Buenos Aires. */
export const LUNES = new Date('2027-01-04T11:30:00Z');

export interface Escenario extends Contexto {
  reloj: { t: Date };
  personas: number[];
}

/** Una base nueva por escenario: los archivos de test corren en paralelo sin pisarse. */
async function baseTemporal(url: string): Promise<Db> {
  const nombre = `prueba_${randomUUID().replaceAll('-', '')}`;
  const admin = crearDbPostgres(url, { max: 1 });
  await admin.ejecutarScript(`create database ${nombre}`);
  const destino = new URL(url);
  destino.pathname = `/${nombre}`;
  const db = crearDbPostgres(destino.href, { max: 20 });
  return {
    ...db,
    async cerrar() {
      await db.cerrar();
      await admin.ejecutarScript(`drop database ${nombre} with (force)`);
      await admin.cerrar();
    },
  };
}

/** Con URL_DB_TEST corre contra un PostgreSQL real; si no, contra el embebido. */
export async function escenario(cantidad = 4): Promise<Escenario> {
  const url = process.env.URL_DB_TEST;
  const db: Db = url ? await baseTemporal(url) : await crearDbLocal();
  await db.ejecutarScript(ESQUEMA);
  const reloj = { t: LUNES };
  const ctx: Contexto = { config: cancha, db, canal: canalSimulado, secreto: 'secreto-de-prueba', urlBase: 'http://prueba', ahora: () => reloj.t };
  await generarAgenda(ctx);
  const personas: number[] = [];
  for (let i = 1; i <= cantidad; i++) personas.push((await crearPersona(ctx, { documento: `${i}`, nombre: `Persona ${i}`, pin: '1234' })).id);
  return { ...ctx, reloj, personas };
}

export const codigo = (c: string) => (e: any) => {
  if (e.codigo !== c) throw e;
  return true;
};
