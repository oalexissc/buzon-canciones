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

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

/* ---------- comparar títulos y artistas ---------- */
function norm(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/\s[-–—]\s.*$/, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
function firstArtist(a) {
  return norm(String(a || '').split(/,|&| feat\.?| ft\.?| x /i)[0]);
}
// Elige el resultado cuyo título y artista coinciden; si ninguno coincide, devuelve null.
function pickBest(cands, title, artist, getTitle, getArtist) {
  const t = norm(title);
  const a = firstArtist(artist);
  let best = null;
  let bestScore = 0;
  for (const c of cands || []) {
    const ct = norm(getTitle(c));
    const ca = norm(getArtist(c));
    if (!ct) continue;
    const artistOk = !a || ca.includes(a) || a.includes(ca);
    if (!artistOk) continue;
    const score = ct === t ? 3 : ct.includes(t) || t.includes(ct) ? 2 : 0;
    if (score > bestScore) {
      best = c;
      bestScore = score;
    }
  }
  return best;
}

/* ---------- Apple Music (API pública de iTunes, sin clave) ---------- */
async function itunes(path) {
  const r = await fetch(`https://itunes.apple.com/${path}`, { headers: { 'User-Agent': UA } });
  if (r.status === 429 || r.status === 403) {
    throw httpError(429, 'Demasiadas conversiones seguidas. Espera un minuto e intenta otra vez.');
  }
  if (!r.ok) throw httpError(502, 'Apple Music no respondió. Intenta de nuevo en un momento.');
  const d = await r.json();
  return d.results || [];
}
function cleanApple(url) {
  try {
    const u = new URL(url);
    u.searchParams.delete('uo');
    return u.toString();
  } catch {
    return null;
  }
}
function bigArt(url) {
  return typeof url === 'string' ? url.replace(/\d+x\d+bb/, '600x600bb') : null;
}
function parseApple(u) {
  const parts = u.pathname.split('/').filter(Boolean);
  const country = /^[a-z]{2}$/.test(parts[0] || '') ? parts[0] : null;
  const i = u.searchParams.get('i');
  const last = parts[parts.length - 1] || '';
  return {
    country,
    id: i || (/^\d+$/.test(last) ? last : null),
    isSong: !!i || parts.includes('song'),
  };
}
async function lookupApple(ap, fallbackCountry) {
  if (!ap.id) throw httpError(400, 'Ese link de Apple Music no parece una canción ni un álbum.');
  const countries = [...new Set([ap.country || fallbackCountry, 'us'])];
  for (const c of countries) {
    const rows = await itunes(`lookup?id=${ap.id}&country=${c}`);
    const r = rows.find((x) => x.wrapperType === 'track' || x.wrapperType === 'collection');
    if (!r) continue;
    const isTrack = r.wrapperType === 'track';
    return {
      kind: isTrack ? 'song' : 'album',
      title: isTrack ? r.trackName : r.collectionName,
      artist: r.artistName || '',
      thumbnail: bigArt(r.artworkUrl100),
      apple_url: cleanApple(isTrack ? r.trackViewUrl : r.collectionViewUrl),
    };
  }
  throw httpError(422, 'No pude encontrar esa canción en Apple Music. Revisa que el link abra bien.');
}
async function searchApple(kind, title, artist, country) {
  const entity = kind === 'album' ? 'album' : 'song';
  for (const c of [...new Set([country, 'us'])]) {
    const rows = await itunes(
      `search?term=${encodeURIComponent(`${artist} ${title}`.trim())}&media=music&entity=${entity}&limit=10&country=${c}`
    );
    const hit = pickBest(rows, title, artist, (x) => x.trackName || x.collectionName, (x) => x.artistName);
    if (hit) return hit;
  }
  return null;
}

/* ---------- Spotify ---------- */
function findByUri(node, uri, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 14) return undefined;
  if (node.uri === uri && (node.name || node.title)) return node;
  for (const v of Object.values(node)) {
    const f = findByUri(v, uri, depth + 1);
    if (f) return f;
  }
  return undefined;
}
// Lee título, artista y portada desde la página pública (sin credenciales).
async function spotifyMeta(type, id) {
  try {
    const r = await fetch(`https://open.spotify.com/embed/${type}/${id}`, { headers: { 'User-Agent': UA } });
    if (r.ok) {
      const html = await r.text();
      const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
      const e = m && findByUri(JSON.parse(m[1]), `spotify:${type}:${id}`);
      if (e) {
        const artist =
          (Array.isArray(e.artists) && e.artists.map((a) => a.name).filter(Boolean).join(', ')) || e.subtitle || '';
        const cover = e.coverArt && e.coverArt.sources && e.coverArt.sources[0];
        if ((e.name || e.title) && artist) {
          return { title: e.name || e.title, artist, thumbnail: safeUrl(cover && cover.url) };
        }
      }
    }
  } catch {
    /* se intenta el plan B */
  }
  try {
    const r = await fetch(`https://open.spotify.com/${type}/${id}`, { headers: { 'User-Agent': UA } });
    if (r.ok) {
      const html = await r.text();
      const t = html.match(/<meta property="og:title" content="([^"]+)"/);
      const d = html.match(/<meta property="og:description" content="([^"]+)"/);
      const img = html.match(/<meta property="og:image" content="([^"]+)"/);
      const artist = d && d[1].split('·')[0].trim();
      if (t && artist) return { title: t[1], artist, thumbnail: safeUrl(img && img[1]) };
    }
  } catch {
    /* sin datos */
  }
  throw httpError(422, 'No pude leer los datos de esa canción de Spotify. Revisa que el link abra bien.');
}

