import {
  html,
  api,
  icon,
  mount,
  acts,
  modal,
  field,
  confirmBox,
  toast,
  pageHead,
  loading,
  empty,
  errorBox,
  badge,
  label,
  rel,
  fmtDT,
  safeUrl,
  qrUrl,
  fileToDataUrl,
  toLocalInput,
  fromLocalInput,
} from '../ui.js';

const STATUS = [
  ['', 'All'],
  ['open', 'Open'],
  ['in_progress', 'In progress'],
  ['resolved', 'Resolved'],
  ['closed', 'Closed'],
];
const CATEGORIES = ['Plumbing', 'Electrical', 'Cleaning', 'Security', 'Lift', 'Other'];
const IMG_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const IMG_SRC = /^data:image\/(png|jpeg|webp)[;,]/;
const MAX_BYTES = 1024 * 1024;
const ORDER_TOAST = {
  confirmed: 'Booking confirmed',
  completed: 'Booking marked complete',
  cancelled: 'Booking cancelled',
};
const isStaff = (r) => r === 'staff' || r === 'admin';

const checkPhoto = (f) => {
  if (!IMG_TYPES.includes(f.type)) throw new Error('Photo must be a JPEG, PNG or WebP image.');
  if (f.size > MAX_BYTES) throw new Error('Photo must be under 1 MB. Try a smaller image.');
};
/** Validated image file -> data URL, or undefined when none chosen. */
const readPhoto = async (form) => {
  const f = form.elements.photo?.files?.[0];
  if (!f) return undefined;
  checkPhoto(f);
  return fileToDataUrl(f);
};
const photoBlock = () =>
  html`${field({ label: 'Photo', name: 'photo', type: 'file', hint: 'JPEG, PNG or WebP, under 1 MB', attrs: `accept="${IMG_TYPES.join(',')}"` })}<div class="photo-prev"></div>`;
/** Thumbnail preview + inline error for the photo input inside dialog dlg. */
const wirePhoto = (dlg) => {
  const inp = dlg.querySelector('input[type=file]'),
    prev = dlg.querySelector('.photo-prev'),
    err = dlg.querySelector('.form-err');
  inp?.addEventListener('change', async () => {
    const f = inp.files[0];
    err.hidden = true;
    prev.replaceChildren();
    if (!f) return;
    try {
      checkPhoto(f);
      mount(
        prev,
        html`<img class="thumb" src="${await fileToDataUrl(f)}" alt="Preview of selected photo">`,
      );
    } catch (e) {
      inp.value = '';
      err.textContent = e.message;
      err.hidden = false;
    }
  });
};
const imgOrNone = (src, alt) =>
  src && IMG_SRC.test(src) ? html`<img class="thumb" src="${src}" alt="${alt}">` : '';
const failed = (e) =>
  e.status === 403
    ? empty({ icon: 'lock', title: 'Not available for your role', text: e.message })
    : errorBox(e, 'retry');
const stars = (n) =>
  html`<span class="help-stars" role="img" aria-label="${n} out of 5 stars">${[1, 2, 3, 4, 5].map((i) => icon('star', i <= n ? 'on' : ''))}</span>`;
const statusBtn = (to, text, ic) =>
  html`<button type="button" class="btn sm" data-act="status" data-to="${to}">${icon(ic)}${text}</button>`;
const opBtn = (id, to, text, ic, cls = '') =>
  html`<button type="button" class="btn sm ${cls}" data-act="orderStatus" data-id="${id}" data-to="${to}">${icon(ic)}${text}</button>`;

/** Escalation level badges for a ticket; '' when none. Missing fields mean level 0. */
const escBadges = (t) => {
  const lvl = Math.floor(Number(t.escalation_level)) || 0;
  const parts = [];
  if (lvl > 0) parts.push(badge(`Escalated · level ${lvl}`, 'red'));
  else if (t.escalated) parts.push(badge('Escalated', 'red'));
  return parts.length ? html`${parts}` : '';
};
/** Next escalation timing; '' when not scheduled or unparseable. */
const escNext = (t) => {
  if (t.next_escalation_at == null || t.next_escalation_at === '') return '';
  const d = new Date(t.next_escalation_at);
  if (isNaN(d)) return '';
  return d.getTime() <= Date.now()
    ? html`<span class="esc-next overdue">Escalation overdue · due ${fmtDT(d)}</span>`
    : html`<span class="esc-next" title="${fmtDT(d)}">Escalates ${rel(d)}</span>`;
};

