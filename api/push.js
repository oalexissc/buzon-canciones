const { httpError, roomFromReq, sb } = require('./_lib');

const AUTHORS = ['Sapito', 'Sapita'];
// Solo se aceptan enlaces de los servicios de avisos de Google, Mozilla, Apple y Microsoft.
const PUSH_HOSTS = ['googleapis.com', 'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com'];

function validEndpoint(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && PUSH_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

module.exports = async (req, res) => {
  const room = roomFromReq(req);
  if (!room) return res.status(401).json({ error: 'Falta el código secreto (mínimo 4 caracteres).' });

  try {
    if (req.method === 'GET') {
      return res.status(200).json({ publicKey: process.env.VAPID_PUBLIC_KEY || null });
    }
    if (req.method !== 'POST') throw httpError(405, 'Método no permitido.');
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};

    if (body.action === 'subscribe') {
      const who = AUTHORS.includes(body.who) ? body.who : null;
      const sub = body.subscription || {};
      const keys = sub.keys || {};
      if (!who || !validEndpoint(sub.endpoint) || typeof keys.p256dh !== 'string' || typeof keys.auth !== 'string') {
        throw httpError(400, 'No pude registrar este celular para los avisos.');
      }
      await sb('push_subscriptions?on_conflict=endpoint', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({
          room,
          who,
          endpoint: sub.endpoint,
          subscription: { endpoint: sub.endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } },
        }),
      });
      return res.status(200).json({ ok: true });
    }

    if (body.action === 'unsubscribe') {
      if (typeof body.endpoint !== 'string' || !validEndpoint(body.endpoint)) throw httpError(400, 'Enlace inválido.');
      await sb(`push_subscriptions?endpoint=eq.${encodeURIComponent(body.endpoint)}&room=eq.${room}`, {
        method: 'DELETE',
        headers: { Prefer: 'return=minimal' },
      });
      return res.status(200).json({ ok: true });
    }

    throw httpError(400, 'Acción desconocida.');
  } catch (e) {
    return res.status(e.status || 500).json({ error: e.message || 'Algo salió mal. Intenta de nuevo.' });
  }
};