let tokenCache = { token: null, exp: 0 };
async function spotifyToken() {
  const id = process.env.SPOTIFY_CLIENT_ID;
  const secret = process.env.SPOTIFY_CLIENT_SECRET;
  if (!id || !secret) return null;
  if (tokenCache.token && Date.now() < tokenCache.exp) return tokenCache.token;
  const r = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });
  if (!r.ok) return null;
  const d = await r.json();
  tokenCache = { token: d.access_token, exp: Date.now() + (d.expires_in - 60) * 1000 };
  return tokenCache.token;
}
// Búsqueda exacta en Spotify. Solo funciona si hay credenciales; si no, devuelve null.
async function searchSpotify(kind, title, artist) {
  try {
    const token = await spotifyToken();
    if (!token) return null;
    const type = kind === 'album' ? 'album' : 'track';
    const q = `${type}:${title} artist:${firstArtist(artist)}`;
    const r = await fetch(`https://api.spotify.com/v1/search?q=${encodeURIComponent(q)}&type=${type}&limit=10`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!r.ok) return null;
    const d = await r.json();
    const items = ((type === 'album' ? d.albums : d.tracks) || {}).items || [];
    const hit = pickBest(items, title, artist, (x) => x.name, (x) => (x.artists || []).map((a) => a.name).join(' '));
    return (hit && hit.external_urls && hit.external_urls.spotify) || null;
  } catch {
    return null;
  }
}
function spotifySearchLink(title, artist) {
  return `https://open.spotify.com/search/${encodeURIComponent(`${artist} ${title}`.trim())}`;
}

/* ---------- conversión Spotify <-> Apple Music ---------- */
// hint = { title, artist } permite saltarse la lectura de datos (se usa en playlists).
async function resolveLink(rawUrl, hint = {}) {
  const u = parseMusicUrl(rawUrl);
  if (!u) {
    throw httpError(
      400,
      'Ese link no es de Spotify ni de Apple Music. Cópialo desde el botón Compartir de la canción.'
    );
  }
  if (/\/playlist\//.test(u.pathname)) {
    throw httpError(400, 'Las playlists se importan por otro camino. Pega el link otra vez.');
  }
  const country = (process.env.COUNTRY || 'EC').toLowerCase();
  const hasHint = !!(hint.title && hint.artist);

  if (u.hostname.includes('spotify')) {
    const m = u.pathname.match(/\/(track|album)\/([A-Za-z0-9]+)/);
    if (!m) throw httpError(400, 'Ese link de Spotify no es una canción ni un álbum.');
    const kind = m[1] === 'album' ? 'album' : 'song';
    const meta = hasHint ? { title: hint.title, artist: hint.artist, thumbnail: null } : await spotifyMeta(m[1], m[2]);
    const apple = await searchApple(kind, meta.title, meta.artist, country);
    return {
      kind,
      title: meta.title,
      artist: meta.artist,
      thumbnail: meta.thumbnail || bigArt(apple && apple.artworkUrl100),
      spotify_url: `https://open.spotify.com/${m[1]}/${m[2]}`,
      apple_url: apple ? cleanApple(apple.trackViewUrl || apple.collectionViewUrl) : null,
      page_url: null,
    };
  }

  const ap = parseApple(u);
  let meta;
  if (hasHint) {
    meta = { kind: ap.isSong ? 'song' : 'album', title: hint.title, artist: hint.artist, thumbnail: null, apple_url: cleanApple(u.toString()) };
  } else {
    meta = await lookupApple(ap, country);
  }
  const exact = await searchSpotify(meta.kind, meta.title, meta.artist);
  return {
    kind: meta.kind,
    title: meta.title,
    artist: meta.artist,
    thumbnail: meta.thumbnail,
    apple_url: meta.apple_url,
    // Sin credenciales de Spotify no hay búsqueda exacta: se deja un link que abre la búsqueda ya escrita.
    spotify_url: exact || spotifySearchLink(meta.title, meta.artist),
    page_url: null,
  };
}

module.exports = { httpError, roomFromReq, clip, safeUrl, parseMusicUrl, sb, resolveLink, norm, pickBest };
