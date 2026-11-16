const { httpError, roomFromReq, sb } = require('./_lib');

const AUTHORS = ['Sapito', 'Sapita'];
const DEFAULT_COLORS = {
  Sapito: { skinColor: '#f2c7a6', hairColor: '#26223e' },
  Sapita: { skinColor: '#f2c7a6', hairColor: '#26223e' },
};
const COLOR = /^#[0-9a-f]{6}$/i;

module.exports = async (req, res) => {
  const room = roomFromReq(req);
  if (!room) return res.status(401).json({ error: 'Falta el código secreto (mínimo 4 caracteres).' });

  try {
    if (req.method === 'GET') {
      const rows = await sb(`avatar_colors?room=eq.${room}&select=author,skin_color,hair_color`);
      const colors = {
        Sapito: { ...DEFAULT_COLORS.Sapito },
        Sapita: { ...DEFAULT_COLORS.Sapita },
      };
      for (const row of rows) {
        if (!AUTHORS.includes(row.author)) continue;
        if (COLOR.test(row.skin_color)) colors[row.author].skinColor = row.skin_color;
        if (COLOR.test(row.hair_color)) colors[row.author].hairColor = row.hair_color;
      }
      return res.status(200).json({ colors });
    }

    if (req.method !== 'POST') throw httpError(405, 'Método no permitido.');
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const author = AUTHORS.includes(body.author) ? body.author : null;
    const skinColor = typeof body.skinColor === 'string' ? body.skinColor : '';
    const hairColor = typeof body.hairColor === 'string' ? body.hairColor : '';
    if (!author || !COLOR.test(skinColor) || !COLOR.test(hairColor)) {
      throw httpError(400, 'Elige un personaje y colores de piel y cabello válidos.');
    }

    await sb('avatar_colors?on_conflict=room,author', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ room, author, skin_color: skinColor, hair_color: hairColor }),
    });
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(e.status || 500).json({ error: e.message || 'Algo salió mal. Intenta de nuevo.' });
  }
};
