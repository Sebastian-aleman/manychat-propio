# ManyChat propio

Reemplazo propio de ManyChat para Instagram, con la API oficial de Meta. Hace dos cosas:

1. **Comment to DM:** cuando alguien comenta una palabra clave en un reel, le manda un DM
   (Private Reply) y, si quieres, le responde el comentario en público.
2. **Chatbot por DM:** cuando alguien te escribe por Instagram, el mensaje va a tu flujo de
   **n8n**, n8n genera la respuesta y esta app la envía. Si contestas tú a mano desde Instagram,
   el bot se pausa en esa conversación.

Soporta **varias cuentas** de Instagram desde ya (cada una con su token cifrado y su flujo de n8n).
Tiene un **panel** web para reglas, envíos, conversaciones y cuentas.

- Next.js 16 (App Router, TypeScript) → Vercel
- Supabase (Postgres + Auth)
- Tailwind CSS 4
- Vitest

Contexto para agentes y reglas de Meta: [`CLAUDE.md`](./CLAUDE.md).
Decisiones tomadas sin consultar: [`DECISIONES.md`](./DECISIONES.md).

## Cómo funciona

```
Instagram ── webhook ──▶ POST /api/webhook/instagram
                          1. valida X-Hub-Signature-256 (401 si no)
                          2. responde 200 de inmediato
                          3. en segundo plano (after), por cada entry.id → su cuenta en `cuentas`
                             (si no existe o está inactiva: se ignora y queda en el log)

  campo "comments"  → ignora tus comentarios → reclama comment_id (único) → ≤ 7 días
                      → busca regla → POST /{IG_ID}/messages {recipient:{comment_id}}
                      → POST /{comment_id}/replies (opcional) → envios_dm

  campo "messages"  → eco de tu cuenta (is_echo, dentro de messages): si no lo mandó la app = respondiste a mano → pausa el bot
                      → mensaje de alguien: guarda (mid único) → bot activo y no pausado?
                      → POST a n8n (timeout 25 s) → ≤ 24 h desde su último mensaje?
                      → POST /{IG_ID}/messages {recipient:{id}} → mensajes

Crons (protegidos con CRON_SECRET)
  /api/cron/refrescar-token     opcional, sin programar        alerta si un token con fecha vence en < 10 días (salta los SUAT)
  /api/cron/revisar-pendientes  n8n, cada 15 min               reprocesa comentarios atorados sin duplicar envíos
```

## Correrlo en local

Requisitos: Node 22.18+ y npm.

```bash
npm install
```

```bash
npm test
```

```bash
cp .env.example .env.local
```

```bash
npm run dev
```

Otros comandos: `npm run typecheck`, `npm run build`.

Los tests no necesitan credenciales ni red: usan un repositorio en memoria
(`lib/db/memoria.ts`), un cliente de Instagram falso y un n8n falso (`tests/fixtures/`).

## Variables de entorno

Todas están en [`.env.example`](./.env.example) con su explicación. En Vercel cárgalas en
*Project Settings → Environment Variables*.

