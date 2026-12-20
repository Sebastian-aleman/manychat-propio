# DECISIONES

Decisiones tomadas sin poder consultar. Se eligió siempre la opción más simple.

1. **Paso 0 extra (esqueleto).** El repo estaba vacío; antes del paso 1 se creó el esqueleto
   Next.js + Vitest a mano (sin `create-next-app`) en su propio commit.
2. **TypeScript 5.9** en lugar de 7.x: Next.js todavía depende de la API JS del compilador 5.x.
3. **API "Instagram API with Instagram Login"** (`graph.instagram.com`), no la variante con
   Facebook Login (`graph.facebook.com`). Es la que usa `refresh_access_token` (regla del token de
   60 días) y no requiere página de Facebook. El host base es configurable (`IG_API_BASE_URL`).
4. **Columna `reglas.link`.** La plantilla usa `{link}` pero no se especificó de dónde sale; se
   agregó una columna opcional `link` por regla. Si es null, `{link}` se reemplaza por cadena vacía.
5. **`reel_id` null = regla global.** Si hay varias reglas que coinciden, gana la específica del
   reel sobre la global, y luego la más antigua (`id` menor). Solo se aplica **una** regla por
   comentario (solo se permite 1 private reply).
6. **RLS activado sin políticas** en todas las tablas: solo el backend con `SUPABASE_SERVICE_ROLE_KEY`
   accede. No hay panel ni acceso anon por ahora.
7. **Token en `config_token` en texto plano** (protegido por RLS). Fila única `id = 1`. Si la tabla
   está vacía se usa `IG_ACCESS_TOKEN` del entorno. Cifrarlo (Vault/pgsodium) queda pendiente.
8. **`comentarios_procesados` guarda todos los comentarios evaluados** (también los sin
   coincidencia), para que un reenvío del webhook nunca procese dos veces el mismo comentario.
   Los comentarios de la propia cuenta no se guardan.
9. **Procesamiento en segundo plano con `after()`** de `next/server` (en Vercel usa `waitUntil`).
   Sin colas externas. Si la función muere a mitad, el comentario puede quedar en `pendiente`.
10. **`entry.time`**: la documentación de Meta no es consistente sobre si viene en segundos o
    milisegundos; se interpreta como segundos si es < 1e12 y como milisegundos si no.
11. **Firma inválida → 401; JSON inválido → 400; todo lo demás → 200**, incluso si el evento no es
    de comentarios o el procesamiento falla después.
12. **Coincidencia por palabra/frase completa** tras normalizar (minúsculas, sin acentos, sin
    signos ni emojis). "info" coincide con "mándame INFO!" pero no con "información". Una palabra
    clave que queda vacía al normalizar (p. ej. solo emojis) nunca coincide.
13. **Orden del motor:** ignorar propio → reclamar `comment_id` → revisar 7 días → buscar regla →
    DM → respuesta pública → registrar. Se reclama antes de enviar para que dos entregas
    simultáneas del mismo webhook no manden dos DMs.
14. **Sin reintentos.** Si el DM falla queda `estado = 'error'` en `envios_dm` y el comentario en
    `error`; no se reintenta (reintentar arriesga violar "1 private reply por comentario" si Meta
    sí lo procesó). Reintento manual queda pendiente.
15. **La respuesta pública solo se manda si el DM salió bien** (normalmente dice "te lo mandé por DM").
16. **`{username}` se reemplaza sin `@`.** Si el webhook no trae username, queda vacío.
17. **Respuestas a comentarios (`parent_id`) también se procesan**, igual que comentarios raíz.
18. **Token por cabecera `Authorization: Bearer`** en `/messages` y `/replies` (cuerpo JSON). Solo
    `refresh_access_token` lo manda como query param, como exige ese endpoint (que no lleva versión).
19. **Renovación automática del token**: ruta `/api/cron/refrescar-token` + Vercel Cron semanal
    (lunes 09:00 UTC) protegida con `CRON_SECRET`. Semanal cumple "≥24 h de antigüedad" y queda muy
    lejos de los 60 días. No se agregó alerta si falla (solo log).
20. **Timeout de 10 s** por llamada a Meta. Errores de red se reportan como `ErrorApiInstagram` con
    status 0.
21. **Secreto de firma = Instagram app secret** (el de "Business login settings"), que es el que
    corresponde a la variante Instagram Login. Si en la prueba real la firma falla, probar con el
    App Secret general de la app de Meta (Configuración → Básica).
22. **`IG_API_VERSION` sin valor por defecto en el código**: es obligatoria para no fijar en
    silencio una versión que Meta pueda retirar. El README usa `v24.0` solo como ejemplo.

