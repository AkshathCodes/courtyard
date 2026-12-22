import { build } from './app.js';
import { reminders } from './api/reminders.js';
import { provision } from './api/identity.js';
const demo = process.argv.includes('--demo');
const url = demo ? undefined : process.env.DATABASE_URL;
const host = demo ? '127.0.0.1' : process.env.HOST || '127.0.0.1';
const publicUrl = demo ? undefined : process.env.PUBLIC_URL;
const external = !['127.0.0.1', 'localhost', '::1'].includes(host);
if (external && (!url || !publicUrl?.startsWith('https://')))
  throw Error('External hosting requires DATABASE_URL and an HTTPS PUBLIC_URL');
if (external && !process.env.TRUST_PROXY)
  throw Error('External hosting requires TRUST_PROXY, the IP address or CIDR of the HTTPS proxy');
const trustProxy = demo ? false : process.env.TRUST_PROXY || 'loopback';
const app = await build({ demo, url, dataDir: demo ? '.data/demo' : '.data/local', publicUrl, trustProxy });
if (process.argv[2] === 'provision') {
  console.log('Private admin invitation (48 hours):', await provision(app, ...process.argv.slice(3)));
  await app.close();
} else {
  const sweep = () => reminders(app.db).catch((e) => console.error('Reminder sweep failed', e.code));
  await sweep();
  const timer = setInterval(sweep, 15 * 60 * 1000);
  app.addHook('onClose', async () => clearInterval(timer));
  console.log(
    'Courtyard',
    demo ? '(local demo)' : '',
    await app.listen({ host, port: Number(process.env.PORT || 3000) }),
  );
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => app.close());
}
