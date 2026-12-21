// Community page: notices, events, discussions, groups, marketplace, polls, documents, actions.
import {
  html,
  raw,
  api,
  can,
  icon,
  mount,
  acts,
  modal,
  field,
  toast,
  pageHead,
  loading,
  empty,
  errorBox,
  badge,
  safeUrl,
  fmtDate,
  fmtDT,
  fromLocalInput,
  fileToDataUrl,
  go,
} from '../ui.js';

const BASE = '/api/community/';
const TABS = [
  ['notices', 'Notices'],
  ['events', 'Events'],
  ['discussions', 'Discussions'],
  ['groups', 'Groups'],
  ['marketplace', 'Marketplace'],
  ['polls', 'Polls'],
  ['documents', 'Documents'],
  ['actions', 'Actions'],
];

const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v != null));
const who = (v) => (typeof v === 'string' && v.trim() ? html`<span>by ${v}</span>` : '');
const dateParts = (v) => {
  const d = new Date(v);
  return isNaN(d) ? ['—', '—'] : [d.toLocaleString(undefined, { month: 'short' }), String(d.getDate())];
};
const btn = (label, act, ic = 'plus') =>
  html`<button class="btn primary" data-act="${act}">${icon(ic)}${label}</button>`;
const bar = (title, action = '') => html`<div class="bar"><h2 class="sec">${title}</h2>${action}</div>`;
const list = (items, fn, label) => html`<ul class="list" aria-label="${label}">${items.map(fn)}</ul>`;
const stack = (...parts) => html`<div class="stack">${parts}</div>`;
const rsvpBtn = (e, status, text) =>
  html`<button class="btn sm${e.my_rsvp === status ? ' primary' : ''}" aria-pressed="${String(e.my_rsvp === status)}" data-act="rsvp" data-id="${e.id}" data-status="${status}">${text}</button>`;
const pollOpt = (p, o, total) => {
  const pct = total ? Math.round(((o.votes || 0) / total) * 100) : 0;
  const mine = String(p.my_vote) === String(o.id);
  return html`<li><button type="button" class="opt-btn" aria-pressed="${String(mine)}" data-act="vote" data-id="${p.id}" data-option="${o.id}">
    <span class="opt-top"><span>${mine ? icon('check') : ''}${o.label}</span><span class="num">${o.votes || 0} · ${pct}%</span></span>
    <span class="track" aria-hidden="true"><span class="fill" style="width:${pct}%"></span></span></button></li>`;
};

const MAX_FILE_BYTES = 1048576;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const photoUrl = (id) => safeUrl(`${BASE}discussions/${encodeURIComponent(id)}/photo`);
const discPhoto = (d) =>
  d.has_photo === true && d.id != null
    ? html`<img class="disc-photo" src="${photoUrl(d.id)}" alt="Photo shared in ${d.title || 'this discussion'}" loading="lazy">`
    : '';