## Fase 2: varias cuentas, alertas, chatbot n8n y panel

23. **Mover el token de `config_token`:** SQL no puede cifrar con la clave de la app, así que la
    migración mueve el token (si lo había) a una cuenta **inactiva** `ig_user_id = 'MIGRAR'` con el
    prefijo `plano:`, junto con las reglas/comentarios/envíos que no tenían cuenta, y borra
    `config_token`. `npm run cuenta:alta` reclama esa cuenta: pone el `ig_user_id` real, cifra el
    token y la activa. La app nunca acepta tokens `plano:` (la cuenta MIGRAR está inactiva).
24. **Formato del token cifrado:** `v1:<iv>:<tag>:<datos>` en base64, AES-256-GCM con IV aleatorio
    de 12 bytes. `ENCRYPTION_KEY` = 32 bytes en base64 o hex. Cambiar la clave invalida los tokens
    guardados (hay que volver a correr `cuenta:alta`); no hay rotación de claves.
25. **`comment_id` sigue siendo único global** (no por cuenta): los IDs de Meta son globales.
26. **Se eliminan `IG_USER_ID` e `IG_ACCESS_TOKEN`** del entorno de la app: el ID y el token viven
    en `cuentas`. `IG_ACCESS_TOKEN` solo lo usa el script de alta.
27. **`token_expira` al dar de alta = hoy + 60 días** (estimación: el token que da el panel de
    Meta no trae fecha de vencimiento). Se corrige con la primera renovación.
28. **Eventos de cuentas desconocidas o inactivas** se ignoran con `console.warn` (log de Vercel);
    no se guardan en la base.
29. **Script de alta en `.mts` ejecutado con Node** (type stripping nativo de Node 22), sin
    instalar `tsx`. Por eso `tsconfig` tiene `allowImportingTsExtensions` y `lib/cifrado.ts` solo
    importa `node:crypto`. Node imprime un aviso `MODULE_TYPELESS_PACKAGE_JSON` inofensivo.
30. **Formato de alerta:** `{tipo, cuenta, mensaje, fecha}` donde `cuenta` es el **nombre** de la
    cuenta (string) o `null`, y `fecha` es ISO 8601. Tipos: `token_renovacion_fallida`,
    `token_por_vencer`, `comentarios_pendientes`, `envio_fallido`, `n8n_fallo`. Sin reintentos ni
    deduplicación: si el POST falla, queda solo el log.
31. **Cron de token pasa de semanal a diario** (09:00 UTC) para poder avisar a tiempo; solo renueva
    si el token tiene ≥ 7 días (así nunca choca con el mínimo de 24 h de Meta) y alerta cada día
    mientras le queden < 10 días. Mientras falle la renovación llega una alerta por día.
32. **`envio_fallido` solo para DMs** (private reply y respuestas del chatbot). Un fallo de la
    respuesta pública al comentario queda registrado en `envios_dm` pero no alerta.
33. **Pendiente con envío exitoso ya registrado → se marca `enviado`, no `error`.** El pedido decía
    marcar como error lo que no se reprocesa; para este caso se eligió `enviado` porque el DM sí
    salió y marcarlo error mostraría un fallo falso en el panel. Igual se incluye en la alerta.
    Los que pasaron los 7 días, agotaron intentos o cuya cuenta está inactiva sí se marcan `error`.
34. **Máximo 3 reprocesos por comentario** (`comentarios_procesados.intentos`). Un pendiente se
    reclama con un UPDATE condicionado (`resultado = 'pendiente'`, mismos `intentos`,
    `actualizado_en` viejo) para que dos corridas del cron nunca lo procesen a la vez.
35. **Riesgo residual de doble envío:** si la función murió *después* de que Meta aceptó el DM pero
    *antes* de guardar el envío, no hay forma de saberlo; el reproceso lo intentaría otra vez. Meta
    solo permite una private reply por comentario, así que en la práctica la rechaza y queda `error`.
36. **Una alerta `comentarios_pendientes` por cuenta y corrida** con el resumen (no una por
    comentario). Hasta 200 pendientes por corrida.
37. **Cron cada 15 min requiere plan Pro de Vercel** (Hobby solo permite crons diarios). Se dejó
    como se pidió en `vercel.json`.
