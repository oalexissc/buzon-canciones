// Lee las canciones de una playlist PÚBLICA leyendo su página web (sin credenciales).
// La API oficial de Spotify ya no deja leer playlists ajenas, por eso se usa este camino.
const { httpError, roomFromReq, parseMusicUrl, safeUrl, clip } = require('./_lib');

const MAX_TRACKS = Math.min(parseInt(process.env.MAX_TRACKS || '25', 10) || 25, 50);
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

// Busca en profundidad la primera propiedad con ese nombre dentro de un JSON.
function findKey(node, key, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 12) return undefined;
  if (Array.isArray(node[key])) return node[key];
  for (const v of Object.values(node)) {
    const found = findKey(v, key, depth + 1);
    if (found) return found;
  }
  return undefined;
}
function findEntity(node, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 12) return undefined;
  if (Array.isArray(node.trackList)) return node;
  for (const v of Object.values(node)) {
    const found = findEntity(v, depth + 1);
    if (found) return found;
  }
  return undefined;
}

async function fromSpotify(u) {
  const m = u.pathname.match(/playlist\/([A-Za-z0-9]+)/);
  if (!m) throw httpError(400, 'Ese link de Spotify no parece una playlist.');
  const r = await fetch(`https://open.spotify.com/embed/playlist/${m[1]}`, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'es' },
  });
  if (!r.ok) throw httpError(422, 'No pude abrir esa playlist. Revisa que sea pública.');
  const html = await r.text();
  const script = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!script) throw httpError(502, 'Spotify cambió su página y no pude leer la playlist.');
  let entity;
  try {
    entity = findEntity(JSON.parse(script[1]));
  } catch {
    entity = undefined;
  }
  if (!entity || !entity.trackList.length) {
    throw httpError(422, 'No encontré canciones en esa playlist. Tiene que ser pública y no estar vacía.');
  }
  const tracks = entity.trackList
    .map((t) => {
      const id = typeof t.uri === 'string' && t.uri.startsWith('spotify:track:') ? t.uri.split(':')[2] : null;
      return id ? { title: clip(t.title, 200), artist: clip(t.subtitle, 200), url: `https://open.spotify.com/track/${id}` } : null;
    })
    .filter(Boolean);
  const cover = entity.coverArt && entity.coverArt.sources && entity.coverArt.sources[0];
  return {
    title: clip(entity.name || entity.title || 'Playlist de Spotify', 200),
    thumbnail: safeUrl(cover && cover.url),
    source: 'spotify',
    total: tracks.length,
    tracks,
  };
}

async function fromApple(u) {
  const r = await fetch(u.toString(), { headers: { 'User-Agent': UA, 'Accept-Language': 'es' } });
  if (!r.ok) throw httpError(422, 'No pude abrir esa playlist. Revisa que sea pública.');
  const html = await r.text();
  const blocks = [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)];
  let data;
  for (const b of blocks) {
    try {
      const j = JSON.parse(b[1]);
      if (findKey(j, 'track')) {
        data = j;
        break;
      }
    } catch {
      /* siguiente bloque */
    }
  }
  const raw = data && findKey(data, 'track');
  if (!raw || !raw.length) {
    throw httpError(422, 'No encontré canciones en esa playlist. Tiene que ser pública y no estar vacía.');
  }
  const tracks = raw
    .map((t) => {
      const url = safeUrl(t.url);
      const artist = t.byArtist ? (Array.isArray(t.byArtist) ? t.byArtist[0] : t.byArtist) : null;
      return url ? { title: clip(t.name, 200), artist: clip((artist && artist.name) || '', 200), url } : null;
    })
    .filter(Boolean);
  const og = html.match(/<meta property="og:image" content="([^"]+)"/);
  return {
    title: clip(data.name || 'Playlist de Apple Music', 200),
    thumbnail: safeUrl(og && og[1]),
    source: 'apple',
    total: tracks.length,
    tracks,
  };
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido.' });
  if (!roomFromReq(req)) {
    return res.status(401).json({ error: 'Falta el código secreto (mínimo 4 caracteres).' });
  }
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const u = parseMusicUrl(body.url);
    if (!u || !/\/playlist\//.test(u.pathname)) {
      throw httpError(400, 'Ese link no es una playlist de Spotify o Apple Music.');
    }
    const result = u.hostname.includes('spotify') ? await fromSpotify(u) : await fromApple(u);
    const truncated = result.tracks.length > MAX_TRACKS;
    result.tracks = result.tracks.slice(0, MAX_TRACKS);
    return res.status(200).json({
      playlist: { ...result, truncated, sourceUrl: u.toString() },
      // Pausa entre canciones para no saturar a iTunes/Spotify.
      delayMs: result.source === 'apple' ? (process.env.SPOTIFY_CLIENT_ID ? 1000 : 200) : 3200,
    });
  } catch (e) {
    return res.status(e.status || 500).json({ error: e.message || 'No pude leer la playlist.' });
  }
};