const VIEWS = {
  notices: (rows, mgr) =>
    stack(
      bar('Notices', mgr ? btn('Post notice', 'new-notice') : ''),
      rows.length
        ? list(
            rows,
            (n) => html`<li class="row${n.urgent ? ' urgent' : ''}">
      <div class="row-main">
        <h3 class="row-title">${n.title}</h3>
        <p class="body">${n.body}</p>
        <p class="row-meta">${fmtDT(n.created_at)} ${who(n.created_by)}</p>
      </div>
      <div class="row-side">${n.urgent ? badge('Urgent', 'red') : ''}</div>
    </li>`,
            'Notices',
          )
        : empty({
            icon: 'megaphone',
            title: 'No notices',
            text: 'Building updates and reminders show up here.',
            action: mgr ? btn('Post notice', 'new-notice') : '',
          }),
    ),

  events: (rows, mgr) =>
    stack(
      bar('Events', mgr ? btn('New event', 'new-event', 'calendar-plus') : ''),
      rows.length
        ? list(
            rows,
            (e) => {
              const [m, day] = dateParts(e.starts_at);
              return html`<li class="row">
      <div class="date-block" aria-hidden="true"><span>${m}</span><strong>${day}</strong></div>
      <div class="row-main">
        <h3 class="row-title">${e.title}</h3>
        <p class="row-meta">${fmtDT(e.starts_at)}${e.location ? html` · ${e.location}` : ''} · <span class="num">${e.rsvp_count ?? 0}</span> going</p>
        ${e.description ? html`<p class="body">${e.description}</p>` : ''}
      </div>
      <div class="row-side rsvp" role="group" aria-label="Your RSVP for ${e.title}">${rsvpBtn(e, 'going', 'Going')}${rsvpBtn(e, 'not_going', 'Not going')}</div>
    </li>`;
            },
            'Events',
          )
        : empty({
            icon: 'calendar',
            title: 'No events scheduled',
            text: 'Gatherings, deliveries and maintenance days land here.',
            action: mgr ? btn('New event', 'new-event', 'calendar-plus') : '',
          }),
    ),

  discussions: (rows, mgr, groups = new Map()) =>
    stack(
      bar('Discussions', btn('Start discussion', 'new-discussion', 'message-square-plus')),
      rows.length
        ? list(
            rows,
            (d) => html`<li class="row">
      <div class="row-main">
        <h3 class="row-title"><button type="button" class="link" data-act="thread" data-id="${d.id}" data-title="${d.title}" aria-haspopup="dialog">${d.title}</button></h3>
        <p class="body clamp">${d.body}</p>
        ${discPhoto(d)}
        <p class="row-meta">${d.group_id != null ? html`<span class="badge tone-mint" title="Visible to group members only">${icon('users-round')}${groups.get(String(d.group_id)) || 'Group'}</span> ` : ''}${fmtDate(d.created_at)} ${who(d.created_by)}</p>
      </div>
      <div class="row-side"><span class="num">${d.reply_count ?? 0}</span><span class="muted">${(d.reply_count ?? 0) === 1 ? 'reply' : 'replies'}</span></div>
    </li>`,
            'Discussions',
          )
        : empty({
            icon: 'messages-square',
            title: 'No discussions yet',
            text: 'Start a conversation with your neighbors.',
            action: btn('Start discussion', 'new-discussion', 'message-square-plus'),
          }),
    ),

  groups: (rows) =>
    stack(
      bar('Groups', btn('New group', 'new-group', 'users-round')),
      rows.length
        ? list(
            rows,
            (g) => html`<li class="row">
      <div class="row-main">
        <h3 class="row-title">${g.name}</h3>
        ${g.description ? html`<p class="body">${g.description}</p>` : ''}
        <p class="row-meta"><span class="num">${g.member_count ?? 0}</span> members</p>
      </div>
      <div class="row-side">${
        g.joined
          ? html`<button type="button" class="btn sm" aria-label="Leave ${g.name}" data-act="join" data-id="${g.id}" data-joined="false">Leave</button>`
          : html`<button type="button" class="btn sm primary" aria-label="Join ${g.name}" data-act="join" data-id="${g.id}" data-joined="true">Join</button>`
      }</div>
    </li>`,
            'Groups',
          )
        : empty({
            icon: 'users',
            title: 'No groups yet',
            text: 'Start an interest group. You join it automatically.',
            action: btn('New group', 'new-group', 'users-round'),
          }),
    ),

  marketplace: (rows) =>
    stack(
      bar('Marketplace', btn('New listing', 'new-listing')),
      rows.length
        ? list(
            rows,
            (m) => html`<li class="row">
      <div class="row-main">
        <h3 class="row-title">${m.title}</h3>
        <p class="body">${m.description}</p>
        <p class="row-meta">${fmtDate(m.created_at)} ${who(m.created_by)}</p>
      </div>
      <div class="row-side">${badge(m.kind || 'offer', m.kind === 'request' ? 'amber' : 'mint')}${m.price ? html`<strong class="num">${m.price}</strong>` : ''}</div>
    </li>`,
            'Marketplace',
          )
        : empty({
            icon: 'store',
            title: 'Nothing listed yet',
            text: 'Offer something you no longer need, or ask for what you are looking for.',
            action: btn('New listing', 'new-listing'),
          }),
    ),

  polls: (rows) =>
    stack(
      bar('Polls', btn('New poll', 'new-poll', 'vote')),
      rows.length
        ? list(
            rows,
            (p) => {
              const total = (p.options || []).reduce((s, o) => s + (o.votes || 0), 0);
              return html`<li class="row">
      <div class="row-main">
        <h3 class="row-title" id="poll-${p.id}">${p.question}</h3>
        <p class="row-meta"><span class="num">${total}</span> ${total === 1 ? 'vote' : 'votes'} ${who(p.created_by)}</p>
        <ul class="opts" aria-labelledby="poll-${p.id}">${(p.options || []).map((o) => pollOpt(p, o, total))}</ul>
      </div>
    </li>`;
            },
            'Polls',
          )
        : empty({
            icon: 'vote',
            title: 'No polls open',
            text: 'Ask the building a question and see where people land.',
            action: btn('New poll', 'new-poll', 'vote'),
          }),
    ),

  documents: (rows, mgr) =>
    stack(
      bar('Documents', mgr ? btn('Add document', 'new-doc', 'file-up') : ''),
      rows.length
        ? list(
            rows,
            (x) => {
              const isFile = String(x.url ?? '').startsWith(BASE + 'documents/');
              const name = x.filename
                ? html`<p class="row-meta"><span class="file-name">${icon('file-text')}${x.filename}</span></p>`
                : '';
              return html`<li class="row">
      <div class="row-main">
        <h3 class="row-title"><a class="doc-link" href="${safeUrl(x.url)}" ${isFile ? html`download="${x.filename || ''}"` : raw('target="_blank" rel="noopener noreferrer"')}>${x.title || x.filename || 'Untitled document'}<span class="sr-only"> ${isFile ? '(downloads the file)' : '(opens in a new tab)'}</span></a></h3>
        ${x.description ? html`<p class="body">${x.description}</p>` : ''}
        ${name}
        <p class="row-meta">${fmtDate(x.created_at)} ${who(x.created_by)}</p>
      </div>
      <div class="row-side">${icon(isFile ? 'download' : 'external-link')}</div>
    </li>`;
            },
            'Documents',
          )
        : empty({
            icon: 'folder',
            title: 'No shared documents',
            text: 'Bylaws, forms and guides, as PDFs or links, appear here.',
            action: mgr ? btn('Add document', 'new-doc', 'file-up') : '',
          }),
    ),

  actions: (rows, mgr) =>
    stack(
      bar('Action items', mgr ? btn('New action', 'new-action', 'list-checks') : ''),
      rows.length
        ? list(
            rows,
            (a) => {
              const late = !a.done && a.due_at && new Date(a.due_at) < new Date();
              return html`<li class="row${a.done ? ' done' : ''}">
      <div class="row-main">
        ${mgr ? html`<label class="fld check"><input type="checkbox" data-change="toggle" data-id="${a.id}" ${a.done ? raw('checked') : ''}><span class="row-title">${a.title}</span></label>` : html`<h3 class="row-title">${a.title}</h3>`}
        ${a.description ? html`<p class="body">${a.description}</p>` : ''}
        <p class="row-meta">${a.due_at ? html`Due ${fmtDT(a.due_at)}` : 'No due date'} ${who(a.created_by)}</p>
      </div>
      <div class="row-side">${late ? badge('Overdue', 'red') : ''}${badge(a.done ? 'done' : 'open')}</div>
    </li>`;
            },
            'Action items',
          )
        : empty({
            icon: 'list-checks',
            title: 'Nothing to do',
            text: 'Action items from the community team show up here.',
            action: mgr ? btn('New action', 'new-action', 'list-checks') : '',
          }),
    ),
};