38. **Cómo se reconoce un eco "de la app":** su `mid` está en `mensajes` (salientes del bot) o en
    `envios_dm.message_id` (private replies); como respaldo, el mismo texto enviado por la app en
    los últimos 10 min. Si no se reconoce, se espera 3 s y se vuelve a mirar una vez (el eco puede
    llegar antes de que la app guarde el `mid`). Si sigue sin reconocerse → respuesta manual →
    se guarda como saliente `origen = 'manual'` y se pausa el bot `PAUSA_BOT_HORAS`.
    Riesgo aceptado: si contestas a mano con exactamente el mismo texto que mandó el bot hace
    menos de 10 min, no se detecta como manual.
39. **El saliente del bot se guarda antes de enviarlo** (`estado = 'enviando'`, `mid` null) y se
    actualiza con el `mid` al confirmar; así su eco siempre se reconoce.
40. **`historial` no incluye el mensaje actual** (ese va en `texto`): son los 10 anteriores en
    orden cronológico, con `direccion`, `origen` (`usuario`/`bot`/`manual`), `texto` y `fecha`.
41. **`pausar_bot: true` desde n8n pausa la conversación `PAUSA_BOT_HORAS`** (igual que una
    respuesta manual), después de enviar la respuesta si la hay. `respuesta: ""` = no contestar.
42. **Antes de enviar se vuelve a leer la conversación**: si mientras n8n pensaba contestaste a
    mano o la pausaste en el panel, la respuesta del bot se descarta.
43. **Mensajes sin texto** (fotos, audios, stickers) se guardan como `[adjunto]` en el resumen y no
    se mandan a n8n. Reacciones, lecturas, borrados y mensajes no soportados se ignoran.
44. **No hay cola por conversación:** si alguien manda 3 mensajes seguidos, se hacen 3 llamadas a
    n8n en paralelo (una por entrega del webhook) y pueden salir 3 respuestas.
45. **n8n devuelve un arreglo** (modo "All Incoming Items" de *Respond to Webhook*): se toma el
    primer elemento. Cualquier otro formato inválido = error, no se envía nada y se alerta.
46. **`username` en conversaciones** queda null: el webhook de `messages` no lo trae y no se hace
    la llamada extra a la API de perfil (queda para después).
47. **`maxDuration = 60` s** en el webhook: n8n (≤ 25 s) + Meta (≤ 10 s) caben con margen.
48. **El panel lee y escribe con la service role** después de validar en el servidor que la sesión
    de Supabase Auth es de `ADMIN_EMAIL`. Las tablas siguen con RLS sin políticas, así que aunque
    alguien se registre en Supabase Auth con otro correo no puede leer nada. Cada página y cada
    Server Action llama a `requerirAdmin()`; el `proxy.ts` solo refresca la sesión y manda a
    `/login` si no hay sesión.
49. **Magic link con `shouldCreateUser: true`** para que el primer login cree tu usuario. Se
    recomienda desactivar los registros públicos en Supabase después del primer acceso. El enlace
    debe abrirse en el mismo navegador donde se pidió (flujo PKCE).
50. **Clave anon en `SUPABASE_ANON_KEY` (solo servidor)**, no `NEXT_PUBLIC_*`: todo el login ocurre
    en el servidor, no hace falta exponerla al navegador.
51. **Cuenta del panel por cookie** (`cuenta_panel`); por defecto la primera activa. El selector
    solo aparece si hay más de una cuenta. La cuenta `MIGRAR` no se muestra.
52. **"Pausar bot" en el panel = `bot_activo = false` indefinido** (hasta reactivarlo).
    "Reactivar" pone `bot_activo = true` y borra `bot_pausado_hasta`. La pausa automática por
    respuesta manual o por `pausar_bot` de n8n es temporal (`bot_pausado_hasta`).
53. **La página de Cuentas es de solo lectura.** Alta, token y URL de n8n se cambian con
    `npm run cuenta:alta`, para que el token nunca pase por el navegador.
54. **Fechas del panel en `ZONA_HORARIA`** (IANA, p. ej. `America/Mexico_City`); por defecto UTC.
55. **Lista de reels: últimos 50 de `GET /me/media`** (reels y publicaciones, porque una regla
    también puede aplicar a un post). Hay un campo para pegar el ID a mano si no aparece.
56. **Miniaturas con `<img>`** en vez de `next/image`: vienen del CDN de Instagram con URLs que
    caducan y no vale la pena configurar `remotePatterns`.
57. **Sin versión fija de la API en la documentación** (reemplaza la nota del punto 22 sobre
    `v24.0`): el README y `.env.example` dicen revisar la versión vigente en el changelog de la
    Graph API al configurar, y los comandos de ejemplo usan `$IG_API_VERSION`.
