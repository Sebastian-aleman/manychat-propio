# CLAUDE.md — ManyChat propio

## Qué es

Reemplazo propio de ManyChat para Instagram, con la API oficial de Meta:

1. **Comment to DM:** palabra clave en un comentario de reel → DM (**Private Reply**) y respuesta
   pública opcional.
2. **Chatbot por DM:** mensaje entrante → flujo de **n8n** (por cuenta) → la app envía la respuesta.
   Si el dueño contesta a mano desde Instagram, el bot se pausa en esa conversación.

**Multi-cuenta desde el diseño:** cada evento se rutea por `entry.id` a una fila de `cuentas`
(token cifrado, URL de n8n). Hoy hay una cuenta; después habrá cuentas de clientes.

## Stack

- **Next.js 16** (App Router, TypeScript) desplegado en **Vercel**. `proxy.ts` (antes "middleware").
- **Supabase** (Postgres + Auth). Migraciones en `supabase/migrations/` (aplicar en orden).
- **Tailwind CSS 4** para el panel. **Vitest** para tests (`npm test`).
- API: **Instagram API with Unified Login** (`https://graph.facebook.com/{IG_API_VERSION}`, host
  configurable con `IG_API_BASE_URL`). La app de Meta es nueva: Meta ya no ofrece "Instagram API
  with Instagram Login" (`graph.instagram.com`), así que no usar nada de esa variante
  (`refresh_access_token`, scopes `instagram_business_*`, `/me` de Instagram). Conectar cuentas
  desde el panel usa Facebook Login for Business (`/me/accounts` de la Graph API de Facebook).
  No fijar una versión en el código ni en la documentación: se configura con `IG_API_VERSION`.
- Permisos: `instagram_basic`, `instagram_manage_messages`, `instagram_manage_comments`.
- `IG_APP_SECRET` = secreto de la **app de Meta** (Configuración de la app > Básica); valida
  `X-Hub-Signature-256`.
- Todo se prueba con mocks: no hay tokens reales.

## Estructura

```
app/api/webhook/instagram/route.ts     Webhook (GET verificación, POST comments + messages)
app/api/cron/refrescar-token/          Opcional, sin programar: alerta tokens con fecha; salta los SUAT (sin caducidad)
app/api/cron/revisar-pendientes/       Cada 15 min (lo llama n8n; vercel.json solo fija la región): reprocesa comentarios atorados
app/archivo/[token]/route.ts           Link público de descarga del archivo de una regla (→ URL firmada 60 s)
app/r/[codigo]/                        Links rastreables: /r/<codigo> (link) y /r/<codigo>/archivo; cuentan clics
app/login, app/auth/                   Magic link (solo ADMIN_EMAIL)
app/panel/                             Panel: reglas (+ modo prueba), envíos, conversaciones, contactos (+ CSV), estadísticas, cuentas
proxy.ts                               Refresca la sesión de Supabase en /panel
lib/procesar.ts                        Ruteo de eventos por cuenta (entry.id)
lib/motor/                             Comment to DM (normalizar, reglas, plantilla, procesar)
lib/chatbot/procesar-mensaje.ts        Chatbot: ecos, pausa, contactos, reglas por DM/historia, n8n, ventana 24 h
lib/chatbot/reglas-mensaje.ts          Reglas por DM/historia, entrega del kit al tocar el botón, correos
lib/links.ts                           Códigos de links rastreables y registro de clics
lib/estadisticas.ts                    Agregado puro de estadísticas por regla/reel/día
lib/simulador.ts                       Modo prueba (sin Meta)
lib/csv.ts                             CSV seguro para Excel
lib/n8n.ts                             Cliente de n8n (timeout 25 s)
lib/alertas.ts                         POST a ALERTA_WEBHOOK_URL
lib/tareas/                            Lógica de los crons
lib/instagram/client.ts                Único módulo que hace fetch a Meta (interfaz ClienteInstagram)
lib/cifrado.ts                         AES-256-GCM para tokens (ENCRYPTION_KEY)
lib/archivos.ts                        Archivos de reglas: validar, subir/borrar (bucket privado), link de descarga
lib/db/                                Repositorio (interfaz, Supabase, memoria) + consultas del panel
lib/dependencias.ts                    Contexto real (repo, clientes, alertas, n8n, reloj)
lib/auth.ts                            requerirAdmin() / esAdmin()
lib/alta-cuenta.ts                     Lógica del alta: valida el token con GET /{IG_ID}?fields=id,username
lib/conectar-cuentas.ts                Guardar cuentas del login de Meta (app/api/meta/conectar y callback)
lib/chatbot/responder-manual.ts        Responder desde el panel (24 h, pausa el bot)
lib/motor/errores.ts                   Clasificar errores de Meta (temporal/incierto/token) y cola de reintentos
scripts/alta-cuenta.mts                npm run cuenta:alta (registra cuenta y token cifrado, sin caducidad)
tests/                                 Tests con payloads de ejemplo y fixtures
```