| Variable | Para qué |
| --- | --- |
| `IG_API_VERSION` | Versión de la Graph API. **Sin valor por defecto** (ver abajo). |
| `IG_API_BASE_URL` | `https://graph.facebook.com` |
| `IG_APP_SECRET` | Secreto de la app de Meta: valida la firma de los webhooks |
| `IG_VERIFY_TOKEN` | Verificación del webhook (lo inventas tú) |
| `ENCRYPTION_KEY` | Cifra los tokens (`openssl rand -base64 32`) |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY` | Base de datos y login |
| `ADMIN_EMAIL`, `APP_URL`, `ZONA_HORARIA` | Panel |
| `PAUSA_BOT_HORAS` | Pausa tras respuesta manual (default 12) |
| `ALERTA_WEBHOOK_URL` | Alertas (opcional) |
| `CRON_SECRET` | Protege `/api/cron/*` |
| `IG_ACCESS_TOKEN` | Token SUAT, solo para `npm run cuenta:alta` |

## 1. Configurar Supabase

1. Crea un proyecto en Supabase.
2. Ejecuta **en orden** las migraciones de `supabase/migrations/` (SQL Editor, o
   `supabase db push` con la CLI de Supabase):
   1. `20261211000000_tablas_iniciales.sql`
   2. `20261211010000_cuentas.sql` (crea `cuentas`, liga todo a una cuenta y elimina `config_token`)
   3. `20261211020000_chatbot.sql` (`conversaciones` y `mensajes`)
3. Copia `Project URL`, la `service_role key` y la `anon`/`publishable key` a `SUPABASE_URL`,
   `SUPABASE_SERVICE_ROLE_KEY` y `SUPABASE_ANON_KEY`. Todas las tablas tienen RLS sin políticas:
   solo el servidor (service role) accede a los datos.
4. **Auth para el panel** (*Authentication*):
   - *Sign In / Providers → Email*: activado (magic link).
   - *URL Configuration*: `Site URL` = tu `APP_URL` y agrega `https://TU-DOMINIO/auth/callback`
     en *Redirect URLs* (y `http://localhost:3000/auth/callback` para local).
   - Entra una vez al panel con tu correo (eso crea tu usuario) y luego desactiva
     *Allow new users to sign up*. Aunque alguien se registre, el panel solo deja pasar a
     `ADMIN_EMAIL` y las tablas no son legibles con la clave anon.

## 2. Configurar Meta (Instagram API with Unified Login)

> **Versión de la API:** este proyecto no fija una versión. Al configurarlo, revisa la versión
> vigente en el [changelog de la Graph API](https://developers.facebook.com/docs/graph-api/changelog)
> y ponla en `IG_API_VERSION` (formato `vXX.0`). Meta retira versiones viejas cada cierto tiempo:
> revísala de nuevo si empiezan a fallar las llamadas.

1. **Cuenta de Instagram profesional** (Business o Creator). En la app de Instagram:
   Configuración → Privacidad → Mensajes → Herramientas conectadas → activa
   **"Permitir acceso a los mensajes"**.
2. En [developers.facebook.com/apps](https://developers.facebook.com/apps) crea una app tipo
   **Business** y agrega el producto **Instagram → "API setup with Instagram login"**.
3. **Permisos** que debe pedir la app:
   - `instagram_basic` (perfil y lista de reels del panel)
   - `instagram_manage_comments` (leer comentarios y responder en público)
   - `instagram_manage_messages` (private replies y chatbot por DM)
4. En *Generate access tokens* agrega tu cuenta de Instagram y genera el token. Es
   **long-lived (60 días)**; la app lo renueva sola. Lo usarás en el paso 3 (alta de la cuenta).
5. Copia el **Instagram app secret** (*Business login settings*) a `IG_APP_SECRET` e inventa
   un `IG_VERIFY_TOKEN`.
6. Despliega en Vercel con todas las variables (este repo no hace deploy por ti).
7. **Webhooks** (dentro del producto Instagram):
   - Callback URL: `https://TU-DOMINIO/api/webhook/instagram`
   - Verify token: el mismo `IG_VERIFY_TOKEN`
   - Suscríbete a los campos **`comments`** y **`messages`**. Los ecos (mensajes que salen de tu
     cuenta, incluidas tus respuestas a mano) llegan dentro de `messages` con `is_echo: true`; si
     tu app muestra un campo aparte para ecos (`message_echoes`), suscríbelo también: sin ecos la
     app no puede detectar que contestaste a mano.
8. **Activa la suscripción de tu cuenta** a la app (con el token de la cuenta):

```bash
curl -X POST "https://graph.facebook.com/$IG_API_VERSION/$IG_ID/subscribed_apps?subscribed_fields=comments,messages" -H "Authorization: Bearer $IG_ACCESS_TOKEN"
```

9. **Modo desarrollo vs. producción:** en modo desarrollo solo llegan webhooks de cuentas con
   rol en la app (agrega tu cuenta como *Instagram Tester*). Para que funcione con cualquier
   persona que comente o escriba necesitas **Advanced Access** a los tres permisos (App Review)
   y la verificación del negocio.

## 3. Dar de alta tu cuenta

Con `.env.local` completo (`SUPABASE_*`, `ENCRYPTION_KEY`, `IG_API_VERSION`) y el token del
usuario del sistema (paso 2):

```bash
IG_ACCESS_TOKEN='EL_TOKEN' npm run cuenta:alta -- --ig-user-id 17841442791281353 --n8n-url "https://TU-N8N/webhook/instagram-chat"
```

(`17841442791281353` es el `ig_user_id` de `sebas.pregunta`, la cuenta del bot.)

El script:

- **valida el token** con `GET /{ig_user_id}?fields=id,username` y muestra el username. Si Meta
  responde con error (token inválido, ID sin acceso, permisos que faltan), explica qué revisar y
  **no guarda nada**;
- **cifra el token** con `ENCRYPTION_KEY` (AES-256-GCM) y lo guarda en `cuentas` con
  `token_expira = null` (el token del usuario del sistema no caduca);
- usa el username como nombre si no pasas `--nombre`;
- si ya existía la cuenta, la actualiza (sirve para cambiar el token o la URL de n8n);
- si la migración creó la cuenta temporal `MIGRAR` (había token en `config_token` o datos sin
  cuenta), la reclama: le pone tu ID real, cifra el token movido y la activa.

Opciones: `--ig-user-id 1784...` (obligatorio), `--nombre "Mi cuenta"`, `--n8n-url https://...`,
`--inactiva`. Para una cuenta de cliente, repite el comando con su ID y su token.

Luego crea tus reglas desde el panel (`/panel/reglas`).

## 4. Conectar n8n (chatbot por DM)

Cada cuenta tiene su `n8n_webhook_url`. En n8n:

1. Nodo **Webhook**: método `POST`, *Respond* = **Using 'Respond to Webhook' Node**.
2. Tu lógica (IA, base de conocimiento, etc.).
3. Nodo **Respond to Webhook**: *Respond With* = JSON, con el formato de abajo.
4. Activa el workflow y usa la **Production URL** como `--n8n-url`.

### Lo que n8n recibe (POST, `Content-Type: application/json`)

```json
{
  "cuenta_id": 1,
  "ig_user_id": "17841400000000001",
  "remitente_id": "1234567890123456",
  "texto": "Hola, ¿cuánto cuesta el curso?",
  "mid": "aWdfZAG1faXRlbToxOklHTWVzc2FnZAUlEOjE3ODQxNDAw...",
  "fecha": "2026-12-11T18:20:31.123Z",
  "historial": [
    { "direccion": "entrante", "origen": "usuario", "texto": "hola", "fecha": "2026-12-11T18:10:02.000Z" },
    { "direccion": "saliente", "origen": "bot", "texto": "¡Hola! ¿En qué te ayudo?", "fecha": "2026-12-11T18:10:05.000Z" },
    { "direccion": "saliente", "origen": "manual", "texto": "Te escribo yo", "fecha": "2026-12-11T18:12:40.000Z" }
  ]
}
```

| Campo | Qué es |
| --- | --- |
| `cuenta_id` | ID interno de la cuenta en la tabla `cuentas` |
| `ig_user_id` | ID de tu cuenta de Instagram |
| `remitente_id` | IGSID de la persona que escribe (estable por cuenta) |
| `texto` | Mensaje actual |
| `mid` | ID del mensaje en Meta |
| `fecha` | Fecha del mensaje (ISO 8601, UTC) |
| `historial` | Hasta **10 mensajes anteriores** (sin el actual), del más viejo al más nuevo. `origen`: `usuario`, `bot` o `manual` (lo escribiste tú desde Instagram) |

### Lo que n8n debe responder (HTTP 200, JSON, en menos de **25 s**)

```json
{ "respuesta": "¡Claro! El curso cuesta $99. ¿Te mando el link?", "pausar_bot": false }
```

- `respuesta` (string, obligatorio): el texto que se envía. **`""` = no contestar.**
  Instagram limita el texto a 1000 caracteres.
- `pausar_bot` (boolean, opcional): `true` pausa el bot en esa conversación
  `PAUSA_BOT_HORAS` horas, después de enviar la respuesta (útil para "te paso con una persona").
- También se acepta un arreglo (`[{...}]`, modo *All Incoming Items*): se usa el primer elemento.

Si n8n tarda más de 25 s, responde con error HTTP, no devuelve JSON o le falta `respuesta`:
**no se envía nada**, el mensaje queda en `error` y llega una alerta `n8n_fallo`.

### Cuándo NO se llama a n8n

- El bot está pausado (respuesta manual o `pausar_bot`) o apagado desde el panel.
- El mensaje no tiene texto (foto, audio, sticker).
- La cuenta no tiene `n8n_webhook_url`.
- Es un mensaje repetido (mismo `mid`).

Y aunque n8n conteste, no se envía si pasaron más de 24 h desde el último mensaje de la persona,
o si mientras n8n pensaba contestaste tú a mano o pausaste el bot.

## 5. Alertas (opcional)

Si defines `ALERTA_WEBHOOK_URL` (por ejemplo otro webhook de n8n que te mande un Telegram o un
correo), la app hace `POST` con:

```json
{ "tipo": "envio_fallido", "cuenta": "Mi cuenta", "mensaje": "No se pudo mandar el DM…", "fecha": "2026-12-11T18:20:31.123Z" }
```

`tipo` es uno de: `token_por_vencer` (< 10 días; nunca para tokens sin caducidad),
`comentarios_pendientes`, `envio_fallido`, `n8n_fallo`. `cuenta` es el nombre de la cuenta o
`null`. Sin la variable, las alertas solo quedan en el log de Vercel.

## 6. Crons

Las dos rutas exigen la cabecera `Authorization: Bearer $CRON_SECRET` (sin ella responden 401).

- `/api/cron/refrescar-token`, **opcional, no está programado** (ya no hay `vercel.json`): el
  token SUAT no caduca (`cuentas.token_expira` = null), así que la ruta salta esas cuentas sin
  alertar. Solo sirve si algún día registras un token con fecha: alerta si le quedan menos de
  10 días. Con Unified Login no hay renovación automática.
- `/api/cron/revisar-pendientes`, **cada 15 min desde n8n** (así funciona en el plan Hobby de
  Vercel): comentarios en `pendiente` por más de 10 min. Si ya hay un envío
  exitoso no se reenvía; si siguen dentro de los 7 días se reprocesan (máx. 3 intentos); si no,
  quedan en `error`. Si encontró alguno, alerta con el resumen.

### Workflow de n8n para revisar-pendientes

1. Nodo **Schedule Trigger**: *Trigger Interval* = Minutes, *Minutes Between Triggers* = 15.
2. Nodo **HTTP Request**:
   - *Method*: `GET`
   - *URL*: `https://TU-DOMINIO/api/cron/revisar-pendientes`
   - *Authentication*: Generic Credential Type → **Header Auth**, con *Name* `Authorization` y
     *Value* `Bearer TU_CRON_SECRET` (guárdalo como credencial de n8n, no en el nodo).
   - *Timeout* (en *Options*): 70000 ms (la ruta puede tardar hasta 60 s).

Responde `{"ok": true, "revisados": N, "resultados": [...]}` (HTTP 200) o `{"ok": false, "error": "..."}`
(HTTP 500). Las alertas de pendientes ya llegan por `ALERTA_WEBHOOK_URL`; en n8n basta con
avisarte si la llamada falla (HTTP distinto de 200 o sin respuesta).

Para probarlos a mano:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://TU-DOMINIO/api/cron/revisar-pendientes
```

## 7. Panel

`https://TU-DOMINIO/panel`. Te pide tu correo y te manda un magic link (solo a `ADMIN_EMAIL`;
ábrelo en el mismo navegador).

- **Reglas:** crear, editar, activar y apagar. El reel se elige de la lista de tus
  publicaciones (`GET /{ig_user_id}/media`, con miniatura y caption) o la regla queda global.
- **Envíos:** log de DMs por comentario, filtrable por reel y estado.
- **Conversaciones:** último mensaje, estado del bot, botón para pausar/reactivar e historial.
- **Cuentas:** estado del token, vencimiento y URL de n8n (solo lectura; se cambian con
  `npm run cuenta:alta`).

Si tienes varias cuentas, arriba aparece un selector.

## Reglas de Meta que respeta

- 1 sola private reply por comentario (`comentarios_procesados.comment_id` único; el cron de
  pendientes nunca reenvía si ya hay un envío exitoso).
- Private reply solo hasta 7 días después del comentario.
- Mensajes del chatbot solo dentro de las 24 h desde el último mensaje de la persona, y solo
  como respuesta a lo que ella escribió.
- Token de usuario del sistema (SUAT) sin caducidad, guardado cifrado.

## Probar el webhook a mano

Necesitas la cuenta dada de alta: pon su `ig_user_id` en `IG_ID` (va en `entry.id`). Las
fechas son las de ahora, porque un evento viejo cae fuera de las 24 h o de los 7 días:

```bash
IG_ID=TU_IG_USER_ID; AHORA=$(date +%s)
BODY=$(printf '{"object":"instagram","entry":[{"id":"%s","time":%s,"messaging":[{"sender":{"id":"123"},"recipient":{"id":"%s"},"timestamp":%s000,"message":{"mid":"prueba-%s","text":"hola"}}]}]}' "$IG_ID" "$AHORA" "$IG_ID" "$AHORA" "$AHORA")
SIG="sha256=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "$IG_APP_SECRET" | awk '{print $2}')"
curl -i -H "x-hub-signature-256: $SIG" -H "content-type: application/json" -d "$BODY" http://localhost:3000/api/webhook/instagram
```

Para un comentario, cambia `"messaging":[...]` por
`"changes":[{"field":"comments","value":{"id":"c-PRUEBA","text":"guia","from":{"id":"2","username":"ana"},"media":{"id":"m1"}}}]`.

## Lo que falta

- Probar todo contra la API real de Meta y un n8n real (hoy todo está probado solo con mocks).
- Cola por conversación: si alguien manda 3 mensajes seguidos, salen 3 llamadas a n8n.
- Responder fotos/audios (hoy solo mensajes de texto van a n8n).
- Obtener el username de quien escribe por DM (API de perfil).
- Alta/edición de cuentas y reintento manual de envíos desde el panel.
- Rotación de `ENCRYPTION_KEY`.