58. **Suscripción de la cuenta con `POST /me/subscribed_apps?subscribed_fields=comments,messages`**.
    Los ecos llegan en `messages` con `is_echo`; el README avisa que, si la app de Meta muestra un
    campo aparte para ecos, hay que suscribirlo también (no se pudo verificar sin cuenta real).
59. **`revisar-pendientes` sale de `vercel.json`: lo llama n8n cada 15 min** (pedido explícito;
    reemplaza el punto 37). Así no hace falta el plan Pro de Vercel. La ruta sigue siendo
    `GET` con `Authorization: Bearer $CRON_SECRET`. Si n8n deja de llamarla, los comentarios
    atorados se quedan en `pendiente` hasta que vuelva: conviene que n8n avise si la llamada falla.

## Fase 3: Instagram API with Unified Login

La app de Meta es nueva y Meta ya no ofrece "Instagram API with Instagram Login". Datos
confirmados por el dueño: host `graph.facebook.com`, token de usuario del sistema (SUAT) que no
caduca, `IG_APP_SECRET` = secreto de la app de Meta, permisos `instagram_basic`,
`instagram_manage_messages` e `instagram_manage_comments`, webhook del objeto `instagram` con los
campos `comments` y `messages` (`message_echoes` no existe para suscribirse). Reemplaza los
puntos 3, 19, 21, 27 y 58.

60. **Host por defecto `https://graph.facebook.com`** (sigue configurable con `IG_API_BASE_URL`).
    Las rutas no cambian: `POST /{ig_user_id}/messages` (private reply y chatbot) y
    `POST /{comment_id}/replies`. **Suposición a confirmar en la prueba real:** que el envío de
    mensajes acepte el `ig_user_id` en la ruta con el token SUAT. Si Meta lo rechaza, es un cambio
    de una línea en `lib/instagram/client.ts`.
61. **Se quita la renovación de tokens.** `refresh_access_token` / `ig_refresh_token` era de
    Instagram Login y el SUAT no caduca. Se eliminaron `refrescarToken` del cliente,
    `renovarTokenCuenta`, `guardarTokenCuenta` del repositorio y la alerta
    `token_renovacion_fallida`. La tarea del cron (`lib/tareas/revisar-tokens.ts`) solo revisa
    `token_expira` y alerta `token_por_vencer` si a un token con fecha le quedan menos de 10 días.
    Se mantiene la ruta `/api/cron/refrescar-token` con ese nombre para no romper llamadas
    existentes. La columna `token_actualizado_en` se conserva (la escribe el alta).
62. **`IG_APP_SECRET` = secreto de la app de Meta** (Configuración de la app > Básica). El código de
    la firma no cambia: HMAC-SHA256 del cuerpo crudo contra `X-Hub-Signature-256`.
63. **Tokens sin caducidad: `cuentas.token_expira = null`.** El cron `refrescar-token` las salta
    (estado `sin_caducidad`, sin alerta, sin llamar a Meta) y el panel muestra "No caduca" en
    verde (antes decía "Vencimiento desconocido"). Si una cuenta tiene fecha, sigue la alerta
    `token_por_vencer` (< 10 días o vencido).
64. **Se borra `vercel.json`** (lo más simple): su única entrada era el cron diario del token y,
    con todos los tokens SUAT, no haría nada. La ruta `/api/cron/refrescar-token` se queda por si
    algún día hay un token con fecha (se puede llamar desde n8n igual que `revisar-pendientes`).
    El proyecto ya no usa Vercel Cron.
65. **Lista de reels: `GET /{ig_user_id}/media`** con
    `fields=id,caption,media_type,media_url,thumbnail_url,permalink,timestamp` y `limit=50`
    (reemplaza `/me/media` del punto 55). El `ig_user_id` sale de la cuenta del panel. Como ya no
    se pide `media_product_type`, el panel no distingue un reel de un video: ambos dicen
    "Reel / video". La miniatura es `thumbnail_url` y, en imágenes y carruseles, `media_url`.
66. **`cuenta:alta` exige `--ig-user-id`** (antes se sacaba de `GET /me`, que es de Instagram
    Login y con un SUAT devolvería el usuario del sistema, no la cuenta de Instagram). Valida el
    token con `GET /{ig_user_id}?fields=id,username` (token en `Authorization: Bearer`), exige que
    el `id` devuelto sea el mismo, muestra el username y guarda `token_expira = null`. Si la
    validación falla no escribe nada (solo lee la cuenta `MIGRAR`). La lógica está en
    `lib/alta-cuenta.ts` (testeable); el script solo conecta Supabase y la consola.
