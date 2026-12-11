-- ManyChat propio: tablas iniciales
-- Todas las tablas tienen RLS activado y SIN políticas: solo el service role
-- (usado por el backend en Vercel) puede leer/escribir. Nada se expone al cliente.

-- ---------------------------------------------------------------------------
-- reglas: qué palabra clave dispara qué DM
-- ---------------------------------------------------------------------------
create table if not exists public.reglas (
  id                 bigint generated always as identity primary key,
  reel_id            text,                       -- null = aplica a cualquier reel/publicación
  palabra_clave      text not null check (length(trim(palabra_clave)) > 0),
  mensaje            text not null check (length(trim(mensaje)) > 0),  -- admite {username} y {link}
  link               text,                       -- valor para {link}
  respuesta_publica  text,                       -- null = no se responde en público; admite {username} y {link}
  activa             boolean not null default true,
  creado_en          timestamptz not null default now(),
  actualizado_en     timestamptz not null default now()
);

create index if not exists reglas_activa_reel_idx on public.reglas (activa, reel_id);

-- ---------------------------------------------------------------------------
-- comentarios_procesados: garantiza 1 sola private reply por comentario
-- ---------------------------------------------------------------------------
create table if not exists public.comentarios_procesados (
  id            bigint generated always as identity primary key,
  comment_id    text not null unique,
  media_id      text,
  ig_user_id    text,                            -- autor del comentario
  username      text,
  texto         text,
  regla_id      bigint references public.reglas (id) on delete set null,
  resultado     text not null default 'pendiente'
                check (resultado in ('pendiente', 'sin_coincidencia', 'expirado', 'enviado', 'error')),
  creado_en     timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- envios_dm: log de cada intento de private reply (y respuesta pública)
-- ---------------------------------------------------------------------------
create table if not exists public.envios_dm (
  id                          bigint generated always as identity primary key,
  comment_id                  text not null references public.comentarios_procesados (comment_id) on delete cascade,
  regla_id                    bigint references public.reglas (id) on delete set null,
  ig_user_id                  text,
  username                    text,
  mensaje                     text not null,
  estado                      text not null check (estado in ('enviado', 'error')),
  error                       text,
  message_id                  text,              -- id devuelto por Meta si se envió
  respuesta_publica           text,
  respuesta_publica_estado    text not null default 'omitida'
                              check (respuesta_publica_estado in ('omitida', 'enviada', 'error')),
  respuesta_publica_error     text,
  creado_en                   timestamptz not null default now()
);

create index if not exists envios_dm_comment_idx on public.envios_dm (comment_id);
create index if not exists envios_dm_estado_idx on public.envios_dm (estado, creado_en desc);

-- ---------------------------------------------------------------------------
-- config_token: token long-lived de Instagram (fila única, id = 1)
-- ---------------------------------------------------------------------------
create table if not exists public.config_token (
  id              smallint primary key default 1 check (id = 1),
  access_token    text not null,
  expira_en       timestamptz,                   -- long-lived: ~60 días
  actualizado_en  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- actualizado_en automático en reglas
-- ---------------------------------------------------------------------------
create or replace function public.tocar_actualizado_en()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.actualizado_en = now();
  return new;
end;
$$;

drop trigger if exists reglas_actualizado_en on public.reglas;
create trigger reglas_actualizado_en
  before update on public.reglas
  for each row execute function public.tocar_actualizado_en();

-- ---------------------------------------------------------------------------
-- RLS: activado sin políticas => solo service role
-- ---------------------------------------------------------------------------
alter table public.reglas                 enable row level security;
alter table public.comentarios_procesados enable row level security;
alter table public.envios_dm              enable row level security;
alter table public.config_token           enable row level security;
