# ManyChat propio

Cuando alguien comenta una **palabra clave** en un reel de Instagram, se le manda un **DM**
automático con la API oficial de Meta (**Private Replies**) y, si se quiere, se le responde el
comentario en público.

- Next.js (App Router, TypeScript) → Vercel
- Supabase (Postgres)
- Vitest

Contexto para agentes y reglas de Meta: [`CLAUDE.md`](./CLAUDE.md).
Decisiones tomadas sin consultar: [`DECISIONES.md`](./DECISIONES.md).

## Cómo funciona

```
Instagram ──webhook "comments"──▶ POST /api/webhook/instagram
                                   1. valida X-Hub-Signature-256 (401 si no)
                                   2. responde 200 de inmediato
                                   3. en segundo plano (after):
                                      - ignora comentarios de tu cuenta
                                      - reclama comment_id (único) → evita duplicados
                                      - descarta si pasaron más de 7 días
                                      - busca regla (palabra clave normalizada, reel opcional)
                                      - POST /{IG_ID}/messages  {recipient:{comment_id}}
                                      - POST /{comment_id}/replies (opcional)
                                      - registra en envios_dm
```

## Correrlo en local

Requisitos: Node 20+ y npm.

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
(`lib/db/memoria.ts`) y un cliente de Instagram falso (`tests/fixtures/cliente-mock.ts`).

## Configurar Supabase

1. Crea un proyecto en Supabase.
2. Ejecuta `supabase/migrations/20261211000000_tablas_iniciales.sql` (SQL Editor, o
   `supabase db push` si usas la CLI de Supabase).
3. Copia `Project URL` y `service_role key` a `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY`.
   Todas las tablas tienen RLS sin políticas: solo la service role accede.
4. Crea tus reglas (no hay panel todavía):

```sql
insert into reglas (reel_id, palabra_clave, mensaje, link, respuesta_publica)
values (null, 'guia', '¡Hola {username}! Aquí tienes la guía: {link}',
        'https://tu-sitio.com/guia', '¡Te lo mandé por DM, {username}! 📩');
```

- `reel_id`: id de la publicación (el `media.id` del webhook). `null` = cualquier reel.
- `palabra_clave`: se compara sin mayúsculas ni acentos, como palabra/frase completa.
- `mensaje` y `respuesta_publica` admiten `{username}` y `{link}`.
- `activa = false` desactiva la regla.

## Configurar Meta (Instagram API with Instagram Login)

1. **Cuenta de Instagram profesional** (Business o Creator). En la app de Instagram:
   Configuración → Privacidad → Mensajes → Herramientas conectadas → activa
   **"Permitir acceso a los mensajes"**.
2. En [developers.facebook.com](https://developers.facebook.com/apps) crea una app tipo
   **Business** y agrega el producto **Instagram → "API setup with Instagram login"**.
3. Permisos necesarios: `instagram_business_basic`, `instagram_business_manage_comments`,
   `instagram_business_manage_messages`.
4. En "Generate access tokens", agrega tu cuenta de Instagram y genera el token. Ese token es
   **long-lived (60 días)** → `IG_ACCESS_TOKEN` (o guárdalo en la tabla `config_token`).
5. Obtén tu `IG_USER_ID` (usa el campo `user_id`, que es el que llega como `entry.id` en los
   webhooks):

```bash
curl "https://graph.instagram.com/v24.0/me?fields=user_id,username&access_token=$IG_ACCESS_TOKEN"
```

6. Copia el **Instagram app secret** (Business login settings) a `IG_APP_SECRET` e inventa un
   `IG_VERIFY_TOKEN`.
7. Despliega en Vercel con todas las variables de `.env.example`.
8. En **Webhooks** del producto Instagram: Callback URL
   `https://TU-DOMINIO.vercel.app/api/webhook/instagram`, Verify token = `IG_VERIFY_TOKEN`,
   y suscríbete al campo **`comments`**. Meta hará el GET de verificación.
9. Activa la suscripción de tu cuenta a la app:

```bash
curl -X POST "https://graph.instagram.com/v24.0/$IG_USER_ID/subscribed_apps?subscribed_fields=comments&access_token=$IG_ACCESS_TOKEN"
```

10. **Modo desarrollo vs. producción:** en modo desarrollo solo llegan webhooks de cuentas con
    rol en la app (agrega tu cuenta de prueba como Instagram Tester). Para que funcione con
    cualquier persona necesitas **Advanced Access** a los permisos (App Review) y verificación
    del negocio.

### Token (60 días)

El token long-lived dura 60 días. `vercel.json` programa `/api/cron/refrescar-token` cada
lunes; llama a `GET https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token`
y guarda el nuevo token en `config_token`. Requiere `CRON_SECRET` en Vercel. Para probarlo a mano:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://TU-DOMINIO.vercel.app/api/cron/refrescar-token
```

## Reglas de Meta que respeta

- 1 sola private reply por comentario (`comentarios_procesados.comment_id` único).
- Máximo 7 días después del comentario.
- Seguimiento solo si la persona responde y dentro de 24 h (aún no implementado: el sistema
  nunca manda un segundo mensaje).
- Token long-lived de 60 días con renovación vía `refresh_access_token`.

## Probar el webhook a mano

```bash
BODY='{"object":"instagram","entry":[{"id":"TU_IG_USER_ID","time":1765440000,"changes":[{"field":"comments","value":{"id":"c1","text":"guia","from":{"id":"2","username":"ana"},"media":{"id":"m1"}}}]}]}'
SIG="sha256=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "$IG_APP_SECRET" | awk '{print $2}')"
curl -i -H "x-hub-signature-256: $SIG" -H "content-type: application/json" -d "$BODY" http://localhost:3000/api/webhook/instagram
```

## Lo que falta

- Seguimiento conversacional (webhook `messages`, ventana de 24 h).
- Panel para crear/editar reglas y ver `envios_dm` (hoy: SQL a mano).
- Reintento manual de envíos en `error` y alerta si falla la renovación del token.
- Cifrado del token en `config_token`.
- Probar contra la API real de Meta (todo está probado solo con mocks).
