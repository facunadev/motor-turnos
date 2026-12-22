import type { ConfigNegocio } from '@turnos/motor';

/**
 * SaludSync es esta configuración sobre el motor. Para otro rubro se escribe otro
 * archivo como este. Instituciones, profesionales, planes y reglas son inventados.
 */
export const saludsync: ConfigNegocio = {
  id: 'saludsync',
  nombre: 'SaludSync',
  zonaHoraria: 'America/Argentina/Buenos_Aires',
  vocabulario: { cliente: 'paciente', recurso: 'profesional' },
  servicios: [
    { id: 'clinica', nombre: 'Clínica médica', duracionMin: 20, sinonimos: ['clinico', 'clinica', 'medico general', 'medico clinico', 'chequeo'] },
    { id: 'cardiologia', nombre: 'Cardiología', duracionMin: 30, sinonimos: ['cardiologo', 'cardiologa', 'corazon', 'presion'] },
    { id: 'dermatologia', nombre: 'Dermatología', duracionMin: 20, sinonimos: ['dermatologo', 'dermatologa', 'piel', 'lunar', 'lunares'] },
    { id: 'pediatria', nombre: 'Pediatría', duracionMin: 20, sinonimos: ['pediatra', 'hijo', 'hija', 'bebe'] },
    { id: 'traumatologia', nombre: 'Traumatología', duracionMin: 30, sinonimos: ['traumatologo', 'traumatologa', 'rodilla', 'espalda', 'hueso'] },
    { id: 'ecografia', nombre: 'Ecografía', duracionMin: 30, sinonimos: ['eco', 'ecografias', 'ecografista'] },
  ],
  recursos: [
    { id: 'ferreyra', nombre: 'Dra. Lucía Ferreyra', servicioId: 'clinica', lugar: 'Sede Central, consultorio 101', agenda: [{ dias: [1, 2, 3, 4, 5], desde: '08:00', hasta: '12:00' }] },
    { id: 'quiroga', nombre: 'Dr. Martín Quiroga', servicioId: 'clinica', lugar: 'Sede Norte, consultorio 4', agenda: [{ dias: [1, 3, 5], desde: '14:00', hasta: '18:00' }] },
    { id: 'gomez', nombre: 'Dr. Roberto Gómez', servicioId: 'cardiologia', lugar: 'Sede Central, consultorio 302', agenda: [{ dias: [1, 3], desde: '09:00', hasta: '12:00' }] },
    { id: 'lagos', nombre: 'Dra. Irene Lagos', servicioId: 'cardiologia', lugar: 'Sede Norte, consultorio 7', agenda: [{ dias: [2, 4], desde: '15:00', hasta: '18:00' }] },
    { id: 'paz', nombre: 'Dra. Elena Paz', servicioId: 'dermatologia', lugar: 'Sede Central, consultorio 205', agenda: [{ dias: [2, 4], desde: '09:00', hasta: '12:00' }] },
    { id: 'suarez', nombre: 'Dr. Tomás Suárez', servicioId: 'pediatria', lugar: 'Sede Central, consultorio 110', agenda: [{ dias: [1, 2, 4], desde: '09:00', hasta: '12:00' }, { dias: [3], desde: '14:00', hasta: '18:00' }] },
    { id: 'rios', nombre: 'Dr. Andrés Ríos', servicioId: 'traumatologia', lugar: 'Sede Norte, consultorio 2', agenda: [{ dias: [1, 5], desde: '10:00', hasta: '13:00' }, { dias: [3], desde: '15:00', hasta: '18:00' }] },
    { id: 'eco1', nombre: 'Lic. Nora Vidal', servicioId: 'ecografia', lugar: 'Sede Central, diagnóstico por imágenes', agenda: [{ dias: [1, 2, 3, 4, 5], desde: '08:00', hasta: '11:00' }] },
  ],
  reglas: {
    diasVisibles: 21,
    anticipacionMinimaMin: 60,
    horasMinimasCancelacion: 24,
    maxReservasActivas: 5,
    oferta: { maxAvisos: 5, minutosVigencia: 20 },
  },
  conocimiento: [
    { id: 'que-llevar', titulo: 'Qué llevar a la consulta', texto: 'Llevá tu documento y la credencial del plan. Si tenés estudios anteriores, traelos. Conviene llegar 10 minutos antes.' },
    { id: 'cancelacion', titulo: 'Cancelación de turnos', texto: 'Podés cancelar desde la app hasta 24 horas antes. Con menos tiempo hay que llamar a la sede. Al cancelar, el turno se ofrece a la lista de espera.' },
    { id: 'lista-espera', titulo: 'Lista de espera', texto: 'Si no hay horarios, podés anotarte en la lista de espera. Cuando se libera un turno avisamos a varias personas a la vez y lo toma quien confirma primero, dentro de los 20 minutos.' },
    { id: 'plan-azul', titulo: 'Cobertura del Plan Azul', texto: 'El Plan Azul cubre el 100 % de las consultas en todas las especialidades. Las ecografías tienen un coseguro del 20 %.' },
    { id: 'plan-verde', titulo: 'Cobertura del Plan Verde', texto: 'El Plan Verde cubre el 100 % de clínica médica y pediatría. Las demás especialidades tienen un coseguro del 30 % y las ecografías necesitan autorización previa.' },
    { id: 'sin-cobertura', titulo: 'Atención particular, sin plan', texto: 'Si no tenés plan podés atenderte de forma particular. Se paga en recepción con tarjeta, transferencia o efectivo antes de la consulta.' },
    { id: 'orden-medica', titulo: 'Cuándo hace falta orden médica', texto: 'Las ecografías necesitan una orden médica con diagnóstico, firma y sello, emitida en los últimos 60 días. Podés subir una foto en la sección Órdenes para que la revisemos antes. Las consultas con especialistas no necesitan orden.' },
    { id: 'prep-ecografia', titulo: 'Preparación para una ecografía', texto: 'Para una ecografía abdominal hacen falta 8 horas de ayuno. Para una ginecológica o renal hay que tomar un litro de agua una hora antes y no orinar. Las demás no llevan preparación.' },
    { id: 'pediatria', titulo: 'Consultas de menores', texto: 'Las personas menores de 16 años tienen que venir con una persona adulta responsable y con el carnet de vacunas.' },
    { id: 'sedes', titulo: 'Sedes y horarios', texto: 'La Sede Central atiende de lunes a viernes de 8 a 18. La Sede Norte atiende de lunes a viernes de 9 a 18.' },
  ],
  asistente: {
    nombre: 'Sol',
    instrucciones: `Atendés a pacientes. No das diagnósticos, no interpretás síntomas ni estudios y no recomendás medicamentos: eso lo hace un profesional.
Si alguien cuenta un síntoma leve y no sabe qué especialidad pedir, sugerí Clínica médica.
Si describe algo que puede ser urgente, indicale que llame al 107 o vaya a una guardia, y no le ofrezcas un turno.`,
    guardias: [{
      patron: /dolor (?:muy )?(?:fuerte |intenso |agudo )?(?:de|en el) pecho|opresi[oó]n en el pecho|no pued[eo] respirar|falta (?:de|el) aire|me cuesta respirar|desmay|inconsciente|convulsi|sangr(?:o|a|ado) mucho|hemorragia|un acv|un infarto|suicid|matarme|quitarme la vida/i,
      respuesta: 'Lo que contás puede ser una urgencia y no conviene esperar un turno. Llamá ahora al 107 (emergencias médicas) o al 911, o andá a la guardia más cercana. Si podés, pedile a alguien que te acompañe.',
    }],
  },
};
