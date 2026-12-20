-- Funciones nuevas: links rastreables y clics, contactos, botón antes del kit, disparadores por
-- DM e historias. Solo agrega tablas/columnas/valores; no borra datos. Se puede correr más de una vez.

-- 1. Reglas -------------------------------------------------------------------------------------
-- Qué dispara la regla: comentario (como hasta ahora), palabra clave por DM, respuesta a historia,
-- mención en historia.
alter table public.reglas add column if not exists disparadores text[] not null default '{comentario}';
alter table public.reglas drop constraint if exists reglas_disparadores_check;
alter table public.reglas add constraint reglas_disparadores_check
  check (cardinality(disparadores) > 0
         and disparadores <@ array['comentario', 'dm', 'historia_respuesta', 'historia_mencion']::text[]);

-- Primero un mensaje con botón; el kit (mensaje, link, archivo) se entrega al tocarlo.
alter table public.reglas add column if not exists con_boton boolean not null default false;
alter table public.reglas add column if not exists boton_mensaje text;   -- texto del primer mensaje
alter table public.reglas add column if not exists boton_texto text;     -- texto del botón (máx. 20)
alter table public.reglas add column if not exists pedir_seguir boolean not null default false;

-- Código del link rastreable: /r/<codigo> (link) y /r/<codigo>/archivo (archivo).
alter table public.reglas add column if not exists codigo text;
alter table public.reglas drop constraint if exists reglas_codigo_check;
alter table public.reglas add constraint reglas_codigo_check check (codigo is null or codigo ~ '^[a-z0-9][a-z0-9-]{0,39}$');
create unique index if not exists reglas_codigo_idx on public.reglas (codigo) where codigo is not null;
-- Código para las reglas que ya existían: palabra clave sin acentos ni signos + id (único).
update public.reglas
   set codigo = left(coalesce(nullif(regexp_replace(translate(lower(palabra_clave), 'áéíóúüñ', 'aeiouun'), '[^a-z0-9]+', '', 'g'), ''), 'r'), 30) || '-' || id
 where codigo is null;

-- 2. Clics de los links rastreables ------------------------------------------------------------
create table if not exists public.clics (
  id          bigint generated always as identity primary key,
  cuenta_id   bigint not null references public.cuentas (id) on delete cascade,
  regla_id    bigint references public.reglas (id) on delete set null,
  codigo      text not null,
  tipo        text not null check (tipo in ('link', 'archivo')),
  creado_en   timestamptz not null default now()
);
create index if not exists clics_cuenta_fecha_idx on public.clics (cuenta_id, creado_en desc);
create index if not exists clics_regla_idx on public.clics (regla_id, creado_en desc);
alter table public.clics enable row level security;

-- 3. Contactos --------------------------------------------------------------------------------
create table if not exists public.contactos (
  id                   bigint generated always as identity primary key,
  cuenta_id            bigint not null references public.cuentas (id) on delete cascade,
  ig_user_id           text not null,                -- ID de Instagram de la persona (el de los webhooks)
  username             text,
  origen               text not null check (origen in ('comentario', 'dm', 'historia')),
  regla_id             bigint references public.reglas (id) on delete set null,  -- regla del primer contacto
  media_id             text,                          -- reel del primer contacto (si fue por comentario)
  email                text,
  email_en             timestamptz,
  primer_contacto_en   timestamptz not null default now(),
  ultimo_contacto_en   timestamptz not null default now(),
  unique (cuenta_id, ig_user_id)
);
create index if not exists contactos_cuenta_idx on public.contactos (cuenta_id, ultimo_contacto_en desc);
alter table public.contactos enable row level security;

-- 4. Mensajes enviados por una regla (DM / historia / entrega del kit) --------------------------
alter table public.mensajes drop constraint if exists mensajes_origen_check;
alter table public.mensajes add constraint mensajes_origen_check
  check (origen in ('usuario', 'bot', 'manual', 'panel', 'regla'));

-- 5. Estadísticas por reel --------------------------------------------------------------------
create index if not exists comentarios_cuenta_media_idx on public.comentarios_procesados (cuenta_id, media_id, creado_en desc);
