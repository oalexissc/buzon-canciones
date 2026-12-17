# Buzón de canciones 💌

Página para mandarse canciones, álbumes y playlists de Spotify y Apple Music. Se pega un link, se convierte para la otra app y queda en un feed compartido protegido con un código secreto.

## Cómo funciona

- `public/index.html`: toda la interfaz (diseño rosa/comic, tarjetas, reacciones, canción del día).
- `api/convert.js`: convierte el link entre Spotify y Apple Music (canciones y álbumes), sin servicios de terceros que puedan cerrar.
- `api/todos.js`: la lista compartida de cosas por hacer juntos.
- `public/img/`: los dibujos de Andreita y Osquitar (versión grande para la cabecera y versión pequeña para los avatares).
- `api/playlist.js`: lee las canciones de una playlist pública (Spotify o Apple Music) para convertirlas una por una.
- `api/push.js` y `api/_push.js`: registran los celulares y envían los avisos.
- `public/sw.js`, `public/manifest.json` y `public/icons/`: lo que convierte la página en app y muestra las notificaciones.
- `api/feed.js`: lista, agrega, reacciona, fija y borra. Es lo único que habla con la base de datos.
- `supabase.sql`: crea la tabla.

## Cabecera animada y lista por hacer

- Andreita lanza un beso (salen corazones) y Osquitar guiña un ojo, cada 7 segundos y cada vez que se les toca. Con "reducir movimiento" activado en el celular, no se mueven solos.
- Los avatares de las tarjetas y comentarios usan sus mismos dibujos: Osquitar es Sapito y Andreita es Sapita.
- La pestaña **Por hacer juntos** es una lista compartida: ustedes agregan sus actividades manualmente, pueden marcarlas como hechas y cada una muestra quién la agregó y quién la completó. Para que funcione hay que correr en Supabase el bloque `todos` de `supabase.sql`.

## Cómo convierte (importante)

Odesli/song.link cerró su API pública el 31 de julio de 2026, así que esta versión no la usa.

- **Spotify a Apple Music:** lee el título y el artista de la página pública de Spotify y busca la canción en la API pública de Apple (iTunes). Resultado: link exacto de Apple Music.
- **Apple Music a Spotify:** lee los datos con la API pública de Apple. Spotify ya no permite buscar canciones sin credenciales, así que por defecto el botón dice **"Buscar en Spotify"** y abre Spotify con la canción ya escrita (hay que tocar el primer resultado).
- **Para que Apple a Spotify sea exacto:** crea una app en https://developer.spotify.com/dashboard (Spotify exige que la cuenta dueña sea Premium) y agrega en Vercel `SPOTIFY_CLIENT_ID` y `SPOTIFY_CLIENT_SECRET`. Si Spotify rechaza la búsqueda, la página vuelve sola al botón "Buscar en Spotify".
- La coincidencia se hace por título y artista, así que en canciones muy raras puede no encontrarse la versión exacta.

## Playlists

Ni Spotify ni Apple Music ofrecen un link de playlist equivalente en la otra app, así que la playlist se guarda como **lista de canciones, cada una con su botón de Spotify y de Apple Music**. Así ella abre cada tema directo en su app, sin salir del buzón.

- Funciona con playlists **públicas**. Las que arma Spotify solo para ti (Discover Weekly, etc.) no.
- Se convierten las primeras 25 canciones (`MAX_TRACKS`, máximo 50).
- Una playlist de Spotify tarda unos 80 segundos (25 canciones con pausas para no saturar a Apple); una de Apple Music es casi instantánea. La página muestra el avance.
- Se lee la página pública de la playlist, no la API oficial: Spotify desde febrero de 2026 solo deja leer playlists propias. Si Spotify o Apple cambian su página, esta parte puede dejar de funcionar y mostrará un mensaje de error.
- Crear una playlist real dentro de Apple Music requeriría una cuenta de desarrollador de pago de Apple, por eso no se hace.

Las personas se eligen entre **Sapito** y **Sapita**; cada una tiene su avatar.

## Avisos en el celular (notificaciones)

Cuando una persona deja una canción, un comentario o una actividad nueva (o marca una como hecha), a la **otra** le llega una notificación al celular. Las reacciones no avisan, para no llenar el celular.

Funciona con Web Push y una PWA (la página instalada como app). No usa servicios de pago.

