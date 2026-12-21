import pg from 'pg';

// Broadcast only an invalidation. Every message body still passes through the authenticated alerts API.
export async function live(app, store, url) {
  await app.sql(`
    CREATE OR REPLACE FUNCTION courtyard_gate_change() RETURNS trigger LANGUAGE plpgsql AS $courtyard$
    BEGIN
      PERFORM pg_notify('courtyard_change','desk-' || NEW.site_id);
      RETURN NULL;
    END $courtyard$;
    CREATE OR REPLACE TRIGGER courtyard_update_gate AFTER INSERT OR UPDATE ON gate_passes
      FOR EACH ROW EXECUTE FUNCTION courtyard_gate_change();`);
  const channels = new Map();
  function publish(payload) {
    const recipients = channels.get(payload);
    if (!recipients) return;
    for (const response of recipients) {
      if (payload.startsWith('session-')) response.end('event: expired\ndata: refresh\n\n');
      else if (
        !response.write(
          payload.startsWith('desk-') ? 'event: gate\ndata: refresh\n\n' : 'data: refresh\n\n',
        )
      )
        response.end();
    }
  }
  let stopped = false,
    client,
    retry,
    unlisten;
  const active = new Set();
  async function listen() {
    const connection = new pg.Client({
      connectionString: url,
      connectionTimeoutMillis: 5000,
      keepAlive: true,
    });
    client = connection;
    function disconnected() {
      if (stopped || connection !== client) return;
      client = null;
      for (const stream of active) stream.end();
      retry = setTimeout(listen, 3000);
    }
    connection.on('error', () => connection.end().catch(() => {}));
    connection.on('end', disconnected);
    connection.on('notification', (event) => publish(event.payload));
    try {
      await connection.connect();
      await connection.query('LISTEN courtyard_change');
    } catch {
      disconnected();
      await connection.end().catch(() => {});
    }
  }
  if (url) await listen();
  else unlisten = await store.listen('courtyard_change', publish);
  app.get('/api/alerts/live', { exposeHeadRoute: false }, async (req, reply) => {
    const { site_id, unit_id, role } = req.user;
    const topics = ['site-' + site_id, 'session-' + req.sessionKey];
    if (role === 'resident') topics.push('unit-' + unit_id);
    if (role === 'guard' || role === 'admin') topics.push('desk-' + site_id);
    reply.hijack();
    const out = reply.raw;
    const expire = setTimeout(
      () => out.end('event: expired\ndata: refresh\n\n'),
      Math.max(0, new Date(req.sessionExpires) - Date.now()),
    );
    out.on('close', () => clearTimeout(expire));
    out.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
    });
    if (url && !client) return out.end('retry: 5000\n\n');
    active.add(out);
    for (const key of topics) {
      if (!channels.has(key)) channels.set(key, new Set());
      channels.get(key).add(out);
    }
    out.on('close', () => {
      active.delete(out);
      for (const key of topics) {
        const listeners = channels.get(key);
        listeners.delete(out);
        if (!listeners.size) channels.delete(key);
      }
    });
    out.write('retry: 4000\nevent: ready\ndata: ready\n\n');
  });
  const tick = setInterval(() => {
    for (const stream of active) if (!stream.write(': keep-alive\n\n')) stream.end();
  }, 20000);
  tick.unref();
  app.addHook('preClose', async () => {
    stopped = true;
    clearTimeout(retry);
    clearInterval(tick);
    for (const stream of active) stream.end();
    if (client) await client.end();
    if (unlisten) await unlisten();
  });
}
