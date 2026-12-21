// Child of the benchmark only. The parent allocates the disposable schema and passes the URL over IPC.
import { build } from '../app.js';
if (!process.send) throw Error('Start this worker through npm run bench');
process.once('message', async (url) => {
  const app = await build({ demo: true, url, testing: true });
  let closing = false;
  async function close() {
    if (closing) return;
    closing = true;
    // The benchmark has consumed every response. Close even HTTP sockets left
    // connected with no request by the client's connection pool.
    app.server.closeAllConnections();
    await app.close();
    if (process.connected) process.disconnect();
  }
  process.once('disconnect', close);
  process.once('message', close);
  process.send(await app.listen({ host: '127.0.0.1', port: 0 }));
});