67. **Pistas de error en el alta** según el código de la Graph API: 190 (token inválido), 100 (ID
    inexistente o sin acceso), 10/200 (permisos). Son códigos genéricos de la Graph API; la
    explicación siempre incluye además el mensaje literal de Meta, por si la pista no aplica.
68. **Forma del payload del webhook (Unified Login).** El parser no cambió: exige
    `object = "instagram"`, rutea por `entry[].id` (= `ig_user_id` de la cuenta, confirmado por el
    dueño), lee `comments` de `entry[].changes[]` y `messages` de `entry[].messaging[]`.
    Suposiciones a confirmar en la prueba real:
    - El `value` de `comments` trae `id`, `text`, `from.id`, `from.username`, `media.id` y, en
      respuestas, `parent_id` (igual que antes). Si falta `media.id`, la regla solo aplica si es
      global.
    - Cada item de `messaging[]` trae `sender.id`, `recipient.id`, `timestamp` (ms) y `message`
      con `mid`, `text`, `is_echo`, `attachments`.
    - `entry[].time` puede venir en segundos o en milisegundos (se aceptan ambos).
    - Por si Meta manda `messages` con la forma de `changes[]` (`field: "messages"`, `value` = un
      item de messaging), como hace el botón de prueba del panel de webhooks, también se acepta.
      Si llega por las dos vías, el `mid` único evita procesarlo dos veces.
    - Un `entry.id` que no está en `cuentas` deja en el log de Vercel
      `[ruteo] cuenta desconocida <id>`: si en la prueba real aparece ese aviso con un ID
      distinto del `ig_user_id`, ahí está el ID que hay que registrar.
69. **Ecos sin `message_echoes`.** No se puede suscribir ese campo, así que el código cuenta con que
    los mensajes que salen de la cuenta llegan dentro de `messages` con `message.is_echo = true`
    (y `sender.id` = la cuenta). Se trata como eco si `is_echo` es `true` **o** si `sender.id` es el
    `ig_user_id` de la cuenta. Si el `mid` (o el mismo texto en los últimos 10 min) es de un envío de
    la app —respuesta del bot o private reply— se ignora; si no, es una respuesta a mano: se guarda
    con `origen = 'manual'` y se pausa el bot `PAUSA_BOT_HORAS`. Ya estaba así; se agregaron tests
    de punta a punta por el webhook.
    **Hay que confirmarlo en la prueba real:** contestar a mano desde la app de Instagram de
    `sebas.pregunta` y revisar en el panel (Conversaciones) que el mensaje aparece como "manual" y
    el bot queda pausado. Si Meta no manda esos ecos por `messages`, la app no puede detectar la
    respuesta manual: el bot seguiría contestando y habría que pausarlo desde el panel.
70. **README de Meta reescrito para Unified Login** (sección 2: caso de uso, rol de evaluador,
    cuenta y token SUAT, webhook, interruptor por cuenta y primera prueba). Se quitó el
    `curl .../me/subscribed_apps` (punto 58): la suscripción de cada cuenta se activa con el
    interruptor del panel de Meta, como indicó el dueño. Los nombres de menús de Meta se escriben
    de forma genérica porque no se pudieron verificar desde aquí.

## Fase 4: panel más rápido y eliminar reglas

71. **Por qué se sentía lento** (revisado en el código y en Vercel/Supabase):
    - Las funciones de Vercel corrían en `iad1` (Virginia) y Supabase está en `us-west-2`
      (Oregón): cada consulta cruzaba el país, y cada página hacía varias en serie.
    - Cada navegación verificaba la sesión **3 veces** contra el servidor de Auth (`getUser()` en
      el proxy, el layout y la página) y leía `cuentas` **2 veces** (layout y página).
    - Reglas, nueva/editar regla y Envíos **esperaban a la API de Meta** (`GET /{ig_user_id}/media`,
      50 publicaciones) en cada carga antes de mostrar nada.
    - No había `loading.tsx`: al hacer clic la pantalla se quedaba igual hasta que el servidor
      terminaba, y los botones no mostraban que estaban trabajando.
