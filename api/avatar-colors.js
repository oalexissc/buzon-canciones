const { httpError, roomFromReq, sb } = require('./_lib');

const AUTHORS = ['Sapito', 'Sapita'];
const DEFAULT_COLOR = '#1c2b6e';
const COLOR = /^#[0-9a-f]{6}$/i;

module.exports = async (req, res) => {
  const room = roomFromReq(req);
  if (!room) return res.status(401).json({ error: 'Falta el código secreto (mínimo 4 caracteres).' });

  try {
    if (req.method === 'GET') {
      const rows = await sb(`avatar_colors?room=eq.${room}&select=author,color`);
      const colors = { Sapito: DEFAULT_COLOR, Sapita: DEFAULT_COLOR };
      for (const row of rows) {
        if (AUTHORS.includes(row.author) && COLOR.test(row.color)) colors[row.author] = row.color;
      }
      return res.status(200).json({ colors });
    }

    if (req.method !== 'POST') throw httpError(405, 'Método no permitido.');
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const author = AUTHORS.includes(body.author) ? body.author : null;
    const color = typeof body.color === 'string' ? body.color : '';
    if (!author || !COLOR.test(color)) throw httpError(400, 'Elige un personaje y un color válido.');

    await sb('avatar_colors?on_conflict=room,author', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ room, author, color }),
    });
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(e.status || 500).json({ error: e.message || 'Algo salió mal. Intenta de nuevo.' });
  }
};