export default async function render(root, ctx) {
  const asked = ctx.params.get('tab');
  const tab = TABS.some(([k]) => k === asked) ? asked : 'notices';
  const mgr = can('admin', 'staff');
  let cache = [],
    groups = [];
  const groupNames = () => new Map(groups.map((g) => [String(g.id), g.name]));

  const seg = html`<div class="seg" role="tablist" aria-label="Community sections">${TABS.map(([k, l]) => html`<button type="button" role="tab" id="tab-${k}" aria-controls="cy-panel" aria-selected="${String(k === tab)}" data-act="tab" data-tab="${k}">${l}</button>`)}</div>`;
  mount(
    root,
    html`${pageHead('Community', 'Notices, events and shared things for your neighborhood')}${seg}<div id="cy-panel" role="tabpanel" aria-labelledby="tab-${tab}">${loading()}</div>`,
  );
  const panel = root.querySelector('#cy-panel');

  const show = async () => {
    mount(panel, loading());
    try {
      if (tab === 'discussions')
        [cache, groups] = await Promise.all([api(BASE + tab), api(BASE + 'groups').catch(() => groups)]);
      else cache = await api(BASE + tab);
      if (tab === 'groups') groups = cache;
      mount(panel, VIEWS[tab](cache, mgr, groupNames()));
    } catch (e) {
      mount(panel, errorBox(e, 'retry'));
    }
  };
  const done = (msg) => (ok) => ok && (toast(msg), show());
  const create = ({ title, submit = 'Save', body, path, build = (d) => d, prepare, onOpen, msg }) =>
    modal({
      title,
      submit,
      body,
      onOpen,
      onSubmit: async (d, form) => {
        // prepare may read files from the form (formToObj skips file inputs) and throws for inline errors.
        const extra = prepare ? await prepare(d, form) : {};
        await api(path, { ...clean(build(d)), ...extra });
      },
    }).then(done(msg));

  const openThread = async (id, title) => {
    const disc = cache.find((x) => String(x.id) === String(id));
    const replies = await api(`${BASE}discussions/${id}/replies`);
    const r = await modal({
      title,
      wide: true,
      submit: 'Reply',
      body: html`<div class="thread">
        <article class="reply op"><p class="body">${disc?.body}</p>${disc ? discPhoto(disc) : ''}<p class="row-meta">${disc?.group_id != null ? html`<span class="badge tone-mint">${groupNames().get(String(disc.group_id)) || 'Group'} · members only</span> ` : ''}${fmtDT(disc?.created_at)} ${who(disc?.created_by)}</p></article>
        <h3 class="sec">${replies.length} ${replies.length === 1 ? 'reply' : 'replies'}</h3>
        ${replies.length ? html`<ul class="replies" aria-label="Replies">${replies.map((x) => html`<li class="reply"><p class="body">${x.body}</p><p class="row-meta">${fmtDT(x.created_at)} ${who(x.created_by)}</p></li>`)}</ul>` : html`<p class="muted">No replies yet. Be the first.</p>`}
        ${field({ label: 'Your reply', name: 'body', type: 'textarea', required: true, rows: 3 })}
      </div>`,
      onSubmit: async (data) => {
        if (!data.body) throw new Error('Write a reply first.');
        await api(`${BASE}discussions/${id}/replies`, { body: data.body });
        return 'replied';
      },
    });
    if (r === 'replied') {
      toast('Reply posted');
      await show();
      return openThread(id, title);
    }
  };

  acts(root, {
    tab: (d) => go(`#community?tab=${d.tab}`),
    retry: () => show(),
    thread: (d) => openThread(d.id, d.title),
    rsvp: async (d) => {
      await api(`${BASE}events/${d.id}/rsvp`, { status: d.status }, 'PUT');
      toast(d.status === 'going' ? "You're going" : 'RSVP updated');
      await show();
    },
    join: async (d) => {
      const joined = d.joined === 'true';
      await api(`${BASE}groups/${d.id}/join`, { joined });
      toast(joined ? 'Joined group' : 'Left group');
      await show();
    },
    vote: async (d) => {
      await api(`${BASE}polls/${d.id}/vote`, { option_id: Number(d.option) });
      toast('Vote recorded');
      await show();
    },
    toggle: async (d, el) => {
      try {
        await api(`${BASE}actions/${d.id}`, { done: el.checked }, 'PATCH');
      } catch (e) {
        el.checked = !el.checked;
        throw e;
      }
      toast(el.checked ? 'Marked done' : 'Marked open');
      await show();
    },
    'new-notice': () =>
      create({
        title: 'Post notice',
        submit: 'Post',
        msg: 'Notice posted',
        path: BASE + 'notices',
        body: html`${field({ label: 'Title', name: 'title', required: true })}${field({ label: 'Message', name: 'body', type: 'textarea', required: true, rows: 5 })}${field({ label: 'Mark as urgent', name: 'urgent', type: 'checkbox', hint: 'Urgent notices notify the whole site.' })}`,
      }),
    'new-event': () =>
      create({
        title: 'New event',
        submit: 'Create',
        msg: 'Event created',
        path: BASE + 'events',
        body: html`${field({ label: 'Title', name: 'title', required: true })}${field({ label: 'Description', name: 'description', type: 'textarea', rows: 3 })}${field({ label: 'Starts', name: 'starts_at', type: 'datetime-local', required: true })}${field({ label: 'Location', name: 'location' })}`,
        build: (d) => ({ ...d, starts_at: fromLocalInput(d.starts_at) }),
      }),
    'new-discussion': async () => {
      const joined = groups.filter((g) => g.joined);
      return create({
        title: 'Start a discussion',
        submit: 'Post',
        msg: 'Discussion started',
        path: BASE + 'discussions',
        body: html`${field({ label: 'Title', name: 'title', required: true, attrs: 'maxlength="200"' })}${field({ label: 'What do you want to talk about?', name: 'body', type: 'textarea', required: true, rows: 5, attrs: 'maxlength="2000"' })}${field({ label: 'Photo', name: 'photo', type: 'file', hint: 'Optional. JPEG, PNG or WebP, up to 1 MB.', attrs: 'accept="image/jpeg,image/png,image/webp"' })}
          ${joined.length ? field({ label: 'Post to', name: 'group_id', type: 'select', value: '', options: [['', 'Everyone (public)'], ...joined.map((g) => [g.id, `${g.name} (members only)`])], hint: "Group posts are visible only to that group's members." }) : html`<p class="hint">Join or create a group to post just for its members.</p>`}`,
        // group_id is numeric when a group is chosen; omitted entirely for public posts.
        build: ({ group_id, ...d }) => (group_id ? { ...d, group_id: Number(group_id) } : d),
        prepare: async (d, form) => {
          const file = form.querySelector('input[type=file][name=photo]')?.files?.[0];
          if (!file) return {};
          if (!PHOTO_TYPES.includes(file.type)) throw new Error('Photo must be a JPEG, PNG or WebP image.');
          if (file.size > MAX_FILE_BYTES) throw new Error('Photo must be 1 MB or smaller.');
          return { photo: await fileToDataUrl(file) };
        },
      });
    },
    'new-group': () =>
      create({
        title: 'New group',
        submit: 'Create group',
        msg: 'Group created. You are a member.',
        path: BASE + 'groups',
        body: html`${field({ label: 'Name', name: 'name', required: true, placeholder: 'e.g. Gardening club', attrs: 'maxlength="100"' })}${field({ label: 'Description', name: 'description', type: 'textarea', rows: 3, attrs: 'maxlength="500"' })}<p class="hint">You join the group automatically.</p>`,
      }),
    'new-listing': () =>
      create({
        title: 'New listing',
        submit: 'Post',
        msg: 'Listing posted',
        path: BASE + 'marketplace',
        body: html`${field({ label: 'Title', name: 'title', required: true })}${field({ label: 'Description', name: 'description', type: 'textarea', required: true, rows: 3 })}${field({ label: 'Price', name: 'price', placeholder: 'e.g. $20 or Free' })}${field(
          {
            label: 'Type',
            name: 'kind',
            type: 'select',
            options: [
              ['offer', 'Offer'],
              ['request', 'Request'],
            ],
            value: 'offer',
          },
        )}`,
      }),
    'new-poll': () =>
      create({
        title: 'New poll',
        submit: 'Create poll',
        msg: 'Poll created',
        path: BASE + 'polls',
        body: html`${field({ label: 'Question', name: 'question', required: true })}${field({ label: 'Options', name: 'options', type: 'textarea', required: true, rows: 4, hint: 'One option per line. At least two.' })}`,
        build: (d) => {
          const options = d.options
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean);
          if (options.length < 2) throw new Error('Add at least two options, one per line.');
          return { question: d.question, options };
        },
      }),
    'new-doc': () =>
      create({
        title: 'Add document',
        submit: 'Add',
        msg: 'Document added',
        path: BASE + 'documents',
        body: html`${field({ label: 'Title', name: 'title', required: true })}
          ${field({
            label: 'Add as',
            name: 'kind',
            type: 'select',
            required: true,
            value: 'upload',
            options: [
              ['upload', 'Upload a PDF'],
              ['link', 'Link to a web page'],
            ],
          })}
          <div data-pane="upload"><div class="fld"><label for="doc-file">PDF file</label><input type="file" id="doc-file" name="file" accept="application/pdf" aria-describedby="doc-file-h"><small id="doc-file-h" class="hint">PDF only, up to 1 MB.</small></div></div>
          <div data-pane="link">${field({ label: 'Link', name: 'url', type: 'url', required: true, placeholder: 'https://' })}</div>
          ${field({ label: 'Description', name: 'description', type: 'textarea', rows: 3 })}`,
        // Only the active pane is enabled, so hidden inputs are skipped by formToObj and by constraint validation.
        onOpen: (dlg, form) => {
          const kind = form.querySelector('[name=kind]');
          const sync = () => {
            for (const pane of form.querySelectorAll('[data-pane]')) {
              const on = pane.dataset.pane === kind.value;
              pane.hidden = !on;
              for (const c of pane.querySelectorAll('input')) c.disabled = !on;
            }
          };
          kind.addEventListener('change', sync);
          sync();
        },
        build: ({ title, description, url, kind }) =>
          kind === 'upload' ? { title, description } : { title, description, url },
        prepare: async (d, form) => {
          if (d.kind !== 'upload') return {};
          const file = form.querySelector('input[type=file][name=file]')?.files?.[0];
          if (!file) throw new Error('Choose a PDF to upload.');
          if (file.type !== 'application/pdf') throw new Error('Only PDF files can be uploaded.');
          if (file.size > MAX_FILE_BYTES) throw new Error('PDF must be 1 MB or smaller.');
          return { filename: file.name, file: await fileToDataUrl(file) };
        },
      }),
    'new-action': () =>
      create({
        title: 'New action item',
        submit: 'Create',
        msg: 'Action added',
        path: BASE + 'actions',
        body: html`${field({ label: 'Title', name: 'title', required: true })}${field({ label: 'Details', name: 'description', type: 'textarea', rows: 3 })}${field({ label: 'Due', name: 'due_at', type: 'datetime-local' })}`,
        build: (d) => ({ ...d, due_at: d.due_at ? fromLocalInput(d.due_at) : '' }),
      }),
  });

  await show();
}