72. **Arreglos:**
    - `vercel.json` vuelve con `"regions": ["pdx1"]` (Portland, junto a `us-west-2`). Lo más simple:
      no hay que mover la base. Aplica también al webhook.
    - Sesión con `getClaims()` (valida el JWT localmente con las claves públicas cacheadas; si el
      proyecto usa secreto simétrico, Supabase consulta al servidor igual que antes) y `cache()` de
      React: una verificación por petición. El proxy también usa `getClaims()`.
    - `contextoPanel` con `cache()`: una sola lectura de `cuentas` por petición.
    - Reels de Meta en caché **5 minutos** (`unstable_cache`, tag `media-cuenta-<id>`; los errores no
      se cachean) y pintados con `<Suspense>`: la lista de reglas y el formulario aparecen al
      instante y las miniaturas llegan después. Botón "Actualizar reels ahora" (`updateTag`).
    - `loading.tsx` con esqueleto, pestaña activa marcada, selector de cuenta que cambia al elegir y
      botones que se desactivan y dicen "Guardando…", "Apagando…", etc. mientras corre la acción.
73. **Eliminar reglas:** botón en la lista y en la página de edición, con confirmación del
    navegador. Borra solo reglas de la cuenta actual (`cuenta_id` + `id`). Los envíos que la usaron
    se conservan (`envios_dm.regla_id` queda null por la FK `on delete set null`). Los botones con
    confirmación están desactivados hasta que carga el JavaScript, para que un clic temprano no borre
    sin preguntar.

## Fase 5: archivos en las reglas

74. **El archivo va como link de descarga, no como adjunto de Instagram.** La private reply es un
    solo mensaje (no se puede mandar texto + archivo aparte) y no hay confirmación de que la API de
    Instagram acepte PDF/Excel como adjunto, así que no se inventó. El texto del DM lleva
    `{APP_URL}/archivo/<token>`, en `{archivo}` si la plantilla lo usa o al final como
    "📎 nombre: link". Si el texto pasa de 1000 caracteres se recorta el texto, nunca el link.
75. **Bucket privado `archivos-reglas` + ruta de la app.** `/archivo/<token>` busca la regla por
    `archivo_token` (UUID aleatorio) y redirige a una URL firmada de 60 s con el nombre original.
    Así el bucket no es público, el link es corto y de tu dominio, y deja de funcionar (404) si
    quitas/cambias el archivo o borras la regla. Riesgo aceptado: quien tenga el link puede
    descargar el archivo (es lo que se busca: lo recibe cualquiera que comente la palabra clave).
    La ruta no se ve afectada por el estado activa/apagada de la regla.
76. **Máximo 4 MB** (PDF, Excel, CSV, Word, PowerPoint, TXT, ZIP, JPG, PNG). Vercel corta los
    cuerpos en 4.5 MB, así que el archivo pasa por la Server Action (`bodySizeLimit: "5mb"` en
    `next.config.ts`) en vez de subirlo directo del navegador a Storage. Lo más simple; para
    archivos más grandes está el campo Link (Drive, Dropbox…). El bucket también limita 4 MB.
77. **Orden al guardar:** se sube el archivo nuevo, luego se guarda la regla y al final se borra el
    archivo anterior; si guardar la regla falla, se borra el recién subido. Borrar del bucket nunca
    rompe la acción (si falla queda un huérfano y un log). Eliminar la regla también borra su
    archivo.
78. **Sin `APP_URL`** se usa `VERCEL_PROJECT_PRODUCTION_URL` (variable de sistema de Vercel). Si no
    hay ninguna, el DM sale sin el link y llega una alerta `envio_fallido` explicándolo.

## Fase 6 (mejoras, fase 1): validaciones de reglas

79. **Choques de palabra clave solo en la app, sin índice único en la base.** Puede haber reglas
    viejas duplicadas y un índice haría fallar la migración (o obligaría a cambiar datos). Se
    valida al guardar y al encender; la lista marca las que ya chocan. Se compara la palabra
    normalizada (sin mayúsculas, acentos ni signos), igual que el motor.
80. **Qué es error y qué es aviso.** Error = el motor no sabría cuál regla usar (misma palabra y
    mismo alcance) o el DM saldría con un hueco (`[...]`, variable desconocida, `{link}` sin link,
    `{archivo}` sin archivo). Aviso = está claro cuál gana (reel sobre global; si una palabra
    contiene a otra, la del reel y luego la más antigua) o la regla solo manda texto.
81. **Las validaciones viven en `lib/validar-regla.ts`** (funciones puras) y las usan el editor en
    vivo (`setCustomValidity`, así el navegador no deja enviar) y la Server Action, que es la que
    manda. El componente de revisión lee los campos del `<form>`; el formulario sigue siendo de
    servidor.
82. **ID de reel manual: solo números.** Pegar el link del reel hacía que la regla nunca se
    disparara. El motor además ignora espacios alrededor del `reel_id` guardado. Sin `media_id` en
    el evento solo aplican las reglas globales.
