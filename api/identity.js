import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
const derive = promisify(scrypt);
const secret = () => randomBytes(32).toString('base64url');
const digest = (value) => createHash('sha256').update(value).digest('hex');
const hash = (value, salt) => derive(value, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
const emailOf = (value) => (typeof value === 'string' ? value.trim().toLowerCase() : '');
const roleNames = ['resident', 'admin', 'guard', 'staff'];

export async function invite(db, email, role, unit, issuer) {
  const code = secret();
  await db.query('INSERT INTO invitations(token,email,role,unit_id,issuer) VALUES($1,$2,$3,$4,$5)', [
    digest(code),
    email,
    role,
    unit,
    issuer,
  ]);
  return code;
}

export async function provision(app, site, label, email) {
  if (app.demo || !site || !label || !/^\S+@\S+\.\S+$/.test(email))
    throw Error('Supply site name, unit and admin email');
  return app.tx(async (db) => {
    const s = (await db.query('INSERT INTO sites(name) VALUES($1) RETURNING id', [site])).rows[0];
    const u = (await db.query('INSERT INTO units(site_id,label) VALUES($1,$2) RETURNING id', [s.id, label]))
      .rows[0];
    return invite(db, emailOf(email), 'admin', u.id, null);
  });
}

export function identity(app) {
  const { db, fail } = app;
  const cookie = {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: app.publicUrl?.startsWith('https:') || false,
  };
  const limited = { config: { rateLimit: { max: 15, timeWindow: '1 minute' } } };
  const token = (req) => digest(req.cookies.courtyard || '');
  async function start(req, reply, id, unit) {
    const key = secret();
    await app.tx(async (db) => {
      await db.query('DELETE FROM sessions WHERE token=$1 OR expires<=now()', [token(req)]);
      await db.query("INSERT INTO sessions VALUES($1,$2,$3,now()+interval '7 days')", [
        digest(key),
        id,
        unit,
      ]);
    });
    reply.setCookie('courtyard', key, { ...cookie, maxAge: 604800 });
    return { ok: true };
  }
  const publicPaths = new Set(['/api/session', '/api/login', '/api/register', '/api/demo', '/api/logout']);
  app.decorateRequest('user', null);
  app.decorateRequest('sessionKey', null);
  app.decorateRequest('sessionExpires', null);
  app.addHook('preHandler', async (req) => {
    const path = req.routeOptions.url;
    if (!path?.startsWith('/api/') || path === '/api/bills/webhook') return;
    if (!['GET', 'HEAD'].includes(req.method)) {
      if (req.headers['x-courtyard'] !== '1' || req.headers['sec-fetch-site'] === 'cross-site')
        fail(403, 'Invalid request origin');
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body))
        fail(400, 'Expected a JSON object');
    }
    if (req.cookies.courtyard) {
      req.sessionKey = token(req);
      req.user =
        (
          await db.query(
            `SELECT u.id,u.name,u.email,t.expires,m.role,m.unit_id,h.label AS unit,s.id AS site_id,s.name AS site,m.seen,m.listed
        FROM sessions t JOIN users u ON u.id=t.user_id JOIN memberships m ON m.user_id=u.id AND m.unit_id=t.unit_id
        JOIN units h ON h.id=m.unit_id JOIN sites s ON s.id=h.site_id WHERE t.token=$1 AND t.expires>now()`,
            [token(req)],
          )
        ).rows[0] ?? null;
      if (req.user) {
        req.sessionExpires = req.user.expires;
        delete req.user.expires;
      }
    }
    if (!req.user && !publicPaths.has(path)) fail(401, 'Sign in to continue');
    if (req.params?.id && !/^[1-9]\d{0,9}$/.test(req.params.id)) fail(400, 'Invalid record');
  });
  app.get('/api/session', async (req) => ({
    demo: app.demo,
    user: req.user,
    homes: req.user
      ? (
          await db.query(
            `SELECT m.unit_id,h.label AS unit,s.name AS site,m.role
      FROM memberships m JOIN units h ON h.id=m.unit_id JOIN sites s ON s.id=h.site_id
      WHERE m.user_id=$1 ORDER BY m.unit_id`,
            [req.user.id],
          )
        ).rows
      : [],
  }));
  if (app.demo)
    app.post('/api/demo', async (req, reply) => {
      const id = Number(req.body.id);
      if (![1, 2, 3, 4, 5].includes(id)) fail(400, 'Invalid demo user');
      return start(req, reply, id, id === 5 ? 2 : 1);
    });
  app.post('/api/logout', async (req, reply) => {
    await db.query('DELETE FROM sessions WHERE token=$1', [token(req)]);
    reply.clearCookie('courtyard', cookie);
    return { ok: true };
  });
  app.post('/api/switch', async (req, reply) => {
    const unit = Number(req.body.unit_id);
    if (
      !(await db.query('SELECT 1 FROM memberships WHERE user_id=$1 AND unit_id=$2', [req.user.id, unit]))
        .rowCount
    )
      fail(403, 'No membership for this home');
    return start(req, reply, req.user.id, unit);
  });
  function password(req) {
    const p = req.body.password;
    if (typeof p !== 'string' || p.length < 12 || p.length > 128)
      fail(400, 'Use 12 to 128 password characters');
    return p;
  }
  async function verify(p, stored) {
    const [salt, expected] = (stored || '').split('.');
    const derived = await hash(p, salt || secret());
    if (!expected || !timingSafeEqual(derived, Buffer.from(expected, 'hex')))
      fail(401, 'Incorrect email or password');
  }
  app.post('/api/login', limited, async (req, reply) => {
    const u = (
      await db.query(
        `SELECT u.id,u.password_hash,m.unit_id FROM users u JOIN memberships m ON m.user_id=u.id
      WHERE email=$1 ORDER BY m.unit_id LIMIT 1`,
        [emailOf(req.body.email)],
      )
    ).rows[0];
    await verify(password(req), u?.password_hash);
    return start(req, reply, u.id, u.unit_id);
  });
  app.post('/api/register', limited, async (req, reply) => {
    const name = String(req.body.name ?? '').trim(),
      email = emailOf(req.body.email),
      p = password(req);
    if (!name || name.length > 90 || typeof req.body.code !== 'string')
      fail(400, 'Name and invitation required');
    const existing = (await db.query('SELECT id,password_hash FROM users WHERE email=$1', [email])).rows[0];
    let stored;
    if (existing) await verify(p, existing.password_hash);
    else {
      const salt = secret();
      stored = salt + '.' + (await hash(p, salt)).toString('hex');
    }
    const { id, unit } = await app.tx(async (db) => {
      const i = (
        await db.query(
          'DELETE FROM invitations WHERE token=$1 AND email=$2 AND expires>now() RETURNING *',
          [digest(req.body.code.trim()), email],
        )
      ).rows[0];
      if (!i) fail(400, 'Invitation expired or invalid');
      const id =
        existing?.id ??
        (
          await db.query('INSERT INTO users(name,email,password_hash) VALUES($1,$2,$3) RETURNING id', [
            name,
            email,
            stored,
          ])
        ).rows[0].id;
      await db.query('INSERT INTO memberships(user_id,unit_id,role) VALUES($1,$2,$3)', [
        id,
        i.unit_id,
        i.role,
      ]);
      return { id, unit: i.unit_id };
    });
    return start(req, reply, id, unit);
  });
  app.get('/api/household', async ({ user: u }) => {
    const members = (
      await db.query(
        `SELECT a.id,a.name,m.role,m.unit_id,h.label AS unit FROM memberships m JOIN users a ON a.id=m.user_id
      JOIN units h ON h.id=m.unit_id WHERE h.site_id=$5 AND ($3 OR (m.unit_id=$1 AND ((m.role='resident' AND $4) OR m.user_id=$2))) ORDER BY a.name LIMIT 200`,
        [u.unit_id, u.id, u.role === 'admin', u.role === 'resident', u.site_id],
      )
    ).rows;
    const directory = (
      await db.query(
        `SELECT a.name,h.label AS unit,m.role FROM memberships m JOIN users a ON a.id=m.user_id
      JOIN units h ON h.id=m.unit_id WHERE h.site_id=$1 AND (m.listed OR m.role!='resident') ORDER BY a.name LIMIT 200`,
        [u.site_id],
      )
    ).rows;
    const units =
      u.role === 'resident'
        ? []
        : (
            await db.query('SELECT id,label FROM units WHERE site_id=$1 ORDER BY label LIMIT 1000', [
              u.site_id,
            ])
          ).rows;
    return { members, directory, units, listed: u.listed };
  });
  app.post('/api/listing', async ({ user: u, body }) => {
    if (typeof body.listed !== 'boolean') fail(400, 'Choose a listing preference');
    await db.query('UPDATE memberships SET listed=$1 WHERE user_id=$2 AND unit_id=$3', [
      body.listed,
      u.id,
      u.unit_id,
    ]);
    return { listed: body.listed };
  });
  app.post('/api/units', async (req) => {
    app.allow(req, 'admin');
    const label = String(req.body.label ?? '').trim();
    if (!label || label.length > 50) fail(400, 'Provide a unit label');
    return (
      await db.query('INSERT INTO units(site_id,label) VALUES($1,$2) RETURNING *', [
        req.user.site_id,
        label,
      ])
    ).rows[0];
  });
  app.post('/api/invite', async (req) => {
    app.allow(req, 'admin', 'resident');
    const u = req.user,
      email = emailOf(req.body.email),
      role = req.body.role ?? 'resident',
      unit = Number(req.body.unit_id ?? u.unit_id);
    if (!roleNames.includes(role) || email.length > 254 || !/^\S+@\S+\.\S+$/.test(email))
      fail(400, 'Invalid email or role');
    if (u.role === 'resident' && (unit !== u.unit_id || role !== 'resident'))
      fail(403, 'Only your household can be invited');
    if (!(await db.query('SELECT 1 FROM units WHERE site_id=$1 AND id=$2', [u.site_id, unit])).rowCount)
      fail(404, 'Unknown unit');
    return { code: await invite(db, email, role, unit, u.id) };
  });
  app.post('/api/members/remove', async (req) => {
    app.allow(req, 'admin');
    const { id, unit_id } = req.body;
    if (Number(id) === req.user.id) fail(400, 'Cannot remove yourself');
    return app.tx(async (db) => {
      const r = await db.query(
        `DELETE FROM memberships m USING units h WHERE m.user_id=$1 AND m.unit_id=$2
        AND h.id=m.unit_id AND h.site_id=$3 RETURNING m.role`,
        [id, unit_id, req.user.site_id],
      );
      if (!r.rowCount) fail(404, 'Unknown member');
      await db.query(
        `DELETE FROM invitations WHERE (issuer=$1 OR email=(SELECT email FROM users WHERE id=$1))
        AND unit_id IN (SELECT id FROM units WHERE site_id=$2)`,
        [id, req.user.site_id],
      );
      // Guards create walk-ins on behalf of a home, so only a resident's own passes are revoked.
      if (r.rows[0].role === 'resident') {
        await db.query(
          "UPDATE gate_passes SET status='cancelled' WHERE created_by=$1 AND unit_id=$2 AND status IN ('pending','approved') AND checked_in_at IS NULL",
          [id, unit_id],
        );
        await db.query(
          "UPDATE gate_staff_passes SET status='revoked' WHERE created_by=$1 AND unit_id=$2 AND status='active'",
          [id, unit_id],
        );
        await db.query(
          "UPDATE gate_materials SET status='revoked' WHERE created_by=$1 AND unit_id=$2 AND status='active'",
          [id, unit_id],
        );
      }
      return { ok: true };
    });
  });
  app.get(
    '/api/alerts',
    async ({ user: u }) =>
      (
        await db.query(
          `SELECT id,message,page,created_at,id<=$3 AS seen FROM alerts
    WHERE site_id=$1 AND (unit_id IS NULL OR unit_id=$2) ORDER BY id DESC LIMIT 50`,
          [u.site_id, u.role === 'resident' ? u.unit_id : null, u.seen],
        )
      ).rows,
  );
  app.post('/api/alerts/read', async ({ user: u }) => {
    await db.query(
      `UPDATE memberships SET seen=COALESCE((SELECT max(id) FROM alerts WHERE site_id=$1 AND (unit_id=$2 OR unit_id IS NULL)),0)
      WHERE user_id=$3 AND unit_id=$2`,
      [u.site_id, u.unit_id, u.id],
    );
    return { ok: true };
  });
}
