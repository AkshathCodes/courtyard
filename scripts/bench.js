// Isolated synthetic data. Use only a disposable PostgreSQL instance.
import pg from 'pg';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { build } from '../app.js';
import assert from 'node:assert/strict';

const source = process.env.BENCH_DATABASE_URL;
if (!source) throw Error('Set BENCH_DATABASE_URL to a disposable PostgreSQL database');
const schema = 'bench_' + randomUUID().replaceAll('-', '');
const client = new pg.Client({ connectionString: source });
await client.connect();
await client.query('CREATE SCHEMA ' + schema);
let app, replica;
try {
  const url = new URL(source);
  url.searchParams.set('options', '-c search_path=' + schema);
  app = await build({ demo: true, url: String(url), testing: true });
  const db = app.db;
  const residents = 200000,
    concurrent = 40,
    requests = 4000;
  await db.query(`INSERT INTO sites(name) SELECT 'Building '||i FROM generate_series(1,200) i;
    INSERT INTO units(site_id,label) SELECT 3+(i-1)/1000, 'U'||i FROM generate_series(1,200000) i;
    INSERT INTO users(email,name) SELECT 'u'||i||'@example.test','Resident '||i FROM generate_series(1,200000) i;
    INSERT INTO memberships(user_id,unit_id,role) SELECT i+5,i+3,'resident' FROM generate_series(1,200000) i;
    INSERT INTO bills(unit_id,period,due_date,total_cents) SELECT i+3,'Current',CURRENT_DATE+7,5000 FROM generate_series(1,200000) i;
    INSERT INTO alerts(site_id,unit_id,message,page) SELECT site_id,id,'Invoice available','bills' FROM units WHERE id>3;
    INSERT INTO community_notices(site_id,title,body,created_by)
      SELECT id,'Building notice','Planned repairs',2 FROM sites WHERE id>2;
    INSERT INTO sessions(token,user_id,unit_id,expires)
      SELECT encode(sha256(('bench-'||i)::bytea),'hex'),i+5,i+3,now()+interval '1 hour' FROM generate_series(1,200000) i;`);
  for (const table of [
    'users',
    'sessions',
    'units',
    'sites',
    'memberships',
    'alerts',
    'bills',
    'community_notices',
  ])
    await db.query('ANALYZE ' + table);
  const origin = await app.listen({ host: '127.0.0.1', port: 0 });
  const paths = ['session', 'bills', 'alerts', 'community/notices'];
  async function read(i) {
    const id = 1 + ((i * 7919) % residents);
    const response = await fetch(origin + '/api/' + paths[i % 4], {
      headers: { cookie: 'courtyard=bench-' + id },
    });
    const body = await response.json();
    assert.equal(response.status, 200);
    if (i % 4 === 0) assert.equal(body.user.id, id + 5);
    else {
      assert.equal(body.length, 1);
      if (i % 4 === 1) assert.equal(body[0].unit_id, id + 3);
    }
  }
  await Promise.all(Array.from({ length: concurrent }, (_, i) => read(i)));
  const times = [];
  const start = performance.now();
  await Promise.all(
    Array.from({ length: concurrent }, async (_, worker) => {
      for (let i = worker; i < requests; i += concurrent) {
        const t = performance.now();
        await read(i);
        times.push(performance.now() - t);
      }
    }),
  );
  const seconds = (performance.now() - start) / 1000;
  times.sort((a, b) => a - b);
  const p = (q) => Math.round(times[Math.ceil(q * times.length) - 1]);
  console.log({
    postgres: (await db.query('SHOW server_version')).rows[0].server_version,
    residents,
    concurrent,
    requests,
    errors: 0,
    requestsPerSecond: Math.round(requests / seconds),
    p50_ms: p(0.5),
    p95_ms: p(0.95),
    p99_ms: p(0.99),
  });
  const session = await app.inject({
    url: '/api/demo',
    method: 'POST',
    payload: { id: 1 },
    headers: { 'x-courtyard': '1' },
  });
  replica = fork(new URL('./replica.js', import.meta.url));
  const ready = once(replica, 'message', { signal: AbortSignal.timeout(20000) });
  replica.send(String(url));
  const [second] = await ready;
  const headers = {
    cookie: 'courtyard=' + session.cookies[0].value,
    'x-courtyard': '1',
    'content-type': 'application/json',
  };
  const live = await fetch(second + '/api/alerts/live', { headers, signal: AbortSignal.timeout(12000) });
  const stream = live.body.pipeThrough(new TextDecoderStream()).getReader();
  try {
    assert.match((await stream.read()).value, /event: ready/);
    await app.notify(app.db, 1, 1, 'Interprocess notification', 'gate');
    assert.equal((await stream.read()).value, 'data: refresh\n\n');
    const alerts = await (await fetch(second + '/api/alerts', { headers })).json();
    assert.equal(alerts[0].message, 'Interprocess notification');
  } finally {
    await stream.cancel();
  }
  console.log('Two Node processes: shared session and live notification confirmed');
  const overlapping = await Promise.all(
    Array.from({ length: 24 }, (_, i) =>
      fetch((i % 2 ? second : origin) + '/api/bookings', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          amenity_id: 1,
          date: '2099-10-20',
          hour: 9 + (i % 2),
          duration: 2,
          weeks: 3,
        }),
      }),
    ),
  );
  assert.equal(overlapping.filter((r) => r.status === 200).length, 1);
  assert.equal(overlapping.filter((r) => r.status === 409).length, 23);
  await Promise.all(overlapping.map((r) => r.text()));
  const bookings = await db.query(
    "SELECT count(*)::int AS n FROM amenity_bookings WHERE booking_date BETWEEN '2099-10-20' AND '2099-11-03'",
  );
  assert.equal(bookings.rows[0].n, 3);
  console.log('24 overlapping series across two processes: 1 series of 3 saved, 23 conflicts');
  const outcomes = await Promise.all(
    Array.from({ length: 32 }, () =>
      app.inject({
        url: '/api/bookings',
        method: 'POST',
        headers: { 'x-courtyard': '1' },
        cookies: { courtyard: session.cookies[0].value },
        payload: { amenity_id: 1, date: '2099-09-10', hour: 8 },
      }),
    ),
  );
  assert.equal(outcomes.filter((x) => x.statusCode === 200).length, 1);
  assert.equal(outcomes.filter((x) => x.statusCode === 409).length, 31);
  console.log('32 simultaneous attempts: 1 booking, 31 conflicts');
} finally {
  try {
    if (replica?.connected) {
      const stopped = once(replica, 'exit', { signal: AbortSignal.timeout(12000) });
      replica.send('stop');
      const [code] = await stopped;
      assert.equal(code, 0);
    }
  } finally {
    if (replica?.connected) replica.kill();
    app?.server.closeAllConnections();
    await app?.close();
    await client.query('DROP SCHEMA ' + schema + ' CASCADE');
    await client.end();
    console.log('Cleaned up both processes and the benchmark schema');
  }
}
