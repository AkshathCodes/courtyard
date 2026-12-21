import { build } from '../app.js';
import assert from 'node:assert/strict';
export async function fixture(t) {
  const app = await build({ demo: true, testing: true });
  t.after(() => app.close());
  const sessions = {};
  async function call(id, method, url, body, expected = 200) {
    if (id && !sessions[id]) {
      const login = await app.inject({
        method: 'POST',
        url: '/api/demo',
        headers: { 'x-courtyard': '1' },
        payload: { id },
      });
      assert.equal(login.statusCode, 200, login.body);
      sessions[id] = login.cookies[0].value;
    }
    const r = await app.inject({
      method,
      url,
      cookies: id ? { courtyard: sessions[id] } : {},
      headers: { 'x-courtyard': '1' },
      payload: method === 'GET' ? undefined : (body ?? {}),
    });
    assert.ok(
      [expected].flat().includes(r.statusCode),
      r.statusCode + ' ' + method + ' ' + url + ' ' + r.body.slice(0, 240),
    );
    if (id && r.cookies.length) sessions[id] = r.cookies[0].value;
    return r.json();
  }
  call.app = app;
  return call;
}
