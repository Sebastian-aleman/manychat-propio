-- Archivo adjunto por regla (PDF, Excel, Word…). Se guarda en Supabase Storage (bucket privado)
-- y el DM lleva un link de descarga de la app: https://TU-DOMINIO/archivo/<archivo_token>.

alter table public.reglas
  add column if not exists archivo_ruta   text,    -- ruta dentro del bucket archivos-reglas
  add column if not exists archivo_nombre text,    -- nombre original (se usa al descargar)
  add column if not exists archivo_tipo   text,    -- tipo MIME
  add column if not exists archivo_tamano bigint,  -- bytes
  add column if not exists archivo_token  uuid;    -- identificador público del link de descarga

create unique index if not exists reglas_archivo_token_idx
  on public.reglas (archivo_token) where archivo_token is not null;

-- Bucket privado: sin políticas, solo el servidor (service role) lee y escribe.
-- Límite de 4 MB por archivo (Vercel no acepta formularios de más de 4.5 MB).
insert into storage.buckets (id, name, public, file_size_limit)
values ('archivos-reglas', 'archivos-reglas', false, 4194304)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;
