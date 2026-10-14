// Utilidades compartidas. Los archivos que empiezan con "_" no se exponen como rutas en Vercel.
const crypto = require('crypto');

const ALLOWED_HOSTS = ['open.spotify.com', 'spotify.link', 'music.apple.com', 'itunes.apple.com'];

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

// El "código secreto" se convierte en una sala. En la base solo se guarda el hash, nunca el código.
function roomFromReq(req) {
  const raw = req.headers['x-code'];
  if (!raw) return null;
  let code;
  try {
    code = decodeURIComponent(raw).trim().toLowerCase();
  } catch {
    return null;
  }
  if (code.length < 4 || code.length > 64) return null;
  const salt = process.env.ROOM_SALT || 'buzon';
  return crypto.createHash('sha256').update(`${salt}:${code}`).digest('hex');
}

function clip(value, max) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}

function safeUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' ? u.toString().slice(0, 600) : null;
  } catch {
    return null;
  }
}

function parseMusicUrl(raw) {
  let u;
  try {
    u = new URL(String(raw || '').trim());
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\./, '');
  if (u.protocol !== 'https:' || !ALLOWED_HOSTS.includes(host)) return null;
  return u;
}

// Hablar con Supabase por REST usando la service key (solo vive en el servidor).
async function sb(path, opts = {}) {
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!base || !key) {
    throw httpError(500, 'Faltan las variables SUPABASE_URL y SUPABASE_SERVICE_KEY en Vercel.');
  }
  const r = await fetch(`${base}/rest/v1/${path}`, {
    ...opts,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...(opts.headers || {}),
    },
  });
  const text = await r.text();
  if (!r.ok) throw httpError(500, `Error de base de datos: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

async function resolvePlaylist(clean, isSpotify) {
  let title = isSpotify ? 'Playlist de Spotify' : 'Playlist de Apple Music';
  let thumbnail = null;
  if (isSpotify) {
    try {
      const r = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(clean)}`);
      if (r.ok) {
        const d = await r.json();
        if (d.title) title = d.title;
        thumbnail = d.thumbnail_url || null;
      }
    } catch {
      /* si falla el oEmbed, se guarda con el título genérico */
    }
  }
  return {
    kind: 'playlist',
    title,
    artist: isSpotify ? 'Playlist de Spotify' : 'Playlist de Apple Music',
    thumbnail,
    spotify_url: isSpotify ? clean : null,
    apple_url: isSpotify ? null : clean,
    page_url: null,
  };
}

// Canciones y álbumes: Odesli (song.link) devuelve el link en todas las plataformas.
async function resolveLink(rawUrl) {
  const u = parseMusicUrl(rawUrl);
  if (!u) {
    throw httpError(
      400,
      'Ese link no es de Spotify ni de Apple Music. Cópialo desde el botón Compartir de la canción.'
    );
  }
  const clean = u.toString();
  const isSpotify = u.hostname.includes('spotify');

  if (/\/playlist\//.test(u.pathname)) return resolvePlaylist(clean, isSpotify);

  const country = process.env.COUNTRY || 'EC';
  const api = `https://api.song.link/v1-alpha.1/links?url=${encodeURIComponent(clean)}&userCountry=${country}`;
  const r = await fetch(api);
  if (r.status === 429) {
    throw httpError(429, 'Demasiadas conversiones seguidas. Espera un minuto e intenta otra vez.');
  }
  if (!r.ok) {
    throw httpError(422, 'No pude encontrar esa canción. Revisa que el link abra bien y vuelve a intentar.');
  }
  const d = await r.json();
  const ent = (d.entitiesByUniqueId && d.entitiesByUniqueId[d.entityUniqueId]) || {};
  const links = d.linksByPlatform || {};
  return {
    kind: ent.type === 'album' ? 'album' : 'song',
    title: ent.title || 'Sin título',
    artist: ent.artistName || '',
    thumbnail: ent.thumbnailUrl || null,
    spotify_url: (links.spotify && links.spotify.url) || (isSpotify ? clean : null),
    apple_url: (links.appleMusic && links.appleMusic.url) || (isSpotify ? null : clean),
    page_url: d.pageUrl || null,
  };
}

module.exports = { httpError, roomFromReq, clip, safeUrl, sb, resolveLink };