83. **Corchetes en la respuesta pública** también son error, con las mismas variables válidas.

## Fase 7 (mejoras, fase 2): motor

84. **Coincidencia flexible simétrica.** Se normaliza igual la palabra clave y el comentario
    (`normalizarFlexible`): vocales repetidas → una; 3+ consonantes iguales → dos; letras
    repetidas al final → una. Así "PIEE" = "pie" y "pizzzza" = "pizza", pero "perro" ≠ "pero"
    (colapsar todas las dobles habría dado falsos positivos). Sigue siendo por palabra completa:
    "dentro de frases" = en cualquier parte del comentario, no dentro de otra palabra.
85. **Sinónimos en `reglas.palabras_clave` (text[])**; `palabra_clave` se queda como la principal
    (la primera) para no romper nada que la lea. Las reglas viejas se copian a la lista en la
    migración. Los choques se comparan entre todos los sinónimos.
86. **No repetir activado por defecto** (también para las reglas que ya existían): es lo pedido y
    evita mandar el mismo kit varias veces. Se mira en `envios_dm` (mismo `regla_id` e
    `ig_user_id`, estado enviado). Un envío fallido no cuenta. El comentario queda `repetido` y no
    se publica respuesta pública.
87. **Variantes de la respuesta pública en `respuestas_publicas` (text[])**; `respuesta_publica`
    guarda la primera. Se elige con `Math.random` (inyectable en tests).
88. **Qué se reintenta solo.** Solo los errores que Meta devuelve como temporales (códigos 1, 2, 4,
    17, 32, 613 o HTTP 429): ahí Meta rechazó la petición, no se mandó nada y reintentar no rompe
    "1 private reply por comentario". Un timeout, un error de red o un 5xx sin el error de la
    Graph API son **inciertos** (el DM pudo llegar): no se reintentan solos y la alerta lo dice.
    Antes de cada reintento se vuelve a comprobar que no haya un envío exitoso.
89. **La cola vive en `comentarios_procesados`** (`resultado = 'reintentar'` + `proximo_intento`)
    y la procesa la misma ruta `revisar-pendientes` que ya llama n8n cada 15 min: no hace falta otro
    cron. Esperas: 2, 10, 30, 120 y 360 min (5 reintentos). Cada intento es una fila de
    `envios_dm` con `intento`.
90. **Límites de Meta sin inventar números.** No se fija una tasa "oficial": se limita a
    `REINTENTOS_POR_CORRIDA` (30) envíos por cuenta en cada corrida y, ante un error de límite de
    uso, esa cuenta espera a la siguiente corrida.
91. **Alertas:** se alerta cuando el envío ya no se va a reintentar (no en cada intento). El error
    de token se guarda en `cuentas.token_error` y se alerta como mucho cada 6 h
    (`token_error_en` = última alerta); se limpia con el siguiente envío exitoso.
92. **Canales de alerta:** webhook (ya existía), Telegram directo y correo por Resend (lo más
    simple: una llamada HTTP, sin SMTP). Todos opcionales y en paralelo; uno caído no afecta a los
    demás.
93. **Firma y duplicados (punto 10):** ya existían (`lib/firma.ts`, `comment_id` y `mid` únicos);
    se agregaron pruebas de un webhook repetido.

## Fase 8 (mejoras, fase 3): conversaciones y cuentas

94. **Perfil con la API de perfil de usuario de mensajería** (`GET /{IGSID}?fields=name,username,
    profile_pic,is_user_follow_business`). Según la documentación de Meta solo funciona con
    personas que le escribieron a la cuenta; falta confirmarlo en una prueba real. Se pide en
    paralelo con la respuesta del bot (no la retrasa), como mucho una vez cada 24 h por
    conversación (la URL de la foto caduca). Si falla se anota la hora igual para no pedirlo en
    cada mensaje y el panel muestra el ID.
95. **Responder desde el panel** usa `POST /{IG_ID}/messages` con `recipient.id` y solo dentro de
    las 24 h (regla 3). Meta tiene la etiqueta `HUMAN_AGENT` para responder hasta 7 días, pero
    exige un permiso aparte aprobado en revisión: no se usa. El mensaje se guarda con
    `origen = 'panel'` antes de enviar, así su eco se reconoce como de la app y no cuenta como
    "respuesta desde Instagram"; al enviar se pausa el bot igual que al contestar desde Instagram.
    Para n8n se sigue mandando como `manual` (el contrato no cambia).
