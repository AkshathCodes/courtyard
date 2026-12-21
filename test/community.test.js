import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './fixture.js';

test('community content stays within the resident site and supports participation', async (t) => {
  const call = await fixture(t);
  const notices = await call(1, 'GET', '/api/community/notices');
  assert.ok(Array.isArray(notices));
  const discussion = await call(1, 'POST', '/api/community/discussions', {
    title: 'Lobby plants',
    body: 'Would neighbors like more plants?',
  });
  assert.equal(typeof discussion.id, 'number');
  const reply = await call(5, 'POST', `/api/community/discussions/${discussion.id}/replies`, {
    body: 'Yes, I can help.',
  });
  assert.equal(reply.body, 'Yes, I can help.');
  const groups = await call(1, 'GET', '/api/community/groups');
  assert.ok(groups.length >= 1);
  await call(1, 'POST', `/api/community/groups/${groups[0].id}/join`, {
    joined: true,
  });
  const joined = await call(1, 'GET', '/api/community/groups');
  assert.equal(joined.find((x) => x.id === groups[0].id).joined, true);
  await call(5, 'POST', '/api/community/notices', { title: 'Private', body: 'No' }, 403);
});

test('community alerts and committee tools require staff roles', async (t) => {
  const call = await fixture(t);
  await call(
    1,
    'POST',
    '/api/community/notices',
    { title: 'Emergency', body: 'Water shutoff', urgent: true },
    403,
  );
  const action = await call(2, 'POST', '/api/community/actions', {
    title: 'Inspect entry lights',
  });
  assert.equal(action.done, false);
  const updated = await call(2, 'PATCH', `/api/community/actions/${action.id}`, { done: true });
  assert.equal(updated.done, true);
});

test('demo community content, group posts, and polls are available with membership checks', async (t) => {
  const call = await fixture(t);
  assert.ok((await call(1, 'GET', '/api/community/notices')).length >= 2);
  assert.ok(
    (await call(1, 'GET', '/api/community/events')).some((x) => x.title === 'Courtyard garden market'),
  );
  assert.ok((await call(1, 'GET', '/api/community/marketplace')).length >= 1);
  assert.ok((await call(1, 'GET', '/api/community/polls')).some((x) => x.options.length >= 2));
  const group = await call(1, 'POST', '/api/community/groups', {
    name: 'Walking Club',
    description: 'Neighborhood walks',
  });
  const post = await call(1, 'POST', '/api/community/discussions', {
    title: 'Walk time',
    body: 'Saturday morning?',
    group_id: group.id,
  });
  await call(5, 'GET', `/api/community/discussions/${post.id}/replies`, undefined, 404);
  await call(5, 'POST', `/api/community/discussions/${post.id}/replies`, { body: 'I can join' }, 404);
  await call(5, 'POST', `/api/community/groups/${group.id}/join`, {
    joined: true,
  });
  const reply = await call(5, 'POST', `/api/community/discussions/${post.id}/replies`, {
    body: 'I can join',
  });
  assert.equal(reply.body, 'I can join');
  assert.ok((await call(5, 'GET', '/api/community/discussions')).some((x) => x.id === post.id));
});

test('discussion photos and uploaded PDFs are validated and site scoped', async (t) => {
  const call = await fixture(t);
  const photo = 'data:image/png;base64,iVBORw0KGgo=';
  const group = await call(1, 'POST', '/api/community/groups', {
    name: 'Photo group',
  });
  const discussion = await call(1, 'POST', '/api/community/discussions', {
    title: 'Notice board photo',
    body: 'Look here',
    photo,
    group_id: group.id,
  });
  assert.equal(discussion.has_photo, true);
  await call(5, 'GET', `/api/community/discussions/${discussion.id}/photo`, undefined, 404);
  await call(
    1,
    'POST',
    '/api/community/discussions',
    {
      title: 'Bad photo',
      body: 'x',
      photo: 'data:image/png;base64,xxx',
    },
    400,
  );
  const document = await call(2, 'POST', '/api/community/documents', {
    title: 'Meeting minutes',
    filename: 'minutes.pdf',
    file: 'data:application/pdf;base64,JVBERi0xLjQK',
  });
  assert.equal(document.url, `/api/community/documents/${document.id}/file`);
  assert.equal(document.filename, 'minutes.pdf');
  assert.ok(
    (await call(1, 'GET', '/api/community/documents')).some(
      (x) => x.id === document.id && !('file_data' in x),
    ),
  );
  await call(
    1,
    'POST',
    '/api/community/documents',
    {
      title: 'Bad upload',
      filename: 'bad.pdf',
      file: 'data:application/pdf;base64,AAAA',
    },
    403,
  );
  await call(1, 'POST', '/api/switch', { unit_id: 3 });
  await call(1, 'GET', document.url, undefined, 404);
  await call(1, 'GET', `/api/community/discussions/${discussion.id}/photo`, undefined, 404);
});
