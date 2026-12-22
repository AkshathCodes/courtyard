import {
  html,
  raw,
  esc,
  api,
  icon,
  mount,
  acts,
  toast,
  modal,
  confirmBox,
  field,
  pageHead,
  loading,
  empty,
  errorBox,
  badge,
  label,
  fmtDT,
  fmtDate,
  fmtTime,
  rel,
  toLocalInput,
  fromLocalInput,
  qrUrl,
  safeUrl,
  loadScript,
  fileToDataUrl,
} from '../ui.js';

const H = 36e5,
  DAY = 24 * H;
const TABS = [
  ['passes', 'Passes', 'ticket'],
  ['parcels', 'Parcels', 'package'],
  ['materials', 'Materials', 'boxes'],
  ['staff', 'Staff passes', 'id-card'],
  ['history', 'History', 'history'],
  ['events', 'Activity log', 'scroll-text'],
];
const MAX_PHOTO = 1_000_000;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
/** Only inline JPEG/PNG/WebP data URLs are rendered as images. */
const photoSrc = (m) => (m?.has_photo ? '/api/gate/materials/' + m.id + '/photo' : '');
const TYPES = [
  ['visitor', 'Visitor'],
  ['delivery', 'Delivery'],
];
const E = encodeURIComponent;
const t = (x) => Date.parse(x) || 0;
const by =
  (f, dir = 1) =>
  (a, b) =>
    dir * (t(f(a)) - t(f(b)));
const listOf = (d) => (Array.isArray(d) ? d : Object.values(d || {}).find(Array.isArray) || []);
/** GET that treats 403 as "nothing visible to this role". */
const quiet = (p) =>
  api(p).catch((e) => {
    if (e.status === 403) return [];
    throw e;
  });
const attrs = (d) =>
  raw(
    Object.entries(d)
      .map(([k, v]) => ` data-${k}="${esc(v)}"`)
      .join(''),
  );
const btn = (act, text, ic, cls = 'btn sm', data = {}) =>
  html`<button type="button" class="${cls}" data-act="${act}"${attrs(data)}>${icon(ic)}${text}</button>`;
const iconBtn = (act, ic, name) =>
  html`<button type="button" class="icon-btn" data-act="${act}" aria-label="${name}">${icon(ic)}</button>`;
const section = (title, rows) =>
  rows.length
    ? html`<h2 class="sec">${title} <span class="muted num">${rows.length}</span></h2><div class="list">${rows}</div>`
    : '';
/** Validates a datetime-local pair and returns ISO strings. */
const checkSpan = (a, b, max) => {
  if (!(new Date(b) > new Date(a))) throw new Error('Valid until must be after valid from.');
  if (new Date(b) - new Date(a) > max)
    throw new Error(`Valid window can be at most ${max === DAY ? '24 hours' : '30 days'}.`);
  return [fromLocalInput(a), fromLocalInput(b)];
};
const timeFields = (from, until) =>
  html`<div class="grid2">${field({ label: 'Valid from', name: 'valid_from', type: 'datetime-local', required: true, value: toLocalInput(from) })}${field({ label: 'Valid until', name: 'valid_until', type: 'datetime-local', required: true, value: toLocalInput(until) })}</div>`;
const unitField = (units) =>
  field({
    label: 'Unit',
    name: 'unit_id',
    type: 'select',
    required: true,
    options: units.map((u) => [u.id, u.label]),
  });
const unitId = (units, v) => units.find((u) => String(u.id) === String(v))?.id ?? v;

