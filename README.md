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
                      → busca regla (sinónimos, coincidencia flexible) → ¿ya la recibió? (no repetir)
                      → POST /{IG_ID}/messages {recipient:{comment_id}}
                      → POST /{comment_id}/replies (opcional, variante al azar) → envios_dm
                      → error temporal de Meta: a la cola de reintentos (revisar-pendientes)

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
   4. `20261213000000_archivos_reglas.sql` (archivo adjunto por regla y bucket privado
      `archivos-reglas` en Storage)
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

Las apps nuevas de Meta solo ofrecen **Instagram API with Unified Login** (la variante
"Instagram Login" con `graph.instagram.com` ya no está disponible). La app usa:

- Host `https://graph.facebook.com` (`IG_API_BASE_URL`).
- Un **token de usuario del sistema (SUAT)** que no caduca: no hay renovación.
- Permisos `instagram_basic`, `instagram_manage_messages` e `instagram_manage_comments`.
- Webhook del objeto `instagram` con los campos `comments` y `messages`.

En este proyecto el bot vive en **`sebas.pregunta`** (`ig_user_id` `17841442791281353`). La otra
cuenta con rol de evaluador solo se usa para comentar y escribir en las pruebas.

> **Versión de la API:** este proyecto no fija una versión. Al configurarlo, revisa la versión
> vigente en el [changelog de la Graph API](https://developers.facebook.com/docs/graph-api/changelog)
> y ponla en `IG_API_VERSION` (formato `vXX.0`). Meta retira versiones viejas cada cierto tiempo:
> revísala de nuevo si empiezan a fallar las llamadas.

> Los nombres de menús de Meta cambian seguido: si alguno no coincide, busca el equivalente.

### 2.1 Cuenta de Instagram

La cuenta del bot debe ser **profesional** (Business o Creator). En la app de Instagram:
Configuración → Privacidad → Mensajes → Herramientas conectadas → activa
**"Permitir acceso a los mensajes"** (sin esto no llegan los DMs).

### 2.2 Caso de uso de Instagram

1. En [developers.facebook.com/apps](https://developers.facebook.com/apps), abre tu app.
2. Agrega el **caso de uso de Instagram** (el que corresponde a *Instagram API with Unified Login*).
3. En la personalización del caso de uso, agrega los permisos **`instagram_basic`**,
   **`instagram_manage_messages`** e **`instagram_manage_comments`**.
4. En **Configuración de la app → Básica** copia la **clave secreta de la app** a
   `IG_APP_SECRET`. Es el secreto de la app de Meta (no uno de Instagram): con él se valida la
   firma `X-Hub-Signature-256` de cada webhook.

### 2.3 Rol de evaluador de Instagram

Mientras la app esté en modo desarrollo, Meta solo manda webhooks de cuentas con rol en la app.

1. En **Roles de la app**, agrega las dos cuentas (`sebas.pregunta` y la de pruebas) como
   **evaluador de Instagram**.
2. Cada cuenta acepta la invitación desde Instagram (configuración de la cuenta, sección de
   apps y sitios web / invitaciones de evaluador).

### 2.4 Agregar la cuenta y generar el token (SUAT)

1. En la configuración del caso de uso de Instagram, **agrega la cuenta `sebas.pregunta`**.
2. Genera el **token del usuario del sistema** (en el portfolio comercial: Configuración del
   negocio → Usuarios del sistema):
   - asígnale como activos la app y la cuenta de Instagram;
   - genera el token para tu app con los tres permisos de arriba y **sin caducidad**.
3. Guarda el token en un lugar seguro: lo usarás una sola vez en el paso 3 (`npm run cuenta:alta`),
   que lo valida contra Meta y lo guarda cifrado. **No lo pongas en Vercel ni en el repo.**

### 2.5 Webhook

1. Despliega en Vercel con todas las variables (este repo no hace deploy por ti). Inventa un
   `IG_VERIFY_TOKEN` (cualquier cadena larga) antes de desplegar.
2. En la configuración de webhooks del caso de uso de Instagram (objeto **`instagram`**):
   - **URL de devolución de llamada:** `https://TU-DOMINIO/api/webhook/instagram`
   - **Token de verificación:** el mismo `IG_VERIFY_TOKEN`
   - Verifica y guarda. Meta hace un `GET` con `hub.challenge`; la app lo devuelve si el token
     coincide (si no, responde 403).
3. Suscribe los campos **`comments`**, **`messages`** y **`messaging_postbacks`** (este último
   solo hace falta si usas reglas con botón: es por donde llega el toque del botón). No hay campo `message_echoes` para
   suscribirse: los mensajes que mandas a mano desde Instagram llegan dentro de `messages` con
   `is_echo: true`, y así la app detecta que contestaste tú y pausa el bot (ver
   [DECISIONES 69](./DECISIONES.md); hay que confirmarlo en la primera prueba real).

### 2.6 Interruptor de suscripción por cuenta

En la lista de cuentas agregadas al caso de uso, **activa la suscripción a webhooks de
`sebas.pregunta`**. Sin ese interruptor encendido la app no recibe nada de esa cuenta aunque el
webhook esté verificado. Cada cuenta nueva (por ejemplo, de un cliente) necesita su propio
interruptor y su propio `npm run cuenta:alta`.

### 2.7 Primera prueba real

1. Paso 3 (alta de la cuenta) y una regla en el panel con una palabra clave.
2. Desde la cuenta de pruebas, **comenta la palabra clave** en un reel de `sebas.pregunta`: debe
   llegarle el DM (y la respuesta pública, si la regla la tiene). Revisa *Envíos* en el panel.
3. Desde la cuenta de pruebas, **escribe un DM** a `sebas.pregunta`: debe contestar el bot (n8n).
4. **Contesta a mano** desde la app de Instagram de `sebas.pregunta`: en *Conversaciones* el
   mensaje debe salir como manual y el bot pausado.
5. Si algo no llega, revisa el log de Vercel: `[ruteo] cuenta desconocida <id>` significa que el
   `entry.id` no coincide con el `ig_user_id` registrado.

Para que funcione con cualquier persona (no solo evaluadores), la app debe pasar a modo activo
con acceso avanzado a los tres permisos (revisión de la app de Meta).

## 3. Dar de alta tu cuenta

Hay dos formas. Las dos guardan el token cifrado y sin caducidad, y puedes mezclarlas.

### 3.1 Desde el panel con el login de Meta (recomendado para clientes)

1. En la app de Meta agrega el producto **Inicio de sesión con Facebook para empresas**
   (*Facebook Login for Business*) y en su configuración pon como **URI de redireccionamiento de
   OAuth válido**: `https://TU-DOMINIO/api/meta/callback` (debe coincidir exacto con `APP_URL`).
2. Opcional: crea una **configuración** del login con los permisos de abajo y copia su ID a
   `META_LOGIN_CONFIG_ID`. Sin ella se piden los permisos con `scope` (sirve en modo desarrollo).
3. Variables en Vercel: `META_APP_ID` (ID de la app, Configuración > Básica), `IG_APP_SECRET`
   (ya la tienes) y `APP_URL`.
4. En **Cuentas** toca **Conectar con Facebook**, entra con la cuenta de Facebook que administra
   la página vinculada al Instagram profesional y elige las páginas. Vuelves al panel con las
   cuentas guardadas.

Permisos que pide: `instagram_basic`, `instagram_manage_messages`, `instagram_manage_comments`,
`pages_show_list`, `pages_read_engagement` y `business_management`. Se guarda el **token de la
página** obtenido con un token de usuario de larga duración (no caduca mientras no cambies la
contraseña ni quites el acceso). Si la cuenta ya existía, solo se renueva el token: conserva sus
reglas, su n8n y sus ajustes.

> **Clientes:** mientras la app esté en modo desarrollo, solo pueden conectar cuentas las personas
> con rol en la app (administrador, desarrollador o evaluador). Para cuentas de clientes sin rol,
> Meta exige pasar la **revisión de la app** (App Review) de esos permisos y la verificación del
> negocio. Además, cada cuenta nueva debe quedar suscrita al webhook (paso 2.6).

En **Cuentas** también editas por cuenta el nombre, la **URL de n8n**, las horas de pausa del bot
y si está activa.

### 3.2 Con el script (token de usuario del sistema)

Con `.env.local` completo (`SUPABASE_*`, `ENCRYPTION_KEY`, `IG_API_VERSION`) y el token del
usuario del sistema (paso 2.4):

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

Llegan por los canales que configures (puedes usar varios a la vez; sin ninguno, solo quedan en el
log de Vercel):

| Canal | Variables | Qué hace |
|---|---|---|
| Webhook | `ALERTA_WEBHOOK_URL` | `POST` con el JSON de abajo (p. ej. a n8n → Telegram, WhatsApp, Slack…). |
| Telegram directo | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Mensaje de tu bot (créalo con @BotFather; el chat id lo da @userinfobot). |
| Correo | `RESEND_API_KEY`, `ALERTA_EMAIL_PARA` (varios separados por coma), `ALERTA_EMAIL_DE` | Correo por [Resend](https://resend.com). Sin `ALERTA_EMAIL_DE` usa `onboarding@resend.dev`, que solo entrega al correo de tu cuenta de Resend; para otro remitente verifica tu dominio en Resend. |

```json
{ "tipo": "envio_fallido", "cuenta": "Mi cuenta", "mensaje": "No se pudo mandar el DM…", "fecha": "2026-12-11T18:20:31.123Z" }
```

`tipo` es uno de:

- `envio_fallido`: un DM no salió y ya no se va a reintentar solo (error definitivo, sin respuesta
  de Meta, o se agotaron los reintentos). Mientras está en la cola no se alerta.
- `token_invalido`: Meta rechazó el token de la cuenta (código 190 / HTTP 401). Como mucho una
  alerta cada 6 h por cuenta; el error se ve en Cuentas y se borra solo cuando vuelve a funcionar.
- `n8n_fallo`, `comentarios_pendientes`, `token_por_vencer` (< 10 días; nunca para tokens sin caducidad).

`cuenta` es el nombre de la cuenta o `null`.

## 6. Crons

Las dos rutas exigen la cabecera `Authorization: Bearer $CRON_SECRET` (sin ella responden 401).

- `/api/cron/refrescar-token`, **opcional, no está programado** (`vercel.json` no tiene crons): el
  token SUAT no caduca (`cuentas.token_expira` = null), así que la ruta salta esas cuentas sin
  alertar. Solo sirve si algún día registras un token con fecha: alerta si le quedan menos de
  10 días. Con Unified Login no hay renovación automática.
- `/api/cron/revisar-pendientes`, **cada 15 min desde n8n** (así funciona en el plan Hobby de
  Vercel). Hace dos cosas:
  1. Comentarios en `pendiente` por más de 10 min (la función murió a mitad). Si ya hay un envío
     exitoso no se reenvía; si siguen dentro de los 7 días se reprocesan (máx. 3 intentos); si no,
     quedan en `error`. Si encontró alguno, alerta con el resumen.
  2. **Cola de reintentos:** DMs que Meta rechazó con un error **temporal** (límite de uso, códigos
     1/2/4/17/32/613 o HTTP 429). Se reintentan con espera creciente (2 min, 10 min, 30 min, 2 h y
     6 h; como mucho 5 reintentos y nunca pasados los 7 días). Para respetar los límites de Meta,
     manda como mucho `REINTENTOS_POR_CORRIDA` (30) por cuenta en cada corrida y, si Meta responde
     "límite de uso", deja esa cuenta para la siguiente corrida. Con la llamada cada 15 min, la
     espera real es de al menos 15 min.

  Lo que **no** se reintenta solo: un error sin respuesta de Meta (timeout, red, 5xx sin detalle),
  porque puede que el DM sí haya llegado y Meta solo permite 1 private reply por comentario; los
  rechazos definitivos (permiso, usuario no disponible…) y los errores de token. Para esos está
  el botón **Reintentar** en Envíos (pide confirmación si no se sabe si llegó y nunca manda si ya
  hay un envío exitoso para ese comentario).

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

> **Región:** `vercel.json` fija las funciones en `pdx1` (Oregón), la misma zona que el proyecto de
> Supabase (`us-west-2`). Si mueves Supabase a otra región, cambia también esta línea (o el panel y
> el webhook vuelven a hacer cada consulta cruzando el país).

`https://TU-DOMINIO/panel`. Te pide tu correo y te manda un magic link (solo a `ADMIN_EMAIL`;
ábrelo en el mismo navegador).

- **Reglas:** crear, editar, activar, apagar y eliminar (pide confirmación; el historial de
  envíos se conserva).
- **Archivo por regla (opcional):** PDF, Excel, CSV, Word, PowerPoint, TXT, ZIP o imagen, hasta
  4 MB. Se guarda en el bucket privado `archivos-reglas` y el DM lleva un link de descarga
  `https://TU-DOMINIO/archivo/<código>` (necesita `APP_URL`). Usa `{archivo}` en el mensaje para
  elegir dónde va; si no, se agrega al final como "📎 nombre: link". El link deja de funcionar si
  quitas o cambias el archivo o borras la regla. Para archivos más grandes, usa el campo Link. El reel se elige de la lista de tus
  publicaciones (`GET /{ig_user_id}/media`, con miniatura y caption) o la regla queda global.
  La lista se guarda 5 minutos; si acabas de publicar un reel, usa "Actualizar reels ahora".
- **Validaciones del editor** (en vivo mientras escribes y otra vez al guardar):
  - **Errores (no deja guardar):** dos reglas activas con la misma palabra clave (sin mayúsculas
    ni acentos) en el mismo reel, o dos globales; textos entre corchetes tipo `[link del PDF]`;
    variables que no sean `{username}`, `{link}` o `{archivo}`; llaves sueltas; `{link}` sin link
    o `{archivo}` sin archivo; un ID de reel pegado a mano que no sea solo números. Tampoco deja
    *encender* una regla que choque con otra activa.
  - **Avisos (sí deja guardar):** una regla de reel con la misma palabra que una global (en ese
    reel gana la del reel; en los demás, la global); una palabra clave que contiene a otra
    ("guia" y "guia gratis": se dice cuál gana); una regla sin link, sin archivo y sin variables.
  - Las reglas guardadas antes de estas validaciones aparecen en la lista con "⚠ Revisar" o
    "Aviso" y el detalle.
  - **Filtro por reel:** una regla de un reel solo se dispara en ese reel (nunca en otro ni en
    comentarios sin `media_id`); las globales, en todos.
- **Palabras clave:** varias por regla separadas por coma (sinónimos). La coincidencia ignora
  mayúsculas, acentos, signos y emojis alrededor y letras estiradas ("PIEE!!🔥" = "pie",
  "pizzzza" = "pizza"), y encuentra la palabra dentro de una frase ("quiero el pie porfa"). Sigue
  siendo por palabra completa: "info" no coincide con "información" ni "pie" con "piel".
- **No repetir** (activado por defecto): si la persona ya recibió esa regla por otro comentario,
  no se le manda otra vez (el comentario queda como `repetido`).
- **Respuesta pública con variantes:** una por línea; en cada comentario se elige una al azar.
- **Disparadores** (casillas en el editor): comentario en un reel (por defecto), **palabra clave
  por DM**, **respuesta a una historia** y **mención en una historia**. Por DM e historias se
  contesta con un mensaje normal (la persona acaba de escribir, así que se está dentro de las
  24 h) y el reel de la regla no cuenta. Una regla de menciones no lleva palabra clave: si hay
  varias, gana la más antigua. Si un DM no coincide con ninguna regla, va a n8n como siempre; si
  el bot de esa conversación está pausado o apagado, las reglas por DM tampoco responden.
- **Botón antes del kit** (opcional por regla): primero sale un mensaje con un botón ("Envíamelo",
  editable, 20 caracteres) y el mensaje de la regla (el kit) se entrega cuando la persona lo toca,
  una sola vez por persona y comentario. Si Instagram rechaza el botón en la respuesta al
  comentario, se manda el kit directo para no perder el envío. Necesita el campo de webhook
  `messaging_postbacks` (2.5).
  - **Pedir que siga la cuenta:** al tocar el botón se consulta a Instagram si la persona ya te
    sigue (`is_user_follow_business` de la API de perfil). Si no te sigue, se le pide que te siga
    y vuelva a tocar el botón. Instagram **no avisa** cuando alguien empieza a seguirte, por eso
    hay que tocar otra vez. Si Instagram no responde si te sigue, se entrega igual (mejor
    entregar de más que dejar a alguien sin su kit).
- **Links rastreables:** cada regla tiene un código (se sugiere a partir de la palabra clave;
  editable). En el DM, `{link}` sale como `https://TU-DOMINIO/r/<código>` y `{archivo}` como
  `https://TU-DOMINIO/r/<código>/archivo`; redirigen al link o al archivo real y cuentan el clic
  (no cuentan los robots de vista previa de Instagram/Facebook/WhatsApp). Si cambias el link de la
  regla, los DMs viejos llevan al nuevo. Sin `APP_URL` se usan los links de siempre.
- **Vista previa** del DM en el editor (con un @usuario de ejemplo, el botón y la respuesta
  pública), se actualiza mientras escribes.
- **Modo prueba** (Reglas → Modo prueba): escribe un comentario, DM o respuesta a historia de
  ejemplo, elige el reel y mira qué regla gana, qué DM saldría, el botón y las variantes de
  respuesta pública. No llama a Instagram ni guarda nada.
- **Envíos:** log de DMs por comentario, filtrable por reel y estado. Muestra si está en la cola
  (y cuándo es el próximo intento), el número de intento y el tipo de error. Botón
  **Reintentar** en el último envío con error de cada comentario.
- **Conversaciones:** foto, @usuario y nombre de cada persona (API de perfil de usuario de
  Instagram, se refresca cada 24 h o con "Actualizar perfil"), si te sigue, el hilo completo y una
  caja para **responder desde el panel**. Solo deja enviar dentro de las 24 h desde el último
  mensaje de la persona (regla de Meta) y, al enviar, **pausa el bot** de esa conversación las
  horas configuradas en la cuenta (o `PAUSA_BOT_HORAS`). Lo mismo pasa si contestas desde la app de
  Instagram. Botón para pausar/reactivar el bot a mano.
- **Estadísticas:** por periodo (7, 30 o 90 días): comentarios detectados, DMs enviados,
  errores, respuestas públicas y clics; gráfica de DMs por día (con el detalle de cada día al
  pasar el mouse) y tablas por regla y por reel. Los clics solo van por regla (el link es de la
  regla, no del reel). Los días se cuentan en `ZONA_HORARIA`.
- **Contactos:** cada persona que recibió un DM de una regla o te escribió: @usuario, cuenta,
  origen (comentario, DM o historia), regla y reel de origen, primera y última vez, y su
  **correo** si lo mandó por DM (se detecta solo en el texto). Búsqueda, filtro "solo con
  correo" y **Exportar CSV** (abre bien en Excel y Google Sheets).
- **Cuentas:** conectar con Facebook (3.1), estado del token (incluido si Meta lo rechazó), y por
  cuenta: nombre, URL de n8n, horas de pausa y activa/inactiva.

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
  Puntos a confirmar con Unified Login: ecos de las respuestas a mano dentro de `messages`
  (DECISIONES 69), forma exacta del payload (68) y envío con `POST /{ig_user_id}/messages` (60).
- Cola por conversación: si alguien manda 3 mensajes seguidos, salen 3 llamadas a n8n.
- Responder fotos/audios (hoy solo mensajes de texto van a n8n).
- Rotación de `ENCRYPTION_KEY`.
- Confirmar con la API real (Fase 4): botón (button template) dentro de una private reply,
  `is_user_follow_business`, el formato de respuestas y menciones de historias, y que el `from.id`
  de un comentario sea el mismo ID que llega por DM (para juntar el contacto). Ver DECISIONES
  101–110.
