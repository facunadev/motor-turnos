import {
  crearPersona, crearRecurso, desactivarRecurso, desactivarUsuario, editarRecurso, editarUsuario, ErrorTurnos,
  limitar, listarRecursos, listarUsuarios, reactivarRecurso, reactivarUsuario, type Contexto, type Persona,
} from '@turnos/motor';
import { Hono } from 'hono';
import { z } from 'zod';
import { CUENTAS_DEMO } from './demo.ts';

const nombre = z.string().trim().min(2).max(80);
const pin = z.string().regex(/^\d{4,8}$/);
const rol = z.enum(['cliente', 'equipo', 'admin']);
const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const lugar = z.string().trim().min(2).max(80);

const NuevoUsuario = z.object({ documento: z.string().regex(/^\d{6,10}$/), nombre, rol, pin });
const CambiosUsuario = z.object({ nombre, rol, pin: pin.optional() });
const NuevoProfesional = z.object({
  nombre, lugar, servicioId: z.string().max(50),
  agenda: z.array(z.object({ dias: z.array(z.number().int().min(0).max(6)).min(1).max(7), desde: hora, hasta: hora })).min(1).max(5),
});
const CambiosProfesional = z.object({ nombre, lugar });
const Baja = z.object({ confirmar: z.boolean().default(false) });
const id = z.coerce.number().int().positive();

/** Su PIN está publicado para poder probar el sitio. Si se pierde, nadie más podría administrar. */
const ADMIN = CUENTAS_DEMO.find((c) => c.rol === 'admin')!.documento;

/** Alta, baja y modificación de usuarios y profesionales. Solo para el rol admin. */
export function rutasAdministracion(ctx: Contexto) {
  const app = new Hono<{ Variables: { persona: Persona } }>();
  app.use(async (c, next) => {
    if (c.get('persona').rol !== 'admin') throw new ErrorTurnos('sin_permiso', 'Esta sección es solo para Administración.', 403);
    await next();
  });
  const limitarAltas = (p: Persona) => limitar(ctx, `altas:${p.id}`, 30, 3600);

  const esAdminInicial = async (n: number) => (await listarUsuarios(ctx)).some((u) => u.id === n && u.documento === ADMIN);

  /** Siempre tiene que quedar una cuenta que pueda administrar. */
  async function paraBaja(crudo: string, quien: Persona): Promise<number> {
    const n = id.parse(crudo);
    if (await esAdminInicial(n)) throw new ErrorTurnos('cuenta_protegida', 'Es la cuenta que garantiza el acceso a Administración: no se puede dar de baja.', 403);
    if (n === quien.id) throw new ErrorTurnos('baja_propia', 'No podés dar de baja tu propia cuenta.', 400);
    return n;
  }

  app.get('/usuarios', async (c) => c.json((await listarUsuarios(ctx)).map((u) => ({ ...u, protegida: u.documento === ADMIN }))));
  app.post('/usuarios', async (c) => {
    await limitarAltas(c.get('persona'));
    return c.json(await crearPersona(ctx, NuevoUsuario.parse(await c.req.json())), 201);
  });
  app.patch('/usuarios/:id', async (c) => {
    const n = id.parse(c.req.param('id'));
    const cambios = CambiosUsuario.parse(await c.req.json());
    if ((cambios.pin || cambios.rol !== 'admin') && await esAdminInicial(n)) {
      throw new ErrorTurnos('cuenta_protegida', 'Es la cuenta que garantiza el acceso a Administración: solo se puede cambiar el nombre.', 403);
    }
    await editarUsuario(ctx, n, cambios);
    return c.json({ ok: true });
  });
  app.post('/usuarios/:id/baja', async (c) =>
    c.json(await desactivarUsuario(ctx, await paraBaja(c.req.param('id'), c.get('persona')), Baja.parse(await c.req.json()).confirmar)));
  app.post('/usuarios/:id/reactivar', async (c) => c.json(await reactivarUsuario(ctx, id.parse(c.req.param('id')))));

  app.get('/profesionales', async (c) => c.json(await listarRecursos(ctx)));
  app.post('/profesionales', async (c) => {
    await limitarAltas(c.get('persona'));
    return c.json({ id: await crearRecurso(ctx, NuevoProfesional.parse(await c.req.json())) }, 201);
  });
  app.patch('/profesionales/:id', async (c) => {
    await editarRecurso(ctx, c.req.param('id'), CambiosProfesional.parse(await c.req.json()));
    return c.json({ ok: true });
  });
  app.post('/profesionales/:id/baja', async (c) => c.json(await desactivarRecurso(ctx, c.req.param('id'), Baja.parse(await c.req.json()).confirmar)));
  app.post('/profesionales/:id/reactivar', async (c) => c.json(await reactivarRecurso(ctx, c.req.param('id'))));

  return app;
}
