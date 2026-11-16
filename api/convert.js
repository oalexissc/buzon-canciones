const { roomFromReq, resolveLink, clip } = require('./_lib');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido.' });
  if (!roomFromReq(req)) {
    return res.status(401).json({ error: 'Falta el código secreto (mínimo 4 caracteres).' });
  }
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const song = await resolveLink(body.url, { title: clip(body.title, 200), artist: clip(body.artist, 200) });
    return res.status(200).json({ song });
  } catch (e) {
    return res.status(e.status || 500).json({ error: e.message || 'No se pudo convertir el link.' });
  }
};
