'use strict';
// Configuracion publica de Vesperal Online (ONLINE.md, seccion 2). Son los mismos valores que game/online/config.lua.
// La clave anon es publica por diseno: va en el cliente. NUNCA pongas aqui la service_role ni ningun otro secreto.
// Mientras URL o ANON_KEY esten vacios, el launcher no muestra nada de cuenta ni de amigos.
module.exports = {
  URL: '',        // por ejemplo https://xxxxxxxx.supabase.co (sin barra final)
  ANON_KEY: '',   // clave anon (publica) del proyecto
};