1. **Genera las claves VAPID** (una sola vez), en la terminal del proyecto: `npx web-push generate-vapid-keys`. Imprime una clave pública y una privada.
2. **Agrega en Vercel** (Settings > Environment Variables) y vuelve a desplegar:

| Variable | Valor |
|---|---|
| `VAPID_PUBLIC_KEY` | la clave pública |
| `VAPID_PRIVATE_KEY` | la clave privada (secreta, no la compartas) |
| `VAPID_SUBJECT` | `mailto:tu-correo@ejemplo.com` (un correo tuyo real) |

3. **Corre en Supabase** el bloque `push_subscriptions` de `supabase.sql`.
4. **Cada persona** abre el buzón en su celular y toca **Activar avisos**:
   - **Android:** funciona en Chrome o Samsung Internet. Conviene instalarlo (menú > Instalar app o Añadir a pantalla de inicio).
   - **iPhone (iOS 16.4 o más):** es obligatorio tocar Compartir > **Añadir a pantalla de inicio**, abrir el buzón desde ese ícono y recién ahí activar los avisos.
   - Dentro de WhatsApp o Instagram no funciona: hay que abrir el link en el navegador.

El aviso se manda desde las funciones de Vercel (`api/_push.js`), justo después de guardar. Si una persona cambia de nombre o de código, su celular deja de recibir los avisos anteriores.

## Instalación (unos 15 minutos, todo gratis)

### 1. Base de datos (Supabase)
1. Crea un proyecto en https://supabase.com.
2. Ve a **SQL Editor**, pega el contenido de `supabase.sql` y presiona **Run**. (Si ya lo habías corrido antes, corre solo las dos últimas líneas, las que dicen `alter table songs add column...`)
3. Ve a **Project Settings > API** y copia:
   - **Project URL**
   - la clave **service_role** (es secreta: no la pongas en el código ni la compartas)

### 2. Publicar (Vercel)
1. Sube esta carpeta a un repositorio de GitHub (o usa `npx vercel` desde la carpeta).
2. En https://vercel.com elige **Add New > Project** e importa el repositorio. No cambies la configuración de build.
3. Antes de desplegar, agrega estas **Environment Variables**:

| Variable | Valor |
|---|---|
| `SUPABASE_URL` | el Project URL |
| `SUPABASE_SERVICE_KEY` | la clave service_role |
| `ROOM_SALT` | (opcional) una palabra cualquiera para reforzar el código |
| `COUNTRY` | (opcional) país para los links, por defecto `EC` |
| `SPOTIFY_CLIENT_ID` y `SPOTIFY_CLIENT_SECRET` | (opcionales) hacen exacta la conversión de Apple Music a Spotify |
| `MAX_TRACKS` | (opcional) canciones por playlist, por defecto 25 |

4. Presiona **Deploy** y abre el link que te da Vercel.

### 3. Usarlo
1. Entra, inventa un código secreto largo (por ejemplo una frase) y escribe tu nombre.
2. Elige Sapito o Sapita. Pásale a ella el link de la página y el código por mensaje. Tiene que escribirlo exactamente igual.
3. Pega un link, escribe una dedicatoria, presiona **Convertir** y luego **Enviar al buzón**.

## Probarlo en tu computador

```
npm i -g vercel
vercel dev
```
Crea un archivo `.env` con las variables de arriba antes de correrlo.

## Cosas que conviene saber

- **Los avisos solo llegan si activaste las notificaciones** en cada celular (ver la sección de avisos). Si no están activadas, queda el botón "Avisarle por WhatsApp" al enviar.
- **El código es la única llave.** Cualquiera que lo conozca ve el buzón. Usa uno largo y no lo compartas.
- Si cada uno escribe un código distinto, verán buzones vacíos distintos. Es el primer lugar donde revisar si "no le llega nada".
- Apple limita las consultas a unas 20 por minuto desde la misma conexión. Para dos personas sobra; si pasa, la página espera y reintenta.
- El feed se actualiza solo cada 10 segundos.
- Los personajes (gatito con moño y héroe enmascarado) son ilustraciones originales inspiradas en ese estilo, no los diseños oficiales. Si quieres usar imágenes oficiales en algo privado, súbelas a `public/` y cámbialas en el CSS.
