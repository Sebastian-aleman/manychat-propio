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
