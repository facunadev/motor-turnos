import { createHmac } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { secureHeaders } from 'hono/secure-headers';
import { z } from 'zod';
import {
  aceptarOferta, anotarse, bandeja, buscarCupos, buscarPersona, cancelar, conversar, ErrorTurnos, firmar, historial,
  ingresar, limitar, marcarLeidos, misEsperas, misReservas, reiniciarChat, reservar, salir, sumarMinutos, verificar, verOferta,
  type Contexto, type OpcionesAsistente, type Persona,
} from '@turnos/motor';
import { cuentasDisponibles } from './demo.ts';
import { crearOrden, Datos, imagenDeOrden, MAX_IMAGEN, misOrdenes, ordenesPendientes, PLANES, resolverOrden } from './ordenes.ts';
import { rutasAdministracion } from './administracion.ts';
import { panelAgenda, panelEspera, panelIA } from './panel.ts';

export interface OpcionesApp {
  ctx: Contexto;
  ia: OpcionesAsistente;
  /** Modelo que lee las fotos de las órdenes. */
  vision: OpcionesAsistente;
  /** Cada plataforma informa la IP a su manera. */
  ip: (c: Context) => string;
  produccion: boolean;
}

const COOKIE = 'sesion';
const HORAS_SESION = 8;

const id = z.coerce.number().int().positive();
const franja = z.enum(['manana', 'tarde', 'cualquiera']);
const Ingreso = z.object({ documento: z.string().regex(/^\d{6,10}$/), pin: z.string().regex(/^\d{4,8}$/) });
const Cupos = z.object({ servicio: z.string().max(50), franja: franja.optional() });
const NuevaReserva = z.object({ cupoId: id, origen: z.enum(['web', 'asistente']).default('web') });
const NuevaEspera = z.object({ servicioId: z.string().max(50), franja: franja.default('cualquiera') });
const NuevaOrden = z.object({ plan: z.enum(PLANES), imagen: z.base64() });
const Resolucion = z.object({ aprobar: z.boolean(), datos: Datos, motivo: z.string().trim().max(300).default('') });
const Texto = z.object({ texto: z.string().max(2000) });

