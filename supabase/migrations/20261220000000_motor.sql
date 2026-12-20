-- Mejoras al motor: sinónimos, no repetir, variantes de respuesta pública, cola de reintentos y
-- estado del token. Solo agrega columnas/valores; no borra datos. Se puede correr más de una vez.

-- 1. Reglas -------------------------------------------------------------------------------------
-- Sinónimos. palabra_clave se queda como la principal (la primera de la lista).
alter table public.reglas add column if not exists palabras_clave text[] not null default '{}';
update public.reglas set palabras_clave = array[palabra_clave] where cardinality(palabras_clave) = 0;

-- No mandar la misma regla dos veces a la misma persona.
alter table public.reglas add column if not exists no_repetir boolean not null default true;

-- Variantes de la respuesta pública (se elige una al azar). respuesta_publica = la primera.
alter table public.reglas add column if not exists respuestas_publicas text[] not null default '{}';
update public.reglas
   set respuestas_publicas = array[respuesta_publica]
 where cardinality(respuestas_publicas) = 0
   and respuesta_publica is not null
   and length(trim(respuesta_publica)) > 0;

-- 2. Comentarios: resultados nuevos y cola de reintentos ----------------------------------------
alter table public.comentarios_procesados drop constraint if exists comentarios_procesados_resultado_check;
alter table public.comentarios_procesados add constraint comentarios_procesados_resultado_check
  check (resultado in ('pendiente', 'sin_coincidencia', 'expirado', 'enviado', 'error', 'repetido', 'reintentar'));
alter table public.comentarios_procesados add column if not exists proximo_intento timestamptz;
create index if not exists comentarios_reintentar_idx
  on public.comentarios_procesados (proximo_intento) where resultado = 'reintentar';

-- 3. Envíos: intento, tipo de error y tipo de envío ---------------------------------------------
alter table public.envios_dm add column if not exists intento integer not null default 1;
alter table public.envios_dm add column if not exists error_tipo text
  check (error_tipo is null or error_tipo in ('temporal', 'definitivo', 'incierto', 'token'));
-- private_reply = respuesta al comentario; kit = entrega tras el botón; dm = regla disparada por DM/historia.
alter table public.envios_dm add column if not exists tipo text not null default 'private_reply'
  check (tipo in ('private_reply', 'kit', 'dm'));
-- Los envíos por DM/historia no vienen de un comentario.
alter table public.envios_dm alter column comment_id drop not null;
-- "¿Esta persona ya recibió esta regla?" (no repetir).
create index if not exists envios_regla_usuario_idx
  on public.envios_dm (cuenta_id, regla_id, ig_user_id) where estado = 'enviado';

-- 4. Cuentas: último error de token ------------------------------------------------------------
alter table public.cuentas add column if not exists token_error text;
alter table public.cuentas add column if not exists token_error_en timestamptz;  -- última alerta enviada
