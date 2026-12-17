// Envía una notificación a la OTRA persona del buzón (nunca rompe la acción principal si algo falla).
// Los archivos que empiezan con "_" no se exponen como rutas en Vercel.
const { sb } = require('./_lib');

async function notifyOther(room, fromWho, payload) {
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return; // avisos sin configurar: no pasa nada
  try {
    const webpush = require('web-push');
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:buzon@example.com', pub, priv);
    const subs = await sb(`push_subscriptions?room=eq.${room}&who=neq.${fromWho}&select=endpoint,subscription`);
    await Promise.allSettled(
      (subs || []).map(async (s) => {
        try {
          await webpush.sendNotification(s.subscription, JSON.stringify(payload), { TTL: 86400 });
        } catch (e) {
          // 404 / 410: el celular ya no recibe avisos en ese enlace; se borra para no insistir
          if (e && (e.statusCode === 404 || e.statusCode === 410)) {
            await sb(`push_subscriptions?endpoint=eq.${encodeURIComponent(s.endpoint)}`, {
              method: 'DELETE',
              headers: { Prefer: 'return=minimal' },
            });
          }
        }
      })
    );
  } catch (e) {
    /* los avisos son un extra: si fallan, la canción o el comentario igual se guardan */
  }
}

module.exports = { notifyOther };
