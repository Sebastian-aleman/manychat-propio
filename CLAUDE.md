# CLAUDE.md — ManyChat propio

## Qué es

MVP de un "ManyChat propio": cuando alguien comenta una **palabra clave** en un reel de
Instagram, se le manda un **DM** usando la API oficial de Meta (**Private Replies**), y
opcionalmente se responde el comentario en público.

## Stack

- **Next.js** (App Router, TypeScript) desplegado en **Vercel**.
- **Supabase** (Postgres) como base de datos. Migraciones en `supabase/migrations/`.
- **Vitest** para tests (`npm test`). Todo se prueba con mocks: no hay tokens reales.
- API: **Instagram API with Instagram Login** (`https://graph.instagram.com/{version}`).
  La versión se configura con `IG_API_VERSION`.

## Estructura

```
app/api/webhook/instagram/route.ts   Webhook (GET verificación, POST eventos)
app/api/cron/refrescar-token/route.ts Renovación del token long-lived (cron)
lib/instagram/client.ts              Cliente aislado de la API de Instagram (único sitio que hace fetch a Meta)
lib/firma.ts                         Validación de X-Hub-Signature-256
lib/motor/                           Motor de reglas (normalizar, coincidir, plantilla, procesar)
lib/db/                              Repositorio (interfaz + implementación Supabase)
lib/config.ts                        Lectura de variables de entorno
supabase/migrations/                 SQL de las tablas (nombres en español)
tests/                               Tests con payloads de ejemplo
```

## Reglas de Meta (obligatorias, no romperlas)

1. **Solo 1 private reply por comentario.** Se garantiza con `comentarios_procesados.comment_id`
   UNIQUE: se "reclama" el comentario insertándolo antes de enviar; si ya existe, no se envía nada.
2. **Máximo 7 días** después del comentario para mandar la private reply. Si el evento es más
   viejo, se descarta (resultado `expirado`).
3. **Seguimiento solo si la persona responde**, y **dentro de 24 h** desde su último mensaje
   (ventana de mensajería estándar). Nunca mandar un segundo mensaje por iniciativa propia.
   (El seguimiento aún no está implementado; ver README → "Lo que falta".)
4. **Token long-lived dura 60 días.** Se renueva con
   `GET https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=...`
   (el token debe tener al menos 24 h de antigüedad y no estar vencido). Se guarda en `config_token`.

## Endpoints de Meta que usamos

- Private reply: `POST /{IG_ID}/messages` con `{"recipient":{"comment_id":"..."},"message":{"text":"..."}}`
- Respuesta pública: `POST /{comment_id}/replies` con `message=...`
- Renovar token: `GET /refresh_access_token?grant_type=ig_refresh_token`

## Convenciones

- Código, tablas y columnas en **español** (salvo nombres que vienen de Meta: `comment_id`, `reel_id`, etc.).
- Toda llamada a Meta pasa por `lib/instagram/client.ts` (interfaz `ClienteInstagram`) para poder mockearla.
- El motor recibe sus dependencias (repo, cliente, config, reloj) por parámetro: nada de singletons
  dentro del motor.
- **Los errores de la API nunca tumban el webhook**: se capturan, se registran en `envios_dm` y el
  webhook responde 200 igual.
- El webhook responde 200 rápido y procesa en segundo plano con `after()` de `next/server`
  (envuelto en `lib/segundo-plano.ts`).
- No inventar credenciales. Variables de entorno documentadas en `.env.example`.
- Decisiones tomadas sin consultar: anotarlas en `DECISIONES.md`.

## Comandos

```bash
npm test          # tests (Vitest)
npm run typecheck # tsc --noEmit
npm run dev       # servidor local
```