const reqRow = (r) => {
  const next = escNext(r);
  return html`<div class="row">
  <div class="row-main">
    <div class="row-title"><button type="button" class="row-open" data-act="open" data-id="${r.id}">${r.title}</button> ${r.urgent === true ? badge('Urgent', 'red') : ''}${escBadges(r)}${r.has_photo ? html`<span class="photo-flag">${icon('image')}<span class="sr-only">Has photo</span></span>` : ''}</div>
    <div class="row-meta">${label(r.category)} · ${r.location} · ${rel(r.created_at)} · ${r.assigned_to ? `Assigned to ${r.assigned_to}` : 'Unassigned'}</div>
    ${next ? html`<div class="row-meta">${next}</div>` : ''}
  </div>
  <div class="row-side">${badge(r.status)}</div>
</div>`;
};

const hrsTxt = (h) => {
  const n = Number(h);
  if (!Number.isFinite(n)) return '—';
  if (n < 1) return `${Math.round(n * 60)} min`;
  return `${+n.toFixed(1)} h`;
};
const thresholds = (hs) => hs.map(hrsTxt).join(' → ');
/** Validates "1, 4, 24" -> [1, 4, 24]. Throws Error with a user-facing message. */
const parseHours = (s) => {
  const parts = String(s ?? '')
    .split(/[\s,]+/)
    .filter(Boolean);
  if (!parts.length) throw new Error('Enter one to three thresholds, e.g. 1, 4, 24.');
  if (parts.length > 3) throw new Error('Use at most 3 thresholds.');
  if (parts.some((p) => !/^\d+$/.test(p) || Number(p) < 1))
    throw new Error('Thresholds must be whole hours greater than 0.');
  const n = parts.map(Number);
  for (let i = 1; i < n.length; i++)
    if (n[i] <= n[i - 1])
      throw new Error('Each threshold must be later than the one before it, e.g. 1, 4, 24.');
  return n;
};
const policyRow = (p, admin) => {
  const hs = Array.isArray(p.hours) ? p.hours : [];
  return html`<div class="row">
    <div class="row-main"><div class="row-title">${label(p.category)}</div>
      <div class="row-meta">${hs.length ? thresholds(hs) : 'No thresholds set'}</div>
      ${hs.length ? html`<div class="row-meta">Urgent: ${thresholds(hs.map((h) => Number(h) / 2))}</div>` : ''}</div>
    ${admin ? html`<div class="row-side"><button type="button" class="btn sm" data-act="policyEdit" data-cat="${p.category}" aria-label="Edit ${label(p.category)} policy">${icon('pencil')}Edit</button></div>` : ''}
  </div>`;
};

const providerRow = (p, role) => html`<div class="row">
  <div class="row-main"><div class="row-title">${p.name}</div>
    <div class="row-meta">${label(p.category)}${p.phone ? html` · <a href="${safeUrl('tel:' + p.phone)}">${p.phone}</a>` : ''}</div></div>
  ${role === 'resident' ? html`<div class="row-side"><button type="button" class="btn sm primary" data-act="book" data-id="${p.id}" aria-label="Book ${p.name}">${icon('calendar')}Book</button></div>` : ''}
</div>`;

const orderRow = (o, role, names) => {
  const live = o.status !== 'cancelled' && o.status !== 'completed';
  const btns = [
    role === 'resident' && live && opBtn(o.id, 'cancelled', 'Cancel', 'x', 'danger'),
    isStaff(role) &&
      live &&
      o.status !== 'confirmed' &&
      opBtn(o.id, 'confirmed', 'Confirm', 'circle-check'),
    isStaff(role) && o.status === 'confirmed' && opBtn(o.id, 'completed', 'Complete', 'check-check'),
  ];
  return html`<div class="row">
    <div class="row-main"><div class="row-title">${names.get(o.provider_id) || o.name || 'Service'}</div>
      <div class="row-meta">${fmtDT(o.scheduled_at)}${o.details ? ` · ${o.details}` : ''}</div></div>
    <div class="row-side">${badge(o.status)}<div class="cluster">${btns}</div></div>
  </div>`;
};

