-- Chatbot por DM: conversaciones y mensajes (entrantes y salientes).

create table if not exists public.conversaciones (
  id                      bigint generated always as identity primary key,
  cuenta_id               bigint not null references public.cuentas (id) on delete cascade,
  ig_scoped_id            text not null,            -- IGSID de la persona
  username                text,                     -- si viene (el webhook de messages no lo trae)
  ultimo_mensaje_usuario  timestamptz,              -- para la ventana de 24 h
  ultimo_mensaje_texto    text,                     -- último mensaje (de cualquiera), para el panel
  ultimo_mensaje_en       timestamptz,
  bot_pausado_hasta       timestamptz,              -- respuesta manual o pausa desde n8n/panel
  bot_activo              boolean not null default true,
  creado_en               timestamptz not null default now(),
  actualizado_en          timestamptz not null default now(),
  unique (cuenta_id, ig_scoped_id)
);

create index if not exists conversaciones_cuenta_ultimo_idx
  on public.conversaciones (cuenta_id, ultimo_mensaje_en desc nulls last);

drop trigger if exists conversaciones_actualizado_en on public.conversaciones;
create trigger conversaciones_actualizado_en
  before update on public.conversaciones
  for each row execute function public.tocar_actualizado_en();

create table if not exists public.mensajes (
  id               bigint generated always as identity primary key,
  cuenta_id        bigint not null references public.cuentas (id) on delete cascade,
  conversacion_id  bigint not null references public.conversaciones (id) on delete cascade,
  mid              text unique,                     -- id de Meta; null mientras un saliente se envía
  direccion        text not null check (direccion in ('entrante', 'saliente')),
  origen           text not null check (origen in ('usuario', 'bot', 'manual')),
  texto            text,
  estado           text not null check (estado in (
                     'recibido', 'respondido', 'sin_respuesta',   -- entrantes
                     'enviando', 'enviado',                       -- salientes
                     'error')),
  error            text,
  fecha            timestamptz not null default now(),   -- fecha del mensaje según Meta
  creado_en        timestamptz not null default now()
);

create index if not exists mensajes_conversacion_fecha_idx on public.mensajes (conversacion_id, fecha desc);
create index if not exists mensajes_salientes_recientes_idx
  on public.mensajes (cuenta_id, creado_en desc) where direccion = 'saliente';

alter table public.conversaciones enable row level security;
alter table public.mensajes       enable row level security;
