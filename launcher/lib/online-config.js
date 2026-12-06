'use strict';
// Configuracion publica de Vesperal Online (ONLINE.md, seccion 2). Son los mismos valores que game/online/config.lua.
// ANON_KEY es la clave PUBLISHABLE (sb_publishable_..., equivale a la anon de antes): es publica por diseno y va en el cliente.
// NUNCA pongas aqui la clave secreta (sb_secret_...) ni la service_role ni ningun otro secreto.
// Las claves nuevas no son JWT: van solo en la cabecera `apikey`; en `Authorization: Bearer` solo va el access_token del usuario.
// Mientras URL o ANON_KEY esten vacios, el launcher no muestra nada de cuenta ni de amigos.
module.exports = {
  URL: 'https://lrexctfwxiuebrnzwyha.supabase.co',
  ANON_KEY: 'sb_publishable_WsjYtfhs6kliZKObQztY1g_gPXZbiY7',
};