/** Ticket detail body (rendered inside a wide modal). */
function detailBody(t, role) {
  const active = t.status === 'open' || t.status === 'in_progress';
  const done = !active;
  const actions = [
    isStaff(role) && t.status === 'open' && statusBtn('in_progress', 'Assign to me', 'user-check'),
    isStaff(role) && active && statusBtn('resolved', 'Mark resolved', 'circle-check'),
    role === 'resident' && t.status === 'resolved' && statusBtn('closed', 'Close', 'archive'),
    role === 'resident' && done && statusBtn('open', 'Reopen', 'rotate-ccw'),
  ];
  const rating =
    t.rating != null
      ? html`<p class="muted">Rated ${stars(t.rating)} ${t.rating} of 5</p>`
      : done && role === 'resident'
        ? html`<div class="help-rate" role="group" aria-label="Rate how it was fixed"><p class="muted">How was the fix?</p>${[1, 2, 3, 4, 5].map((n) => html`<button type="button" class="btn sm" aria-label="Rate ${n}" data-act="rate" data-n="${n}">${n}</button>`)}</div>`
        : '';
  const comments = (t.comments || []).map(
    (c) => html`<div class="help-comment">
      <div><strong>${c.name}</strong> <span class="muted">${rel(c.created_at)}</span></div>
      <p>${c.body}</p>${imgOrNone(c.photo, 'Photo attached to comment')}</div>`,
  );
  const escB = escBadges(t),
    escN = escNext(t);
  return html`<dl class="kv">
      <dt>Status</dt><dd>${badge(t.status)} ${t.urgent === true ? badge('Urgent', 'red') : ''}</dd>
      ${escB || escN ? html`<dt>Escalation</dt><dd>${escB}${escN}</dd>` : ''}
      <dt>Category</dt><dd>${label(t.category)}</dd>
      <dt>Location</dt><dd>${t.location}</dd>
      <dt>Reported</dt><dd>${fmtDT(t.created_at)}</dd>
      <dt>Assigned to</dt><dd>${t.assigned_to || 'Nobody yet'}</dd>
    </dl>
    <p>${t.description}</p>
    ${imgOrNone(t.photo, 'Photo attached to this request')}
    ${actions.some(Boolean) ? html`<div class="cluster">${actions}</div>` : ''}
    ${rating}
    <h3 class="sec">Comments</h3>
    ${comments.length ? comments : html`<p class="muted">No comments yet.</p>`}
    ${field({ label: 'Add a comment', name: 'body', type: 'textarea', required: true, rows: 3 })}
    ${photoBlock()}`;
}

