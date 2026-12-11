-- Datos de ejemplo para desarrollo local (no usar en producción).
-- La cuenta no tiene token: regístralo con `npm run cuenta:alta`.
insert into public.cuentas (ig_user_id, nombre, activa)
values ('17841400000000001', 'Cuenta de prueba', true)
on conflict (ig_user_id) do nothing;

insert into public.reglas (cuenta_id, reel_id, palabra_clave, mensaje, link, respuesta_publica)
select id, null, 'guia', '¡Hola {username}! Aquí tienes la guía: {link}', 'https://ejemplo.com/guia', '¡Te lo mandé por DM, {username}!'
from public.cuentas where ig_user_id = '17841400000000001';
