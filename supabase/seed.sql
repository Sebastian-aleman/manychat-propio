-- Datos de ejemplo para desarrollo local (no usar en producción)
insert into public.reglas (reel_id, palabra_clave, mensaje, link, respuesta_publica)
values
  (null, 'guia', '¡Hola {username}! Aquí tienes la guía: {link}', 'https://ejemplo.com/guia', '¡Te lo mandé por DM, {username}!');