export function crearApp({ ctx, ia, vision, ip, produccion }: OpcionesApp) {
  const app = new Hono<{ Variables: { persona: Persona } }>().basePath('/api');

  // En los límites se guarda un código derivado de la IP, no la IP.
  const claveIp = (c: Context) => `ip:${createHmac('sha256', ctx.secreto).update(ip(c)).digest('hex').slice(0, 24)}`;

  app.use(secureHeaders());
  const limiteCuerpo = (maxSize: number) => bodyLimit({ maxSize, onError: (c) => c.json({ error: 'El pedido es demasiado grande.', codigo: 'muy_grande' }, 413) });
  const [chico, conImagen] = [limiteCuerpo(20_000), limiteCuerpo(Math.ceil(MAX_IMAGEN * 1.4))];
  app.use((c, siguiente) => (c.req.path === '/api/ordenes' ? conImagen : chico)(c, siguiente));

  app.use(async (c, siguiente) => {
    const inicio = performance.now();
    await siguiente();
    // El token de una oferta da acceso a un turno: no puede quedar en los logs.
    const ruta = c.req.path.replace(/(\/ofertas\/)[^/]+/, '$1:token');
    console.log(JSON.stringify({ tipo: 'http', metodo: c.req.method, ruta, estado: c.res.status, ms: Math.round(performance.now() - inicio) }));
  });

  app.use(async (c, siguiente) => {
    if (c.req.method !== 'GET') {
      // Defensa contra CSRF, además de la cookie SameSite.
      const origen = c.req.header('origin');
      if (origen && URL.parse(origen)?.host !== (c.req.header('x-forwarded-host') ?? c.req.header('host') ?? new URL(c.req.url).host)) {
        throw new ErrorTurnos('origen_invalido', 'Pedido rechazado.', 403);
      }
    }
    await siguiente();
  });

  app.onError((e, c) => {
    if (e instanceof ErrorTurnos) return c.json({ error: e.message, codigo: e.codigo }, e.estado);
    if (e instanceof z.ZodError || e instanceof SyntaxError) return c.json({ error: 'Hay datos inválidos. Revisalos y probá de nuevo.', codigo: 'datos_invalidos' }, 400);
    // El detalle queda en el servidor; afuera nunca sale un error crudo.
    console.error(JSON.stringify({ tipo: 'error', ruta: c.req.path.replace(/(\/ofertas\/)[^/]+/, '$1:token'), error: String((e as Error).stack ?? e) }));
    return c.json({ error: 'Tuvimos un problema. Probá de nuevo en un momento.', codigo: 'interno' }, 500);
  });
  app.notFound((c) => c.json({ error: 'No existe.', codigo: 'no_existe' }, 404));

  // --- Público ---
  app.get('/salud', async (c) => {
    await ctx.db.consultar('select 1');
    return c.json({ ok: true });
  });

  app.get('/negocio', async (c) => c.json({
    nombre: ctx.config.nombre,
    zonaHoraria: ctx.config.zonaHoraria,
    servicios: ctx.config.servicios.map(({ id, nombre }) => ({ id, nombre })),
    asistente: ctx.config.asistente.nombre,
    horasMinimasCancelacion: ctx.config.reglas.horasMinimasCancelacion,
    conocimiento: ctx.config.conocimiento,
    iaActiva: ia.proveedor !== null,
    cuentasDemo: await cuentasDisponibles(ctx),
  }));

  app.post('/sesion', async (c) => {
    await limitar(ctx, `ingreso:${claveIp(c)}`, 20, 60);
    const datos = Ingreso.parse(await c.req.json());
    await limitar(ctx, `ingreso:doc:${datos.documento}`, 20, 60);
    const persona = await ingresar(ctx, datos.documento, datos.pin);
    const vence = sumarMinutos(ctx.ahora(), HORAS_SESION * 60);
    setCookie(c, COOKIE, firmar('sesion', { persona: persona.id }, vence, ctx.secreto), {
      httpOnly: true, secure: produccion, sameSite: 'Lax', path: '/', maxAge: HORAS_SESION * 3600,
    });
    return c.json(persona);
  });

  app.delete('/sesion', (c) => {
    deleteCookie(c, COOKIE, { path: '/' });
    return c.json({ ok: true });
  });

  // El enlace firmado alcanza como identificación: solo sirve para ese turno y vence.
  app.get('/ofertas/:token', async (c) => c.json(await verOferta(ctx, c.req.param('token'))));
  app.post('/ofertas/:token', async (c) => {
    await limitar(ctx, `oferta:${claveIp(c)}`, 20, 60);
    return c.json(await aceptarOferta(ctx, c.req.param('token')));
  });

  async function personaActual(c: Context): Promise<Persona | null> {
    const v = verificar<{ persona: number }>('sesion', getCookie(c, COOKIE) ?? '', ctx.secreto, ctx.ahora());
    return v && !v.vencido ? buscarPersona(ctx, v.datos.persona) : null;
  }
  app.get('/sesion', async (c) => c.json(await personaActual(c)));

  // --- Con sesión ---
  app.use(async (c, siguiente) => {
    const persona = await personaActual(c);
    if (!persona) throw new ErrorTurnos('sin_sesion', 'Ingresá para continuar.', 401);
    c.set('persona', persona);
    await limitar(ctx, `uso:${persona.id}:${claveIp(c)}`, 120, 60);
    await siguiente();
  });

  app.get('/cupos', async (c) => {
    const q = Cupos.parse(c.req.query());
    return c.json(await buscarCupos(ctx, { servicioId: q.servicio, franja: q.franja }));
  });

  app.get('/reservas', async (c) => c.json(await misReservas(ctx, c.get('persona').id)));
  app.post('/reservas', async (c) => {
    soloPacientes(c.get('persona'));
    const d = NuevaReserva.parse(await c.req.json());
    return c.json(await reservar(ctx, c.get('persona').id, d.cupoId, d.origen), 201);
  });
  app.post('/reservas/:id/cancelar', async (c) => {
    const persona = c.get('persona');
    return c.json(await cancelar(ctx, id.parse(c.req.param('id')), persona.rol !== 'cliente' ? 'equipo' : { personaId: persona.id }));
  });

  app.get('/espera', async (c) => c.json(await misEsperas(ctx, c.get('persona').id)));
  app.post('/espera', async (c) => {
    soloPacientes(c.get('persona'));
    const d = NuevaEspera.parse(await c.req.json());
    await anotarse(ctx, c.get('persona').id, d.servicioId, d.franja);
    return c.json({ ok: true }, 201);
  });
  app.delete('/espera/:id', async (c) => {
    await salir(ctx, c.get('persona').id, id.parse(c.req.param('id')));
    return c.json({ ok: true });
  });

  app.get('/mensajes', async (c) => c.json(await bandeja(ctx, c.get('persona').id)));
  app.post('/mensajes/leidos', async (c) => {
    await marcarLeidos(ctx, c.get('persona').id);
    return c.json({ ok: true });
  });

  app.get('/chat', async (c) => c.json(await historial(ctx, c.get('persona').id)));
  app.post('/chat', async (c) => {
    soloPacientes(c.get('persona'));
    // Dos límites: el de la persona frena abusos; el de la IP, a quien rota de cuenta.
    await limitar(ctx, `chat:${c.get('persona').id}`, 15, 60);
    await limitar(ctx, `chat:${claveIp(c)}`, 100, 3600);
    return c.json(await conversar(ctx, ia, c.get('persona'), Texto.parse(await c.req.json()).texto));
  });
  app.delete('/chat', async (c) => {
    await reiniciarChat(ctx, c.get('persona').id);
    return c.json({ ok: true });
  });

  app.get('/ordenes', async (c) => c.json(await misOrdenes(ctx, c.get('persona').id)));
  app.post('/ordenes', async (c) => {
    soloPacientes(c.get('persona'));
    await limitar(ctx, `orden:${c.get('persona').id}`, 10, 3600);
    await limitar(ctx, `orden:${claveIp(c)}`, 20, 3600);
    const d = NuevaOrden.parse(await c.req.json());
    return c.json(await crearOrden(ctx, vision, c.get('persona').id, d.plan, Buffer.from(d.imagen, 'base64')), 201);
  });
  app.get('/ordenes/:id/imagen', async (c) => {
    const { imagen, tipo } = await imagenDeOrden(ctx, id.parse(c.req.param('id')), c.get('persona'));
    return c.body(new Uint8Array(imagen), 200, { 'content-type': tipo, 'cache-control': 'private, no-store' });
  });

  // --- Equipo ---
  app.use('/equipo/*', async (c, siguiente) => {
    if (c.get('persona').rol === 'cliente') throw new ErrorTurnos('sin_permiso', 'Esta sección es solo para el equipo.', 403);
    await siguiente();
  });
  app.get('/equipo/agenda', async (c) => c.json(await panelAgenda(ctx)));
  app.get('/equipo/espera', async (c) => c.json(await panelEspera(ctx)));
  app.get('/equipo/ordenes', async (c) => c.json(await ordenesPendientes(ctx)));
  app.post('/equipo/ordenes/:id', async (c) => {
    const d = Resolucion.parse(await c.req.json());
    await resolverOrden(ctx, id.parse(c.req.param('id')), d);
    return c.json({ ok: true });
  });
  app.route('/admin', rutasAdministracion(ctx));
  app.get('/equipo/ia', async (c) => c.json(await panelIA(ctx)));

  app.route('/admin', rutasAdministracion(ctx));

  return app;
}

function soloPacientes(p: Persona) {
  if (p.rol !== 'cliente') throw new ErrorTurnos('sin_permiso', 'Esta acción es para pacientes.', 403);
}