export default async function render(root, ctx) {
  const role = ctx.user?.role;
  const isRes = role === 'resident',
    isGuard = role === 'guard',
    isAdmin = role === 'admin';
  const canDecide = isRes || isAdmin; // decide passes, revoke staff passes
  const seeLog = isGuard || isAdmin;
  const tabs = TABS.filter(([id]) => (id !== 'events' || seeLog) && (id !== 'history' || isRes));
  const asked = ctx.params?.get('tab');
  const state = { tab: tabs.some(([id]) => id === asked) ? asked : 'passes', q: '', hl: null, code: null };
  const cache = new Map(),
    mats = new Map();
  let units;
  const getUnits = async () => (units ??= (await api('/api/household')).units || []);
  const unitName = (id) =>
    units?.find((u) => String(u.id) === String(id))?.label ||
    (String(id) === String(ctx.user?.unit_id) ? ctx.user.unit : `Unit #${id}`);

  const write = async (path, body, msg) => {
    await api(path, body);
    toast(msg);
    await draw();
  };
  const findPass = (v) => {
    state.q = String(v ?? '').trim();
    state.hl = state.q || null;
    state.code = null;
    return draw();
  };

  // ---- modals ----
  const newPass = () =>
    modal({
      title: 'New preapproval',
      submit: 'Create pass',
      body: html`${field({ label: 'Visitor name', name: 'visitor_name', required: true })}
      ${field({ label: 'Phone', name: 'phone', type: 'tel' })}
      ${field({ label: 'Purpose', name: 'purpose', required: true, placeholder: 'e.g. Dinner, delivery' })}
      ${field({ label: 'Pass type', name: 'pass_type', type: 'select', value: 'visitor', options: TYPES })}
      ${timeFields(new Date(), new Date(Date.now() + 4 * H))}
      <p class="hint">Valid for up to 24 hours, starting within the next 30 days.</p>`,
      onSubmit: async (d) => {
        const [valid_from, valid_until] = checkSpan(d.valid_from, d.valid_until, DAY);
        await api('/api/gate/passes', {
          visitor_name: d.visitor_name,
          phone: d.phone || undefined,
          purpose: d.purpose,
          pass_type: d.pass_type,
          valid_from,
          valid_until,
        });
        toast('Preapproval created');
        await draw();
      },
    });

  const newWalkin = async () => {
    const list = await getUnits();
    if (!list.length) return toast('No units found for this site.', 'err');
    return modal({
      title: 'Record walk-in',
      submit: 'Record walk-in',
      body: html`${field({ label: 'Visitor name', name: 'visitor_name', required: true })}
        ${field({ label: 'Phone', name: 'phone', type: 'tel' })}
        ${field({ label: 'Purpose', name: 'purpose', required: true })}
        ${field({ label: 'Pass type', name: 'pass_type', type: 'select', value: 'visitor', options: TYPES })}
        ${unitField(list)}
        <p class="hint">The resident is asked to approve the visitor before entry.</p>`,
      onSubmit: async (d) => {
        await api('/api/gate/walk-ins', {
          visitor_name: d.visitor_name,
          phone: d.phone || undefined,
          purpose: d.purpose,
          pass_type: d.pass_type,
          unit_id: unitId(list, d.unit_id),
        });
        toast('Walk-in recorded, awaiting resident approval');
        await draw();
      },
    });
  };

  const newParcel = async () => {
    const list = await getUnits();
    return modal({
      title: 'Record parcel',
      submit: 'Record parcel',
      body: html`${unitField(list)}
        ${field({ label: 'Recipient name', name: 'recipient_name', required: true })}
        ${field({ label: 'Description', name: 'description', required: true, placeholder: 'e.g. Brown box, medium' })}`,
      onSubmit: async (d) => {
        await api('/api/gate/parcels', {
          unit_id: unitId(list, d.unit_id),
          recipient_name: d.recipient_name,
          description: d.description,
        });
        toast('Parcel recorded');
        await draw();
      },
    });
  };

  const newStaff = () =>
    modal({
      title: 'New staff pass',
      submit: 'Create pass',
      body: html`${field({ label: 'Staff name', name: 'staff_name', required: true, placeholder: 'e.g. Rosa (cleaner)' })}
      ${field({ label: 'Purpose', name: 'purpose', required: true })}
      ${timeFields(new Date(), new Date(Date.now() + DAY))}
      <p class="hint">Staff passes last up to 30 days.</p>`,
      onSubmit: async (d) => {
        const [valid_from, valid_until] = checkSpan(d.valid_from, d.valid_until, 30 * DAY);
        await api('/api/gate/staff-passes', {
          staff_name: d.staff_name,
          purpose: d.purpose,
          valid_from,
          valid_until,
        });
        toast('Staff pass created');
        await draw();
      },
    });

  const showPass = ({ id }) => {
    const p = cache.get(id);
    if (!p) return;
    return modal({
      title: 'Your visitor pass',
      body: html`<div class="qr"><img src="${safeUrl(qrUrl('courtyard-pass:' + p.code))}" width="220" height="220" alt="QR code for pass ${p.id}"></div>
        <dl class="kv"><dt>Visitor</dt><dd>${p.visitor_name}</dd><dt>Pass</dt><dd class="num">#${p.id}</dd><dt>Type</dt><dd>${label(p.pass_type)}</dd><dt>Valid</dt><dd>${fmtDT(p.valid_from)} → ${fmtDT(p.valid_until)}</dd><dt>Status</dt><dd>${badge(p.status)}</dd></dl>
        <p class="hint">Show this code at the gate. It works only during the valid window.</p>`,
    });
  };

  const newMaterial = () =>
    modal({
      title: 'New material pass',
      submit: 'Create pass',
      body: html`${field({ label: 'Carrier', name: 'carrier', required: true, placeholder: 'e.g. Movers & Co, or the person carrying it', attrs: 'maxlength="120"' })}
      ${field({ label: 'What is leaving or arriving', name: 'description', type: 'textarea', rows: 3, required: true, placeholder: 'e.g. 2 cartons of books, 1 desk chair', attrs: 'maxlength="1000"' })}
      ${field({ label: 'Photo', name: 'photo', type: 'file', hint: 'JPEG, PNG or WebP, under 1 MB.', attrs: `accept="${PHOTO_TYPES.join(',')}"` })}
      <p class="hint">The gate can release the items for 24 hours. You can revoke the pass any time before release.</p>`,
      onSubmit: async (d, form) => {
        const file = form.querySelector('[name=photo]')?.files?.[0];
        const body = { carrier: d.carrier, description: d.description };
        if (file) {
          if (!PHOTO_TYPES.includes(file.type)) throw new Error('Photo must be a JPEG, PNG or WebP image.');
          if (file.size >= MAX_PHOTO) throw new Error('Photo must be under 1 MB. Try a smaller image.');
          body.photo = await fileToDataUrl(file);
        }
        await api('/api/gate/materials', body);
        toast('Material pass created');
        await draw();
      },
    });

  const showPhoto = ({ id }) => {
    const m = mats.get(String(id)),
      src = photoSrc(m);
    if (!src) return;
    return modal({
      title: `Material pass #${m.id}`,
      wide: true,
      body: html`<img class="mat-full" src="${src}" alt="Photo of ${m.description}"><p class="muted">${m.description}</p>`,
    });
  };

  const revokeMaterial = async ({ id }) => {
    if (
      !(await confirmBox('Revoke this material pass? The gate will no longer release these items.', {
        title: 'Revoke material pass',
        ok: 'Revoke',
      }))
    )
      return;
    return write(`/api/gate/materials/${E(id)}/revoke`, {}, 'Material pass revoked');
  };
  const releaseMaterial = async ({ id }) => {
    const m = mats.get(String(id));
    if (
      !(await confirmBox(
        `Confirm the items match: ${m?.description || 'listed items'}${m?.carrier ? ` (carrier: ${m.carrier})` : ''}.`,
        { title: 'Release materials', ok: 'Release', danger: false },
      ))
    )
      return;
    return write(`/api/gate/materials/${E(id)}/release`, {}, 'Materials released');
  };

  const revokeStaff = async ({ id, name }) => {
    if (
      !(await confirmBox(`Revoke ${name || 'this'} staff pass? Entry stops immediately.`, {
        title: 'Revoke staff pass',
        ok: 'Revoke',
      }))
    )
      return;
    return write(`/api/gate/staff-passes/${E(id)}/revoke`, {}, 'Staff pass revoked');
  };

  const cancelPass = async ({ id }) => {
    if (
      !(await confirmBox('Cancel this visitor pass? The visitor will no longer be able to enter with it.', {
        title: 'Cancel visitor pass',
        ok: 'Yes, cancel pass',
      }))
    )
      return;
    return write(`/api/gate/passes/${E(id)}/cancel`, {}, 'Visitor pass cancelled');
  };

  /** Staff attendance loads only when the button is pressed; failures show inside the dialog. */
  const showAttendance = ({ id, name }) =>
    modal({
      title: `Attendance${name ? ' · ' + name : ''}`,
      body: html`<div class="att">${loading(2)}</div>`,
      onOpen: async (d) => {
        const box = d.querySelector('.att');
        try {
          const rows = listOf(await api(`/api/gate/staff-passes/${E(id)}/attendance`));
          mount(
            box,
            rows.length
              ? html`<div class="list">${rows.map(
                  (a) =>
                    html`<div class="row"><div class="row-main"><div class="row-title">${fmtDate(a.created_at)} · ${fmtTime(a.created_at)}</div></div><div class="row-side">${badge(a.event_type || 'event')}</div></div>`,
                )}</div>`
              : empty({
                  icon: 'scroll-text',
                  title: 'No attendance yet',
                  text: 'Check-ins and check-outs for this pass appear here.',
                }),
          );
        } catch (e) {
          mount(box, errorBox(e));
        }
      },
    });

  /** Camera QR scanner. Loads jsQR lazily; stops all tracks on close. */
  const scanQr = async () => {
    let found = null,
      stream = null,
      raf = 0;
    const stop = () => {
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((tr) => tr.stop());
      stream = null;
    };
    await modal({
      title: 'Scan pass QR',
      body: html`<video class="scan" playsinline muted aria-label="Camera preview"></video><canvas hidden></canvas><p class="hint">Hold the pass QR code inside the frame.</p>`,
      onOpen: async (d) => {
        d.addEventListener('close', stop);
        const v = d.querySelector('video'),
          c = d.querySelector('canvas'),
          g = c.getContext('2d', { willReadFrequently: true });
        try {
          await loadScript('/jsqr.js');
          const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
          if (!d.open) {
            s.getTracks().forEach((tr) => tr.stop());
            return;
          }
          stream = s;
          v.srcObject = s;
          await v.play();
        } catch {
          toast('Camera unavailable. Use Find pass instead.', 'err');
          d.close();
          return;
        }
        const tick = () => {
          if (!stream) return;
          if (v.readyState >= 2 && window.jsQR) {
            c.width = v.videoWidth;
            c.height = v.videoHeight;
            g.drawImage(v, 0, 0, c.width, c.height);
            const px = g.getImageData(0, 0, c.width, c.height);
            const code = window.jsQR(px.data, c.width, c.height);
            const m = /^courtyard-pass:(.+)$/.exec(code?.data || '');
            if (m) {
              found = m[1];
              d.close();
              return;
            }
          }
          raf = requestAnimationFrame(tick);
        };
        tick();
      },
    });
    stop();
    if (found) {
      state.tab = 'passes';
      state.q = '';
      state.hl = null;
      state.code = found;
      return draw();
    }
  };

  // ---- views (each returns trusted Raw HTML) ----
  async function passesView() {
    const all = listOf(
      await quiet(
        '/api/gate/passes' + (state.code ? '?code=' + E(state.code) : state.hl ? '?id=' + E(state.hl) : ''),
      ),
    );
    all.forEach((p) => cache.set(String(p.id), p));
    const now = Date.now();
    const live = (p) =>
      p.status === 'approved' && t(p.valid_from) <= now && now <= t(p.valid_until) && !p.checked_out_at;
    const over = (p) => p.status !== 'approved' || !!p.checked_out_at || t(p.valid_until) < now;
    const rows = state.hl ? all.filter((p) => String(p.id) === state.hl) : all;
    const g = { act: [], up: [], past: [] };
    for (const p of rows) (p.status === 'pending' || live(p) ? g.act : over(p) ? g.past : g.up).push(p);
    g.act.sort(by((p) => p.valid_from));
    g.up.sort(by((p) => p.valid_from));
    g.past.sort(by((p) => p.valid_until, -1));

    const row = (p, group) => {
      const b = [];
      const inWin = t(p.valid_from) <= now && now <= t(p.valid_until);
      if (p.status === 'pending') {
        if (canDecide)
          b.push(
            btn('decide', 'Approve', 'check', 'btn sm primary', { id: p.id, decision: 'approve' }),
            btn('decide', 'Deny', 'x', 'btn sm danger', { id: p.id, decision: 'deny' }),
          );
        else b.push(html`<span class="muted">Awaiting resident</span>`);
      }
      if (isRes && p.status === 'approved' && group !== 'past')
        b.push(btn('show-pass', 'Show pass', 'qr-code', 'btn sm', { id: p.id }));
      if (isRes && p.status === 'approved' && !p.checked_in_at && now <= t(p.valid_until))
        b.push(btn('cancel-pass', 'Cancel pass', 'ban', 'btn sm danger', { id: p.id }));
      if (isGuard && p.status === 'approved' && !p.checked_out_at) {
        if (p.checked_in_at) b.push(btn('check-out', 'Check out', 'log-out', 'btn sm', { id: p.id }));
        else if (inWin) b.push(btn('check-in', 'Check in', 'log-in', 'btn sm primary', { id: p.id }));
      }
      return html`<div class="row${state.hl || state.code ? ' hl' : ''}">
        <div class="row-main">
          <div class="row-title">${p.visitor_name || 'Visitor'} <span class="muted">· ${label(p.pass_type)}</span></div>
          <div class="row-meta">${p.purpose || 'No purpose given'} · ${fmtDT(p.valid_from)} → ${fmtDT(p.valid_until)}</div>
          <div class="row-meta"><span class="num">#${p.id}</span> · ${rel(p.valid_until)}</div>
        </div>
        <div class="row-side"><div class="cluster">${badge(p.status)}${p.checked_in_at && !p.checked_out_at ? badge('checked_in') : ''}</div><div class="cluster">${b}</div></div>
      </div>`;
    };

    const tools = html`<div class="cluster toolbar">${isRes ? btn('new-pass', 'New preapproval', 'plus', 'btn primary') : ''}${isGuard ? html`${btn('walkin', 'Record walk-in', 'user-plus', 'btn primary')}${btn('scan', 'Scan QR', 'scan-line')}` : ''}</div>`;
    const find = isGuard
      ? html`<div class="cluster find">${field({ label: 'Find pass', name: 'q', type: 'search', value: state.q, placeholder: 'Pass number', hint: 'Pass numbers can be guessed. Confirm the visitor by name or scan their QR code.', attrs: 'data-change="find"' })}${state.hl || state.code ? iconBtn('clear-find', 'x', 'Clear pass search') : ''}</div>`
      : '';

    let content;
    if (state.code && !rows.length) {
      content = empty({
        icon: 'search',
        title: 'QR code not recognized',
        text: 'This code does not match any pass here. Ask the resident to open the pass again, or record a walk-in.',
        action: btn('clear-find', 'Show all passes', 'list'),
      });
    } else if (!all.length) {
      const e = isRes
        ? {
            title: 'No visitors yet',
            text: 'Pre-approve guests and deliveries so they can enter quickly.',
            action: btn('new-pass', 'New preapproval', 'plus', 'btn primary'),
          }
        : isGuard
          ? {
              title: 'No passes yet',
              text: 'Record a walk-in when a visitor arrives without a pass.',
              action: btn('walkin', 'Record walk-in', 'user-plus', 'btn primary'),
            }
          : { title: 'No passes yet', text: 'Passes for this site will appear here.' };
      content = empty({ icon: 'ticket', ...e });
    } else if (!rows.length) {
      content = empty({
        icon: 'search',
        title: `No pass #${state.hl}`,
        text: "Check the number on the visitor's pass, or scan its QR code.",
        action: btn('clear-find', 'Show all passes', 'list'),
      });
    } else {
      content = html`${section(
        'Pending action',
        g.act.map((p) => row(p, 'act')),
      )}${section(
        'Active & upcoming',
        g.up.map((p) => row(p, 'up')),
      )}${section(
        'Past',
        g.past.map((p) => row(p, 'past')),
      )}`;
    }
    return html`${tools}${find}${content}`;
  }

  async function parcelsView() {
    const all = listOf(await quiet('/api/gate/parcels'));
    if (!all.length)
      return empty({
        icon: 'package',
        title: 'No parcels',
        text: isGuard
          ? 'Record parcels as they arrive so residents are notified.'
          : 'Deliveries for your unit appear here.',
        action: isGuard ? btn('new-parcel', 'Record parcel', 'package-plus', 'btn primary') : '',
      });
    const row = (x) => {
      const b =
        isRes && !x.collected_at
          ? btn('collect', 'Mark collected', 'package-check', 'btn sm primary', { id: x.id })
          : '';
      return html`<div class="row"><div class="row-main"><div class="row-title">${x.recipient_name || 'Recipient'}</div><div class="row-meta">${x.description || 'No description'} · Unit ${x.unit_label ?? x.unit_id ?? '—'}</div><div class="row-meta">Received ${fmtDT(x.created_at)}${x.collected_at ? html` · collected ${fmtDT(x.collected_at)}` : ''}</div></div><div class="row-side">${x.collected_at ? badge('collected') : badge('awaiting pickup', 'amber')}${b}</div></div>`;
    };
    const tools = isGuard
      ? html`<div class="cluster toolbar">${btn('new-parcel', 'Record parcel', 'package-plus', 'btn primary')}</div>`
      : '';
    return html`${tools}${section('Awaiting pickup', all.filter((x) => !x.collected_at).map(row))}${section('Collected', all.filter((x) => x.collected_at).map(row))}`;
  }

  async function materialsView() {
    const [got] = await Promise.all([
      quiet('/api/gate/materials'),
      isRes ? null : getUnits().catch(() => []),
    ]);
    const all = listOf(got);
    mats.clear();
    all.forEach((m) => mats.set(String(m.id), m));
    const now = Date.now();
    const valid = (m) => m.status === 'active' && t(m.created_at) + DAY > now;
    const state_ = (m) => (m.status === 'active' && !valid(m) ? 'expired' : m.status);
    const row = (m) => {
      const b = [],
        src = photoSrc(m),
        ok = valid(m);
      if (ok && (isRes || isAdmin))
        b.push(btn('revoke-mat', 'Revoke', 'ban', 'btn sm danger', { id: m.id }));
      if (ok && (isGuard || isAdmin))
        b.push(btn('release-mat', 'Release', 'package-check', 'btn sm primary', { id: m.id }));
      return html`<div class="row">
        ${src ? html`<button type="button" class="mat-thumb" data-act="mat-photo" data-id="${m.id}" aria-label="View photo for material pass #${m.id}"><img src="${src}" alt="" width="56" height="56" loading="lazy"></button>` : html`<span class="arch-ic">${icon('boxes')}</span>`}
        <div class="row-main">
          <div class="row-title">${m.description}</div>
          <div class="row-meta">Carrier ${m.carrier}${isRes ? '' : html` · ${unitName(m.unit_id)}`}</div>
          <div class="row-meta"><span class="num">#${m.id}</span> · created ${fmtDT(m.created_at)}${m.status === 'active' ? html` · ${ok ? `valid until ${fmtDT(t(m.created_at) + DAY)}` : 'validity ended'}` : ''}</div>
        </div>
        <div class="row-side"><div class="cluster">${badge(state_(m))}</div><div class="cluster">${b}</div></div>
      </div>`;
    };
    const tools = isRes
      ? html`<div class="cluster toolbar">${btn('new-mat', 'New material pass', 'plus', 'btn primary')}</div>`
      : '';
    if (!all.length)
      return empty({
        icon: 'boxes',
        title: 'No material passes',
        text: isRes
          ? 'Moving furniture or goods in or out? Create a pass so the gate can release them.'
          : 'Residents\u2019 material passes appear here for release at the gate.',
        action: isRes ? btn('new-mat', 'New material pass', 'plus', 'btn primary') : '',
      });
    const act = all.filter(valid).sort(by((m) => m.created_at, -1)),
      done = all.filter((m) => !valid(m)).sort(by((m) => m.created_at, -1));
    return html`${tools}${section(isRes ? 'Active' : 'Ready for release', act.map(row))}${section('Released, revoked or expired', done.map(row))}`;
  }

  async function staffView() {
    const all = listOf(await quiet('/api/gate/staff-passes'));
    const now = Date.now();
    const live = (x) => x.status !== 'revoked' && !x.revoked_at && t(x.valid_until) > now;
    // Latest attendance event decides presence; checked_in_at is set only while checked in.
    const inside = (x) =>
      x.last_attendance ? x.last_attendance === 'check-in' : !!x.checked_in_at && !x.checked_out_at;
    const row = (x) => {
      const b = [],
        here = inside(x);
      if (isRes || isGuard || isAdmin)
        b.push(
          btn('staff-attendance', 'Attendance', 'history', 'btn sm', { id: x.id, name: x.staff_name }),
        );
      if (canDecide && live(x))
        b.push(btn('revoke-staff', 'Revoke', 'ban', 'btn sm danger', { id: x.id, name: x.staff_name }));
      if (isGuard) {
        // Always let the guard close out someone who is inside, even if the pass was revoked or expired.
        if (here) b.push(btn('staff-out', 'Check out', 'log-out', 'btn sm', { id: x.id }));
        else if (live(x) && t(x.valid_from) <= now)
          b.push(btn('staff-in', 'Check in', 'log-in', 'btn sm primary', { id: x.id }));
      }
      const st = x.status === 'revoked' || x.revoked_at ? 'revoked' : live(x) ? 'active' : 'expired';
      const att = here
        ? html` · in since ${fmtDT(x.checked_in_at || x.last_attendance_at)}`
        : x.last_attendance === 'check-out' && x.last_attendance_at
          ? html` · left ${fmtDT(x.last_attendance_at)}`
          : '';
      return html`<div class="row"><div class="row-main"><div class="row-title">${x.staff_name || 'Staff'}</div><div class="row-meta">${x.purpose || 'No purpose given'} · ${fmtDT(x.valid_from)} → ${fmtDT(x.valid_until)}${att}</div></div><div class="row-side"><div class="cluster">${badge(st)}${here ? badge('checked_in') : ''}</div><div class="cluster">${b}</div></div></div>`;
    };
    const tools = isRes
      ? html`<div class="cluster toolbar">${btn('new-staff', 'New staff pass', 'plus', 'btn primary')}</div>`
      : '';
    if (!all.length)
      return empty({
        icon: 'id-card',
        title: 'No staff passes',
        text: 'Cleaners, contractors and caregivers can get a time-limited pass.',
        action: isRes ? btn('new-staff', 'New staff pass', 'plus', 'btn primary') : '',
      });
    const cur = (x) => live(x) || inside(x);
    return html`${tools}${section(
      'Active, upcoming or on site',
      all
        .filter(cur)
        .sort(by((x) => x.valid_from))
        .map(row),
    )}${section(
      'Ended or revoked',
      all
        .filter((x) => !cur(x))
        .sort(by((x) => x.valid_until, -1))
        .map(row),
    )}`;
  }

  async function eventsView() {
    const all = listOf(await quiet('/api/gate/events'));
    if (!all.length)
      return empty({
        icon: 'scroll-text',
        title: 'No activity yet',
        text: 'Check-ins, decisions and parcel handoffs are logged here.',
      });
    return html`<div class="list">${all.map((e) => html`<div class="row"><div class="row-main"><div class="row-title">${label(e.event_type || e.action || 'event')}</div><div class="row-meta">${e.details || ''}${e.unit_id ? ` · Unit #${e.unit_id}` : ''}${e.pass_id ? ` · Pass #${e.pass_id}` : e.staff_pass_id ? ` · Staff pass #${e.staff_pass_id}` : e.parcel_id ? ` · Parcel #${e.parcel_id}` : ''}</div></div><div class="row-side"><span class="muted num">${fmtDT(e.created_at || e.at)}</span></div></div>`)}</div>`;
  }

  /** Resident-only; fetched when the tab is opened (draw() runs views lazily). */
  async function historyView() {
    const all = listOf(await api('/api/gate/history'));
    if (!all.length)
      return empty({
        icon: 'history',
        title: 'No movements yet',
        text: 'Check-ins and check-outs for your visitors and staff appear here.',
      });
    return html`<div class="list">${all.map(
      (x) =>
        html`<div class="row"><div class="row-main"><div class="row-title">${x.name || 'Unnamed guest'}</div>${x.details ? html`<div class="row-meta">${x.details}</div>` : ''}<div class="row-meta num">${fmtDate(x.created_at)} · ${fmtTime(x.created_at)}</div></div><div class="row-side">${badge(x.event_type || 'event')}</div></div>`,
    )}</div>`;
  }

  const views = {
    passes: passesView,
    parcels: parcelsView,
    materials: materialsView,
    staff: staffView,
    history: historyView,
    events: eventsView,
  };
  const shell = (
    body,
  ) => html`${pageHead('Visitors & gate', 'Passes, parcels, materials and staff access for this site.')}
    <div class="seg" role="tablist" aria-label="Gate sections">${tabs.map(([id, name, ic]) => html`<button type="button" role="tab" aria-selected="${String(id === state.tab)}" data-act="tab" data-tab="${id}">${icon(ic)}${name}</button>`)}</div>
    <div class="stack">${body}</div>`;

  let revision = 0;
  root.addEventListener('gate-refresh', () => draw(true));
  async function draw(quiet = false) {
    const current = ++revision;
    if (!quiet) mount(root, shell(loading(3)));
    let body;
    try {
      body = await views[state.tab]();
    } catch (e) {
      body = errorBox(e, 'reload');
    }
    if (current === revision) mount(root, shell(body));
  }

  acts(root, {
    reload: () => draw(),
    tab: (d) => {
      state.tab = d.tab;
      return draw();
    },
    'new-pass': newPass,
    walkin: newWalkin,
    'new-parcel': newParcel,
    'new-staff': newStaff,
    scan: scanQr,
    find: (_, el) => findPass(el.value),
    'clear-find': () => findPass(''),
    decide: ({ id, decision }) =>
      write(
        `/api/gate/passes/${E(id)}/decision`,
        { decision },
        decision === 'approve' ? 'Visitor approved' : 'Visitor denied',
      ),
    'check-in': ({ id }) => write(`/api/gate/passes/${E(id)}/check-in`, {}, 'Visitor checked in'),
    'check-out': ({ id }) => write(`/api/gate/passes/${E(id)}/check-out`, {}, 'Visitor checked out'),
    'show-pass': showPass,
    'cancel-pass': cancelPass,
    'staff-attendance': showAttendance,
    collect: ({ id }) => write(`/api/gate/parcels/${E(id)}/collect`, {}, 'Parcel marked collected'),
    'revoke-staff': revokeStaff,
    'new-mat': newMaterial,
    'mat-photo': showPhoto,
    'revoke-mat': revokeMaterial,
    'release-mat': releaseMaterial,
    'staff-in': ({ id }) => write(`/api/gate/staff-passes/${E(id)}/check-in`, {}, 'Staff checked in'),
    'staff-out': ({ id }) => write(`/api/gate/staff-passes/${E(id)}/check-out`, {}, 'Staff checked out'),
  });

  await draw();
}