export default async function render(root, ctx) {
  const role = ctx.user?.role;
  let tab = ctx.params?.get('tab') === 'services' ? 'services' : 'requests',
    status = '',
    services = [],
    policies = [];

  const tabBtn = (k, text) =>
    html`<button type="button" role="tab" aria-selected="${String(tab === k)}" data-act="tab" data-tab="${k}">${text}</button>`;
  const shell = (inner) => html`${pageHead('Help', 'Report a problem, or book a local service.')}
    <div class="seg" role="tablist" aria-label="Help sections">${tabBtn('requests', 'Requests')}${tabBtn('services', 'Local services')}${isStaff(role) ? tabBtn('policies', 'Escalation policies') : ''}</div>
    <div class="stack" id="help-body" role="tabpanel">${inner}</div>`;

  async function requestsView() {
    let list;
    try {
      list = await api('/api/help');
    } catch (e) {
      return failed(e);
    }
    const rows = status ? list.filter((r) => r.status === status) : list;
    const newBtn = html`<button type="button" class="btn primary" data-act="newReq">${icon('plus')}New request</button>`;
    return html`<div class="cluster" role="group" aria-label="Filter by status">
        ${STATUS.map(([v, l]) => html`<button type="button" class="btn sm" aria-pressed="${String(status === v)}" data-act="filter" data-status="${v}">${l}</button>`)}
      </div>
      <div class="cluster">${role === 'admin' ? html`<button type="button" class="btn" data-act="qr">${icon('qr-code')}Facility QR</button>` : ''}${newBtn}</div>
      ${
        rows.length
          ? html`<div class="list">${rows.map(reqRow)}</div>`
          : empty({
              icon: 'wrench',
              title: status ? 'No requests in this status' : 'No requests yet',
              text: status
                ? 'Try another filter.'
                : 'Something broken or unsafe? Tell the building team and track it here.',
              action: newBtn,
            })
      }`;
  }

  async function servicesView() {
    let data;
    try {
      data = await api('/api/services');
    } catch (e) {
      return failed(e);
    }
    services = data.providers || [];
    const names = new Map(services.map((p) => [p.id, p.name]));
    const orders = data.orders || [];
    return html`${role === 'admin' ? html`<div class="cluster"><button type="button" class="btn" data-act="addProvider">${icon('plus')}Add provider</button></div>` : ''}
      <h2 class="sec">Providers</h2>
      ${
        services.length
          ? html`<div class="list">${services.map((p) => providerRow(p, role))}</div>`
          : empty({
              icon: 'concierge-bell',
              title: 'No providers yet',
              text:
                role === 'admin'
                  ? 'Add a cleaner, plumber or other provider residents can book.'
                  : 'Your building team will list local providers here.',
            })
      }
      <h2 class="sec">My bookings</h2>
      ${
        orders.length
          ? html`<div class="list">${orders.map((o) => orderRow(o, role, names))}</div>`
          : empty({
              icon: 'calendar',
              title: 'No bookings yet',
              text: 'Book a provider above and track it here.',
            })
      }`;
  }

  /** Staff/admin escalation schedules. Fetched only when the tab is opened. */
  async function policiesView() {
    let list;
    try {
      list = await api('/api/help/policies');
    } catch (e) {
      return failed(e);
    }
    policies = Array.isArray(list) ? list : [];
    const admin = role === 'admin';
    return html`<p class="muted">Requests escalate at each threshold (hours open). Urgent requests escalate at half these hours.</p>
      ${admin ? html`<div class="cluster"><button type="button" class="btn" data-act="policyNew">${icon('plus')}Add category</button></div>` : ''}
      ${
        policies.length
          ? html`<div class="list">${policies.map((p) => policyRow(p, admin))}</div>`
          : empty({
              icon: 'clock',
              title: 'No escalation policies yet',
              text: admin
                ? 'Add a category so its requests escalate on a schedule.'
                : 'Your building team has not set any escalation schedules yet.',
            })
      }`;
  }

  /** Admin: add a category or edit thresholds. Saves, then reloads the view. */
  function policyDialog(p) {
    return modal({
      title: p ? `Edit ${label(p.category)} policy` : 'Add escalation policy',
      submit: 'Save policy',
      body: html`${
        p
          ? field({
              label: 'Category',
              name: 'category',
              required: true,
              value: p.category,
              attrs: 'readonly',
            })
          : field({
              label: 'Category',
              name: 'category',
              required: true,
              placeholder: 'e.g. Lift',
              attrs: 'maxlength="40"',
            })
      }
        ${field({ label: 'Thresholds (hours)', name: 'hours', required: true, value: p && Array.isArray(p.hours) ? p.hours.join(', ') : '', placeholder: 'e.g. 1, 4, 24', hint: 'Up to 3 whole hours, strictly increasing. Urgent requests use half.' })}`,
      onSubmit: async (d) => {
        const category = String(d.category || '').trim();
        if (!category) throw new Error('Enter a category.');
        const hours = parseHours(d.hours);
        await api('/api/help/policies', { category, hours });
        toast('Policy saved');
        await draw();
      },
    });
  }

  const draw = async () => {
    mount(root, shell(loading()));
    const body =
      tab === 'policies' && isStaff(role)
        ? await policiesView()
        : tab === 'requests'
          ? await requestsView()
          : await servicesView();
    mount(root, shell(body));
  };

  function newRequest(prefill = '') {
    return modal({
      title: 'New request',
      submit: 'Send request',
      body: html`${field({ label: 'Title', name: 'title', required: true, placeholder: 'e.g. Hallway light flickers', attrs: 'maxlength="120"' })}
        <div class="fld"><label for="help-cat">Category</label>
          <input id="help-cat" name="category" list="help-cats" required placeholder="Choose or type">
          <datalist id="help-cats">${CATEGORIES.map((c) => html`<option value="${c}"></option>`)}</datalist></div>
        ${field({ label: 'Location', name: 'location', required: true, value: prefill, placeholder: 'e.g. Block B, level 2' })}
        ${field({ label: 'Description', name: 'description', type: 'textarea', required: true, rows: 4 })}
        ${field({ label: 'Urgent', name: 'urgent', type: 'checkbox', hint: 'Urgent requests escalate twice as fast.' })}
        ${photoBlock()}`,
      onOpen: wirePhoto,
      onSubmit: async (d, form) => {
        const photo = await readPhoto(form);
        await api('/api/help', { ...d, photo });
        toast('Request sent');
        await draw();
      },
    });
  }

  async function openDetail(id) {
    let t;
    try {
      t = await api('/api/help/' + encodeURIComponent(id));
    } catch (e) {
      return toast(e.message, 'err');
    }
    let changed = false;
    await modal({
      title: t.title,
      wide: true,
      submit: 'Post comment',
      body: detailBody(t, role),
      onOpen: (dlg) => {
        wirePhoto(dlg);
        acts(dlg, {
          status: async ({ to }) => {
            await api(`/api/help/${encodeURIComponent(id)}/status`, { status: to });
            toast('Status updated');
            changed = true;
            dlg.close();
          },
          rate: async ({ n }) => {
            await api(`/api/help/${encodeURIComponent(id)}/rating`, { rating: Number(n) });
            toast('Thanks for rating');
            changed = true;
            dlg.close();
          },
        });
      },
      onSubmit: async (d, form) => {
        const photo = await readPhoto(form);
        await api(`/api/help/${encodeURIComponent(id)}/comment`, { body: d.body, photo });
        toast('Comment posted');
        changed = true;
      },
    });
    if (changed) {
      await draw();
      await openDetail(id);
    }
  }

  function book(id) {
    const p = services.find((x) => String(x.id) === String(id));
    if (!p) return;
    return modal({
      title: 'Book ' + p.name,
      submit: 'Request booking',
      body: html`<p class="muted">${label(p.category)}${p.phone ? ` · ${p.phone}` : ''}</p>
        ${field({ label: 'What do you need?', name: 'details', type: 'textarea', required: true, rows: 3, placeholder: 'Describe the job' })}
        ${field({ label: 'Preferred time', name: 'scheduled_at', type: 'datetime-local', required: true, min: toLocalInput() })}`,
      onSubmit: async (d) => {
        if (!(new Date(d.scheduled_at) > Date.now())) throw new Error('Pick a time in the future.');
        await api('/api/services', {
          provider_id: p.id,
          details: d.details,
          scheduled_at: fromLocalInput(d.scheduled_at),
        });
        toast('Booking requested');
        await draw();
      },
    });
  }

  function addProvider() {
    return modal({
      title: 'Add provider',
      submit: 'Add provider',
      body: html`${field({ label: 'Name', name: 'name', required: true })}
        ${field({ label: 'Category', name: 'category', required: true, placeholder: 'e.g. Cleaning' })}
        ${field({ label: 'Phone', name: 'phone', type: 'tel', required: true })}`,
      onSubmit: async (d) => {
        await api('/api/providers', d);
        toast('Provider added');
        await draw();
      },
    });
  }

  /** Admin tool: printable QR that opens a pre-filled request for a named location. */
  function openQr() {
    return modal({
      title: 'Facility QR',
      wide: false,
      body: html`<p class="muted">Print a code for a shared space. Scanning it opens a pre-filled request.</p>
        ${field({ label: 'Location name', name: 'loc', placeholder: 'e.g. Pool, Gym, Bin store' })}
        <div class="help-qr" aria-live="polite"></div>
        <button type="button" class="btn no-print" data-act="printQr">${icon('printer')}Print</button>`,
      onOpen: (dlg) => {
        const inp = dlg.querySelector('input[name=loc]'),
          box = dlg.querySelector('.help-qr');
        inp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') e.preventDefault();
        });
        const paint = () => {
          const v = inp.value.trim();
          mount(
            box,
            v
              ? html`<div class="qr"><img src="${qrUrl(location.origin + '/#help?location=' + encodeURIComponent(v))}" width="240" height="240" alt="QR code for ${v}"></div>`
              : html`<p class="muted">Enter a name to generate the code.</p>`,
          );
        };
        inp.addEventListener('input', paint);
        paint();
        acts(dlg, {
          printQr: () => {
            document.body.classList.add('help-printing');
            window.addEventListener('afterprint', () => document.body.classList.remove('help-printing'), {
              once: true,
            });
            window.print();
          },
        });
      },
    });
  }

  async function orderStatus(id, to) {
    if (
      to === 'cancelled' &&
      !(await confirmBox('Cancel this booking?', { title: 'Cancel booking', ok: 'Cancel booking' }))
    )
      return;
    await api(`/api/services/${encodeURIComponent(id)}/status`, { status: to });
    toast(ORDER_TOAST[to] || 'Booking updated');
    await draw();
  }

  acts(root, {
    tab: ({ tab: t }) => {
      tab = t;
      return draw();
    },
    filter: ({ status: s }) => {
      status = s;
      return draw();
    },
    retry: () => draw(),
    newReq: () => newRequest(),
    open: ({ id }) => openDetail(id),
    qr: () => openQr(),
    book: ({ id }) => book(id),
    addProvider: () => addProvider(),
    orderStatus: ({ id, to }) => orderStatus(id, to),
    policyNew: () => policyDialog(null),
    policyEdit: ({ cat }) => {
      const p = policies.find((x) => x.category === cat);
      return p ? policyDialog(p) : toast('Reload the list and try again.', 'err');
    },
  });

  await draw();
  // Facility QR deep link: #help?location=Pool opens a pre-filled request.
  const loc = ctx.params?.get('location');
  if (loc) {
    history.replaceState(null, '', '#help');
    newRequest(loc.slice(0, 120));
  }
}
