-- Varias cuentas de Instagram.
-- * Crea "cuentas" (token cifrado en la app con AES-256-GCM, nunca en texto plano).
-- * Liga reglas, comentarios_procesados y envios_dm a una cuenta.
-- * Mueve el token de config_token (si lo hay) y elimina config_token.

create table if not exists public.cuentas (
  id                    bigint generated always as identity primary key,
  ig_user_id            text not null unique,      -- entry.id de los webhooks
  nombre                text not null,
  token_cifrado         text,                      -- "v1:iv:tag:datos" (base64) o "plano:..." solo tras migrar
  token_expira          timestamptz,
  token_actualizado_en  timestamptz,
  n8n_webhook_url       text,
  activa                boolean not null default true,
  creado_en             timestamptz not null default now(),
  actualizado_en        timestamptz not null default now()
);

drop trigger if exists cuentas_actualizado_en on public.cuentas;
create trigger cuentas_actualizado_en
  before update on public.cuentas
  for each row execute function public.tocar_actualizado_en();

alter table public.cuentas enable row level security;

-- ---------------------------------------------------------------------------
-- cuenta_id en las tablas existentes
-- ---------------------------------------------------------------------------
alter table public.reglas                 add column if not exists cuenta_id bigint references public.cuentas (id) on delete cascade;
alter table public.comentarios_procesados add column if not exists cuenta_id bigint references public.cuentas (id) on delete cascade;
alter table public.envios_dm              add column if not exists cuenta_id bigint references public.cuentas (id) on delete cascade;

-- Datos para el cron de pendientes y filtros del panel
alter table public.comentarios_procesados add column if not exists fecha_comentario timestamptz;
alter table public.comentarios_procesados add column if not exists intentos int not null default 0;
alter table public.comentarios_procesados add column if not exists actualizado_en timestamptz not null default now();
alter table public.envios_dm              add column if not exists media_id text;

drop trigger if exists comentarios_procesados_actualizado_en on public.comentarios_procesados;
create trigger comentarios_procesados_actualizado_en
  before update on public.comentarios_procesados
  for each row execute function public.tocar_actualizado_en();

-- ---------------------------------------------------------------------------
-- Datos previos: si había token o filas sin cuenta, se crea una cuenta INACTIVA
-- "MIGRAR" que las agrupa. `npm run cuenta:alta` la reclama: le pone el
-- ig_user_id real, cifra el token y la activa.
-- ---------------------------------------------------------------------------
do $$
declare
  v_cuenta bigint;
  v_token  text;
begin
  select access_token into v_token from public.config_token where id = 1;

  if v_token is not null
     or exists (select 1 from public.reglas where cuenta_id is null)
     or exists (select 1 from public.comentarios_procesados where cuenta_id is null)
     or exists (select 1 from public.envios_dm where cuenta_id is null) then
    insert into public.cuentas (ig_user_id, nombre, activa, token_cifrado)
    values ('MIGRAR', 'Cuenta migrada (pendiente de alta)', false,
            case when v_token is not null then 'plano:' || v_token end)
    returning id into v_cuenta;

    update public.reglas                 set cuenta_id = v_cuenta where cuenta_id is null;
    update public.comentarios_procesados set cuenta_id = v_cuenta where cuenta_id is null;
    update public.envios_dm              set cuenta_id = v_cuenta where cuenta_id is null;
  end if;
end $$;

drop table if exists public.config_token;

alter table public.reglas                 alter column cuenta_id set not null;
alter table public.comentarios_procesados alter column cuenta_id set not null;
alter table public.envios_dm              alter column cuenta_id set not null;

drop index if exists public.reglas_activa_reel_idx;
create index if not exists reglas_cuenta_activa_idx      on public.reglas (cuenta_id, activa, reel_id);
create index if not exists comentarios_cuenta_idx        on public.comentarios_procesados (cuenta_id, creado_en desc);
create index if not exists comentarios_pendientes_idx    on public.comentarios_procesados (resultado, actualizado_en) where resultado = 'pendiente';
create index if not exists envios_cuenta_idx             on public.envios_dm (cuenta_id, creado_en desc);
create index if not exists envios_message_id_idx         on public.envios_dm (message_id) where message_id is not null;