## Reglas de Meta (obligatorias, no romperlas)

1. **Solo 1 private reply por comentario.** `comentarios_procesados.comment_id` UNIQUE: se
   "reclama" el comentario insertándolo antes de enviar; si ya existe, no se envía nada. El cron de
   pendientes nunca reenvía si ya hay un envío `enviado` para ese `comment_id`.
2. **Máximo 7 días** después del comentario para la private reply (si no, `expirado`/`error`).
3. **Mensajes por DM solo como respuesta a la persona y dentro de 24 h** desde su último mensaje
   (`conversaciones.ultimo_mensaje_usuario`, se re-chequea justo antes de enviar). Nunca mandar
   mensajes por iniciativa propia.
4. **Token = token de usuario del sistema (SUAT), no caduca.** No hay renovación.
   `cuentas.token_expira` null = sin caducidad. Se guarda cifrado en `cuentas.token_cifrado`.

## Endpoints de Meta que usamos

- Private reply: `POST /{IG_ID}/messages` con `{"recipient":{"comment_id":"..."},"message":{"text":"..."}}`
- Mensaje del chatbot: `POST /{IG_ID}/messages` con `{"recipient":{"id":"<IGSID>"},"message":{"text":"..."}}`
- Respuesta pública: `POST /{comment_id}/replies` con `message`
- Botón: `message.attachment` = button template con un botón `postback` (payload `kit:<regla>:<comment|dm>`)
- Archivos de reglas: **no** se adjuntan por la API; van como link `{APP_URL}/archivo/<token>` en el texto.
- Reels del panel: `GET /{IG_ID}/media?fields=id,caption,media_type,media_url,thumbnail_url,permalink,timestamp`
- Validar token (alta de cuenta): `GET /{IG_ID}?fields=id,username`
- Webhook: objeto `instagram`, campos `comments` (`entry[].changes[]`), `messages`
  (`entry[].messaging[]`, los ecos con `message.is_echo = true`) y `messaging_postbacks`
  (`messaging[].postback`). `entry[].id` = `ig_user_id`.

## Convenciones

- Código, tablas y columnas en **español** (salvo nombres que vienen de Meta: `comment_id`, `mid`…).
- Toda llamada a Meta pasa por `lib/instagram/client.ts`; a n8n por `lib/n8n.ts`; las alertas por
  `lib/alertas.ts`. Todo inyectable para mockear.
- Motor y chatbot reciben sus dependencias por parámetro (`Contexto` / `Dependencias*`), nada de
  singletons. Los tests usan `tests/fixtures/contexto.ts`.
- **Los errores (Meta, n8n, BD) nunca tumban el webhook**: se capturan, se registran
  (`envios_dm` / `mensajes`), se alerta cuando aplica y el webhook responde 200 igual.
- El webhook responde 200 rápido y procesa en segundo plano con `after()` (`lib/segundo-plano.ts`).
- **Tokens:** siempre cifrados; nunca en texto plano en la base ni enviados al navegador.
- **Panel:** cada página y cada Server Action llama a `requerirAdmin()` antes de tocar datos.
  Los datos se leen con la service role (las tablas tienen RLS sin políticas).
- **Panel rápido:** las funciones corren en `pdx1` (`vercel.json`), junto a Supabase (`us-west-2`).
  `requerirAdmin`/`contextoPanel`/`mediaDeCuenta` usan `cache()` (una vez por petición); la lista de
  reels de Meta se cachea 5 min (`unstable_cache`, tag `media-cuenta-<id>`) y se pinta con
  `<Suspense>`: nunca bloquear una página esperando a Meta.
- No inventar credenciales. Variables de entorno documentadas en `.env.example`.
- Decisiones tomadas sin consultar: anotarlas en `DECISIONES.md` siguiendo la numeración.

## Comandos

```bash
npm test             # tests (Vitest)
npm run typecheck    # tsc --noEmit
npm run dev          # servidor local
npm run cuenta:alta  # registrar/actualizar una cuenta (ver README)
```
