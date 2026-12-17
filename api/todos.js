const { httpError, roomFromReq, clip, sb } = require('./_lib');
const { notifyOther } = require('./_push');

const AUTHORS = ['Sapito', 'Sapita'];
const COLUMNS = 'id,text,added_by,done,done_by,done_at,created_at';
const MAX_TODOS = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_BODY = { headers: { Prefer: 'return=minimal' } };

function uuid(value) {
  if (typeof value !== 'string' || !UUID.test(value)) throw httpError(400, 'Identificador inválido.');
  return value;
}

module.exports = async (req, res) => {
  const room = roomFromReq(req);
  if (!room) return res.status(401).json({ error: 'Falta el código secreto (mínimo 4 caracteres).' });

  try {
    if (req.method === 'GET') {
      const todos = await sb(`todos?room=eq.${room}&select=${COLUMNS}&order=created_at.asc&limit=${MAX_TODOS}`);
      return res.status(200).json({ todos });
    }

    if (req.method !== 'POST') throw httpError(405, 'Método no permitido.');
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const author = AUTHORS.includes(body.author) ? body.author : null;

    if (body.action === 'add') {
      const text = clip(body.text, 140);
      if (!author || !text) throw httpError(400, 'Escribe la actividad y elige si eres Sapito o Sapita.');
      const existing = await sb(`todos?room=eq.${room}&select=id&limit=${MAX_TODOS}`);
      if (existing.length >= MAX_TODOS) throw httpError(400, 'La lista ya está llena. Quita alguna actividad primero.');
      await sb('todos', {
        method: 'POST',
        ...NO_BODY,
        body: JSON.stringify({ room, text, added_by: author }),
      });
      await notifyOther(room, author, {
        title: `${author} agregó algo por hacer ✨`,
        body: text,
        url: '/#todos',
        tag: 'todo',
      });
      return res.status(200).json({ ok: true });
    }

    if (body.action === 'toggle') {
      const id = uuid(body.id);
      if (!author) throw httpError(400, 'Elige si eres Sapito o Sapita.');
      const rows = await sb(`todos?id=eq.${id}&room=eq.${room}&select=done,text`);
      if (!rows.length) throw httpError(404, 'Esa actividad ya no está en la lista.');
      const done = !rows[0].done;
      await sb(`todos?id=eq.${id}&room=eq.${room}`, {
        method: 'PATCH',
        ...NO_BODY,
        body: JSON.stringify({
          done,
          done_by: done ? author : null,
          done_at: done ? new Date().toISOString() : null,
        }),
      });
      if (done) {
        await notifyOther(room, author, {
          title: `${author} marcó algo como hecho 🎉`,
          body: rows[0].text,
          url: '/#todos',
          tag: 'todo-done',
        });
      }
      return res.status(200).json({ ok: true });
    }

    if (body.action === 'delete') {
      const id = uuid(body.id);
      await sb(`todos?id=eq.${id}&room=eq.${room}`, { method: 'DELETE', ...NO_BODY });
      return res.status(200).json({ ok: true });
    }

    throw httpError(400, 'Acción desconocida.');
  } catch (e) {
    return res.status(e.status || 500).json({ error: e.message || 'Algo salió mal. Intenta de nuevo.' });
  }
};
