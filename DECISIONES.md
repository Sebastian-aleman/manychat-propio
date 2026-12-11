# DECISIONES

Decisiones tomadas sin poder consultar. Se eligió siempre la opción más simple.

1. **Paso 0 extra (esqueleto).** El repo estaba vacío; antes del paso 1 se creó el esqueleto
   Next.js + Vitest a mano (sin `create-next-app`) en su propio commit.
2. **TypeScript 5.9** en lugar de 7.x: Next.js todavía depende de la API JS del compilador 5.x.
3. **API "Instagram API with Instagram Login"** (`graph.instagram.com`), no la variante con
   Facebook Login (`graph.facebook.com`). Es la que usa `refresh_access_token` (regla del token de
   60 días) y no requiere página de Facebook. El host base es configurable (`IG_API_BASE_URL`).
