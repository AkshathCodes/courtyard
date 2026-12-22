import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import serve from '@fastify/static';
import QRCode from 'qrcode';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { connect } from './api/database.js';
import { live } from './api/live.js';
import { identity } from './api/identity.js';
import * as gate from './api/gate.js';
import * as bills from './api/bills.js';
import * as community from './api/community.js';
import * as amenities from './api/amenities.js';
import * as help from './api/help.js';

const modules = [gate, bills, community, amenities, help];
const root = import.meta.dirname;
async function seed(db) {
  await db.query("INSERT INTO sites(name) VALUES('Maple Heights'),('Lakeview')");
  await db.query("INSERT INTO units(site_id,label) VALUES(1,'A-402'),(1,'B-101'),(2,'C-201')");
  const names = ['Mira Shah', 'Dev Rao', 'Alex Park', 'Sam Lee', 'Kai Chen'];
  for (const [i, name] of names.entries())
    await db.query('INSERT INTO users(name,email) VALUES($1,$2)', [
      name,
      'demo' + (i + 1) + '@example.test',
    ]);
  await db.query(`INSERT INTO memberships(user_id,unit_id,role,listed) VALUES
    (1,1,'resident',true),(1,3,'resident',false),(2,1,'admin',true),(3,1,'guard',true),
    (4,1,'staff',true),(5,2,'resident',true)`);
  for (const mod of modules) await mod.seed(db);
  await db.query(`INSERT INTO alerts(site_id,unit_id,message,page) VALUES
    (1,NULL,'The community garden is open for the season.','community'),
    (1,1,'A parcel is waiting at the front desk.','gate')`);
  const bill = (
    await db.query(`INSERT INTO bills(unit_id,period,due_date,total_cents)
    VALUES(1,to_char(now(),'Month YYYY'),CURRENT_DATE+10,14800) RETURNING id`)
  ).rows[0];
  await db.query(
    `INSERT INTO bill_items(bill_id,description,quantity,unit_cents,total_cents)
    VALUES($1,'Association dues',1,12000,12000),($1,'Water and utilities',1,2800,2800)`,
    [bill.id],
  );
}

export async function build({
  demo = false,
  url,
  dataDir,
  publicUrl,
  trustProxy = false,
  testing = false,
} = {}) {
  const app = Fastify({ bodyLimit: 1450000, trustProxy });
  const store = await connect({ url, dataDir });
  app.addHook('onClose', async () => store.close());
  Object.assign(app, {
    demo,
    publicUrl,
    db: store.db,
    sql: store.sql,
    tx: store.tx,
    fail(statusCode, message) {
      throw Object.assign(new Error(message), { statusCode });
    },
    allow(req, ...roles) {
      if (!roles.includes(req.user.role)) app.fail(403, 'Access denied');
    },
    notify(db, site, unit, message, page) {
      return db.query('INSERT INTO alerts(site_id,unit_id,message,page) VALUES($1,$2,$3,$4)', [
        site,
        unit,
        message,
        page,
      ]);
    },
  });
  app.setErrorHandler((e, req, reply) => {
    if (e.code === '23505') return reply.code(409).send({ error: 'This record already exists' });
    if (/^22|^2350[23]/.test(e.code)) return reply.code(400).send({ error: 'Invalid field value' });
    const status = e.statusCode || 500;
    if (status >= 500 && status !== 503)
      console.error(req.routeOptions.url, e.code || e.name, testing ? e.message : '');
    reply.code(status).send({ error: status === 500 ? 'Unexpected server error' : e.message });
  });
  app.addHook('onRequest', async (req, reply) => {
    reply
      .header('X-Content-Type-Options', 'nosniff')
      .header('Referrer-Policy', 'no-referrer')
      .header(
        'Content-Security-Policy',
        "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      );
    if (req.url.startsWith('/api/')) reply.header('Cache-Control', 'no-store');
  });
  await app.register(cookie);
  if (!testing) await app.register(rateLimit, { global: false });
  app.decorateRequest('rawBody', null);
  const parse = app.getDefaultJsonParser('error', 'error');
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (req, buf, done) => {
    if (req.routeOptions.url === '/api/bills/webhook') req.rawBody = buf;
    parse(req, buf.toString(), done);
  });
  await app.sql(await readFile(join(root, 'api/schema.sql'), 'utf8'));
  identity(app);
  for (const mod of modules) await mod.install(app);
  await live(app, store, url);
  await app.tx(async (db) => {
    const first = await db.query(
      'INSERT INTO instance VALUES(true,$1) ON CONFLICT DO NOTHING RETURNING demo',
      [demo],
    );
    if (first.rows.length && demo) await seed(db);
    if (!first.rows.length && (await db.query('SELECT demo FROM instance')).rows[0].demo !== demo)
      throw Error('Demo mode requires an isolated database');
  });
  app.get('/api/qr', async (req, reply) => {
    const value = req.query.text;
    if (typeof value !== 'string' || !value || value.length > 480) app.fail(400, 'QR content required');
    return reply.type('image/svg+xml').send(await QRCode.toString(value, { type: 'svg' }));
  });
  const files = {
    'lucide.js': 'lucide/dist/umd/lucide.min.js',
    'jsqr.js': 'jsqr/dist/jsQR.js',
    'dm-sans.woff2': '@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2',
    'manrope.woff2': '@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2',
  };
  for (const [route, file] of Object.entries(files)) {
    const bytes = await readFile(join(root, 'node_modules', file));
    app.get('/' + route, async (req, reply) =>
      reply
        .type(route.endsWith('js') ? 'text/javascript' : 'font/woff2')
        .header('Cache-Control', 'public, max-age=86400')
        .send(bytes),
    );
  }
  await app.register(serve, { root: join(root, 'web') });
  return app;
}
