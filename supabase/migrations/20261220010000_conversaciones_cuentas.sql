-- Conversaciones (perfil, respuesta desde el panel) y cuentas conectadas desde el panel.
-- Solo agrega columnas/valores; no borra datos. Se puede correr más de una vez.

-- 1. Perfil de la persona (API de perfil de usuario de Instagram) -------------------------------
alter table public.conversaciones add column if not exists nombre text;
alter table public.conversaciones add column if not exists foto_url text;          -- URL temporal del CDN de Instagram
alter table public.conversaciones add column if not exists sigue_cuenta boolean;    -- is_user_follow_business (null = no se sabe)
alter table public.conversaciones add column if not exists perfil_actualizado_en timestamptz;

-- 2. Mensajes escritos desde el panel --------------------------------------------------------
alter table public.mensajes drop constraint if exists mensajes_origen_check;
alter table public.mensajes add constraint mensajes_origen_check
  check (origen in ('usuario', 'bot', 'manual', 'panel'));

-- 3. Cuentas ---------------------------------------------------------------------------------
alter table public.cuentas add column if not exists username text;
-- Horas que se pausa el bot al contestar a mano (null = PAUSA_BOT_HORAS).
alter table public.cuentas add column if not exists pausa_bot_horas integer
  check (pausa_bot_horas is null or (pausa_bot_horas between 1 and 720));
-- Página de Facebook vinculada (cuentas conectadas con Facebook Login) y cómo se conectó.
alter table public.cuentas add column if not exists page_id text;
alter table public.cuentas add column if not exists conectada_con text not null default 'suat'
  check (conectada_con in ('suat', 'facebook_login'));
