const crypto = require('crypto');
const { httpError, roomFromReq, clip, safeUrl, sb } = require('./_lib');
const { notifyOther } = require('./_push');

const COLUMNS =
  'id,author,kind,title,artist,thumbnail,spotify_url,apple_url,page_url,note,tracks,comments,reactions,pinned,created_at';
const AUTHORS = ['Sapito', 'Sapita'];
const REACTIONS = ['corazon', 'telarana', 'audifonos'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_BODY = { headers: { Prefer: 'return=minimal' } };

function uuid(value) {
  if (typeof value !== 'string' || !UUID.test(value)) throw httpError(400, 'Identificador inválido.');
  return value;
}

function cleanTracks(list) {
  if (!Array.isArray(list)) return null;
  return list.slice(0, 50).map((t) => ({
    title: clip(t && t.title, 200),
    artist: clip(t && t.artist, 200),
    spotify_url: safeUrl(t && t.spotify_url),
    apple_url: safeUrl(t && t.apple_url),
  }));
}

module.exports = async (req, res) => {
  const room = roomFromReq(req);
  if (!room) return res.status(401).json({ error: 'Falta el código secreto (mínimo 4 caracteres).' });

  try {
    if (req.method === 'GET') {
      const songs = await sb(`songs?room=eq.${room}&select=${COLUMNS}&order=created_at.desc&limit=100`);
      return res.status(200).json({ songs });
    }

    if (req.method !== 'POST') throw httpError(405, 'Método no permitido.');
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};

    if (body.action === 'add') {
      const s = body.song || {};
      const kind = ['song', 'album', 'playlist'].includes(s.kind) ? s.kind : null;
      const author = AUTHORS.includes(body.author) ? body.author : null;
      const title = clip(s.title, 200);
      if (!kind || !author || !title) throw httpError(400, 'Falta información de la canción o elegir si eres Sapito o Sapita.');
      await sb('songs', {
        method: 'POST',
        ...NO_BODY,
        body: JSON.stringify({
          room,
          author,
          kind,
          title,
          artist: clip(s.artist, 200),
          thumbnail: safeUrl(s.thumbnail),
          spotify_url: safeUrl(s.spotify_url),
          apple_url: safeUrl(s.apple_url),
          page_url: safeUrl(s.page_url),
          note: clip(body.note, 140) || null,
          tracks: kind === 'playlist' ? cleanTracks(s.tracks) : null,
        }),
      });
      const label = { song: 'una canción', album: 'un álbum', playlist: 'una playlist' }[kind];
      const note = clip(body.note, 140);
      await notifyOther(room, author, {
        title: `${author} te dejó ${label} 🐸🎵`,
        body: `${title}${clip(s.artist, 200) ? ` — ${clip(s.artist, 200)}` : ''}${note ? `\n“${note}”` : ''}`,
        url: '/#songs',
        tag: 'song',
      });
      return res.status(200).json({ ok: true });
    }

    if (body.action === 'react') {
      const id = uuid(body.id);
      if (!REACTIONS.includes(body.reaction)) throw httpError(400, 'Reacción inválida.');
      const rows = await sb(`songs?id=eq.${id}&room=eq.${room}&select=reactions`);
      if (!rows.length) throw httpError(404, 'Esa canción ya no está en el buzón.');
      const reactions = rows[0].reactions || {};
      reactions[body.reaction] = (reactions[body.reaction] || 0) + 1;
      await sb(`songs?id=eq.${id}&room=eq.${room}`, {
        method: 'PATCH',
        ...NO_BODY,
        body: JSON.stringify({ reactions }),
      });
      return res.status(200).json({ ok: true });
    }

    if (body.action === 'comment') {
      const id = uuid(body.id);
      const author = AUTHORS.includes(body.author) ? body.author : null;
      const text = clip(body.text, 300);
      if (!author || !text) throw httpError(400, 'Escribe un comentario y elige si eres Sapito o Sapita.');
      const rows = await sb(`songs?id=eq.${id}&room=eq.${room}&select=comments,title`);
      if (!rows.length) throw httpError(404, 'Esa canción ya no está en el buzón.');
      const comments = Array.isArray(rows[0].comments) ? rows[0].comments : [];
      if (comments.length >= 50) throw httpError(400, 'Esta canción ya tiene muchos comentarios.');
      comments.push({ id: crypto.randomUUID(), author, text, created_at: new Date().toISOString() });
      await sb(`songs?id=eq.${id}&room=eq.${room}`, { method: 'PATCH', ...NO_BODY, body: JSON.stringify({ comments }) });
      await notifyOther(room, author, {
        title: `${author} comentó “${clip(rows[0].title, 60)}” 💬`,
        body: text,
        url: '/#songs',
        tag: 'comment',
      });
      return res.status(200).json({ ok: true });
    }

    if (body.action === 'uncomment') {
      const id = uuid(body.id);
      const rows = await sb(`songs?id=eq.${id}&room=eq.${room}&select=comments`);
      if (!rows.length) throw httpError(404, 'Esa canción ya no está en el buzón.');
      const comments = (Array.isArray(rows[0].comments) ? rows[0].comments : []).filter(
        (c) => !(c.id === body.commentId && c.author === body.author)
      );
      await sb(`songs?id=eq.${id}&room=eq.${room}`, { method: 'PATCH', ...NO_BODY, body: JSON.stringify({ comments }) });
      return res.status(200).json({ ok: true });
    }

    if (body.action === 'pin') {
      const id = uuid(body.id);
      const rows = await sb(`songs?id=eq.${id}&room=eq.${room}&select=pinned`);
      if (!rows.length) throw httpError(404, 'Esa canción ya no está en el buzón.');
      if (!rows[0].pinned) {
        await sb(`songs?room=eq.${room}&pinned=eq.true`, {
          method: 'PATCH',
          ...NO_BODY,
          body: JSON.stringify({ pinned: false }),
        });
      }
      await sb(`songs?id=eq.${id}&room=eq.${room}`, {
        method: 'PATCH',
        ...NO_BODY,
        body: JSON.stringify({ pinned: !rows[0].pinned }),
      });
      return res.status(200).json({ ok: true });
    }

    if (body.action === 'delete') {
      const id = uuid(body.id);
      await sb(`songs?id=eq.${id}&room=eq.${room}`, { method: 'DELETE', ...NO_BODY });
      return res.status(200).json({ ok: true });
    }

    throw httpError(400, 'Acción desconocida.');
  } catch (e) {
    return res.status(e.status || 500).json({ error: e.message || 'Algo salió mal. Intenta de nuevo.' });
  }
};