96. **Pausa por cuenta** en `cuentas.pausa_bot_horas` (1–720); null = `PAUSA_BOT_HORAS`.
97. **Conectar cuentas con Facebook Login for Business** (no Instagram Login, que ya no existe para
    esta app). `/me/accounts` es de la Graph API de **Facebook** (páginas del usuario), no el `/me`
    de Instagram Login que prohíbe la guía; el guardia de tests permite
    `instagram_business_account` (campo de la página) pero sigue prohibiendo los scopes
    `instagram_business_*`. Se canjea el code por un token de larga duración y se guarda el token
    de cada página con Instagram (no caduca), cifrado, con `token_expira = null`.
98. **State del login** aleatorio en cookie httpOnly de 10 min (path `/api/meta`) y comparación en
    tiempo constante. Las dos rutas exigen la sesión de admin.
99. **Sin suscripción automática al webhook.** No está confirmado qué llamada de suscripción de
    página necesita cada cuenta con Unified Login; se deja como paso manual (README 2.6) en vez
    de inventarla.
100. **Reconectar una cuenta que ya existe** solo cambia token, username y página: conserva
     nombre, n8n, activa y todos sus datos (reglas, envíos, conversaciones van por `cuenta_id`).

## Fase 9 (mejoras, fase 4): funciones nuevas

101. **Links rastreables `/r/<código>`** guardados por regla (`reglas.codigo`, único, minúsculas,
     números y guiones). Se sugiere a partir de la primera palabra clave y, si está ocupado, se le
     agrega un número. La ruta busca la regla en el momento: si cambias el link, los DMs viejos
     llevan al nuevo; si se borra la regla, el link da 404. Solo redirige a http(s). Los clics de
     robots (user agent vacío o de vista previa: facebookexternalhit, WhatsApp, bots) no cuentan.
     No se guarda IP ni user agent del clic (no hacen falta para contar).
102. **Botón antes del kit = button template con postback** en la private reply. Meta documenta
     plantillas en `POST /{IG_ID}/messages`, pero no está confirmado que se acepten con
     `recipient.comment_id`. Si Meta responde 400 / código 100, se manda el kit como texto en la
     misma private reply (sigue siendo una sola por comentario porque la primera falló). El kit se
     entrega como mensaje normal: tocar el botón es un mensaje de la persona y abre las 24 h.
103. **Payload del botón** `kit:<reglaId>:<commentId|dm>`. Si la regla se borra o se apaga
     después, el toque no entrega nada (`sin_regla`). Se entrega una vez por persona, regla y
     comentario (se revisa `envios_dm` tipo `kit`).
104. **Pedir que siga la cuenta** con `is_user_follow_business` (API de perfil). Instagram no
     avisa cuando alguien empieza a seguir, así que se le pide volver a tocar el botón (el mensaje
     lleva el mismo botón). Si el campo no viene (null), se entrega igual: no se puede saber.
105. **Disparadores por DM/historia** como un mensaje normal dentro de las 24 h, antes de n8n.
     Respuesta a historia = `message.reply_to.story`; mención = adjunto `story_mention` (formato
     de la documentación de mensajería; falta confirmarlo con Unified Login). Respetan la pausa
     del bot (si contestaste a mano, la regla tampoco interrumpe); el toque del botón no, porque
     la persona lo pidió.
106. **Contactos por `(cuenta, ig_user_id)`.** Se asume que el `from.id` de un comentario es el
     mismo IGSID que llega por DM; si no lo es, la misma persona aparece dos veces. La regla y el
     reel de origen son los del primer contacto con regla (si primero escribió sin regla, se
     completan después).
107. **Correo**: la primera dirección con formato de correo en el texto de un DM, en minúsculas; un
     correo nuevo reemplaza al anterior. No se valida que exista.
108. **CSV** con BOM, coma y CRLF para que Excel lea acentos; los valores que empiezan con `=`,
     `+`, `-` o `@` llevan `'` delante para que la hoja no los ejecute como fórmula. Máximo 50 000
     filas por descarga.
109. **Estadísticas calculadas en la app** (no en SQL) leyendo hasta 20 000 filas por tabla del
     periodo; si se llega al tope, la página lo avisa. "Detectados" = comentarios que
     coincidieron con una regla; "errores" cuenta intentos fallidos (cada reintento cuenta). Los
     días se agrupan en `ZONA_HORARIA` (UTC si falta).
110. **Modo prueba** con un formulario GET que corre las mismas funciones del motor
     (`buscarRegla`, `armarMensajeDm`…) sobre las reglas guardadas. No revisa "no repetir" contra
     la base ni la ventana de 7 días/24 h (solo las explica): es para ver el texto y qué regla gana.
