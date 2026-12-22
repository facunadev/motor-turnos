/**
 * Se usa un esquema propio ("turnos") y no "public" porque Supabase publica
 * "public" como API: así las tablas no quedan expuestas. Además se activa RLS
 * sin políticas, que niega el acceso a cualquier rol que no sea el dueño.
 */
export const ESQUEMA = /* sql */ `
-- Si dos procesos arrancan a la vez, el segundo espera al primero.
select pg_advisory_xact_lock(720415);

create schema if not exists turnos;

create table if not exists turnos.personas (
  id integer generated always as identity primary key,
  negocio_id text not null,
  documento text not null,
  nombre text not null,
  rol text not null default 'cliente' check (rol in ('cliente', 'equipo', 'admin')),
  pin_hash text not null,
  unique (negocio_id, documento)
);
-- Una baja no borra a nadie: conserva la historia y se puede deshacer.
alter table turnos.personas add column if not exists activa boolean not null default true;
alter table turnos.personas drop constraint if exists personas_rol_check;
alter table turnos.personas add constraint personas_rol_check check (rol in ('cliente', 'equipo', 'admin'));

create table if not exists turnos.recursos (
  negocio_id text not null,
  id text not null,
  nombre text not null,
  servicio_id text not null,
  lugar text not null,
  agenda jsonb not null,
  activo boolean not null default true,
  primary key (negocio_id, id)
);

create table if not exists turnos.cupos (
  id integer generated always as identity primary key,
  negocio_id text not null,
  servicio_id text not null,
  recurso_id text not null,
  inicio timestamptz not null,
  fin timestamptz not null,
  -- Mientras no venza, el cupo está apartado para la lista de espera.
  ofrecido_hasta timestamptz,
  check (fin > inicio),
  unique (negocio_id, recurso_id, inicio)
);
create index if not exists cupos_busqueda on turnos.cupos (negocio_id, servicio_id, inicio);

create table if not exists turnos.reservas (
  id integer generated always as identity primary key,
  negocio_id text not null,
  cupo_id integer not null references turnos.cupos (id),
  persona_id integer not null references turnos.personas (id),
  estado text not null default 'confirmada' check (estado in ('confirmada', 'cancelada')),
  origen text not null,
  creada timestamptz not null default now(),
  cancelada timestamptz
);
-- "suspendida": la persona o el profesional está de baja. Conserva el lugar por si vuelve.
alter table turnos.reservas drop constraint if exists reservas_estado_check;
alter table turnos.reservas add constraint reservas_estado_check check (estado in ('confirmada', 'suspendida', 'cancelada'));
-- Garantía final contra la doble reserva: la impone la base, no el código.
create unique index if not exists reserva_vigente_por_cupo on turnos.reservas (cupo_id) where estado <> 'cancelada';
drop index if exists turnos.reserva_unica_por_cupo;
create index if not exists reservas_persona on turnos.reservas (persona_id);

create table if not exists turnos.espera (
  id integer generated always as identity primary key,
  negocio_id text not null,
  persona_id integer not null references turnos.personas (id),
  servicio_id text not null,
  franja text not null default 'cualquiera' check (franja in ('manana', 'tarde', 'cualquiera')),
  estado text not null default 'activa' check (estado in ('activa', 'atendida', 'cancelada')),
  creada timestamptz not null default now()
);
create unique index if not exists espera_unica on turnos.espera (persona_id, servicio_id) where estado = 'activa';

create table if not exists turnos.ofertas (
  id integer generated always as identity primary key,
  negocio_id text not null,
  cupo_id integer not null references turnos.cupos (id),
  espera_id integer not null references turnos.espera (id),
  persona_id integer not null references turnos.personas (id),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'aceptada', 'perdida')),
  vence timestamptz not null
);
create index if not exists ofertas_cupo on turnos.ofertas (cupo_id);

create table if not exists turnos.mensajes (
  id integer generated always as identity primary key,
  negocio_id text not null,
  persona_id integer not null references turnos.personas (id),
  texto text not null,
  enlace text,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'enviado', 'fallido')),
  leido boolean not null default false,
  creado timestamptz not null default now()
);
create index if not exists mensajes_persona on turnos.mensajes (persona_id, id);

create table if not exists turnos.chat (
  id integer generated always as identity primary key,
  negocio_id text not null,
  persona_id integer not null references turnos.personas (id),
  autor text not null check (autor in ('persona', 'asistente')),
  texto text not null,
  -- Tarjetas que se mostraron junto al mensaje (turnos, reservas, fuentes).
  tarjetas jsonb not null default '[]',
  modo text not null default 'ia',
  creado timestamptz not null default now()
);
create index if not exists chat_persona on turnos.chat (persona_id, id);

create table if not exists turnos.ia_registros (
  id integer generated always as identity primary key,
  negocio_id text not null,
  operacion text not null,
  modelo text not null,
  estado text not null check (estado in ('ok', 'error')),
  latencia_ms integer not null,
  tokens_entrada integer not null default 0,
  tokens_salida integer not null default 0,
  detalle text,
  creado timestamptz not null default now()
);
create index if not exists ia_registros_fecha on turnos.ia_registros (negocio_id, creado);

-- Embeddings de los textos propios. Se recalculan si cambia el texto o el modelo.
create table if not exists turnos.vectores (
  negocio_id text not null,
  documento_id text not null,
  modelo text not null,
  huella text not null,
  vector jsonb not null,
  primary key (negocio_id, documento_id, modelo)
);

create table if not exists turnos.limites (
  clave text not null,
  ventana timestamptz not null,
  cuenta integer not null default 1,
  primary key (clave, ventana)
);

alter table turnos.personas enable row level security;
alter table turnos.recursos enable row level security;
alter table turnos.cupos enable row level security;
alter table turnos.reservas enable row level security;
alter table turnos.espera enable row level security;
alter table turnos.ofertas enable row level security;
alter table turnos.mensajes enable row level security;
alter table turnos.chat enable row level security;
alter table turnos.ia_registros enable row level security;
alter table turnos.vectores enable row level security;
alter table turnos.limites enable row level security;
`;
