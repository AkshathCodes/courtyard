import {
  api,
  html,
  mount,
  icon,
  badge,
  money,
  fmtDate,
  fmtTime,
  rel,
  can,
  loading,
  empty,
  acts,
  label,
} from '../ui.js';
import { panorama } from '../art.js';

const arr = (r) =>
  r.status === 'fulfilled' && r.value != null
    ? Array.isArray(r.value)
      ? r.value
      : Object.values(r.value || {}).find(Array.isArray) || []
    : null;
const greet = () => {
  const h = new Date().getHours();
  return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};
const slotDate = (d, h) => {
  const [y, m, dd] = String(d).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, dd, h));
};
const dd = (v) => fmtDate(/^\d{4}-\d{2}-\d{2}$/.test(v ?? '') ? `${v}T12:00:00` : v);
// Amenity slots are UTC hours: label them in UTC so the day never shifts.
const UTC = { timeZone: 'UTC' };
const dateTile = (d, utc) =>
  html`<span class="date-tile" aria-hidden="true"><span>${d.toLocaleDateString(undefined, { month: 'short', ...(utc ? UTC : {}) })}</span><b>${utc ? d.getUTCDate() : d.getDate()}</b></span>`;
const utcTime = (d) => `${String(d.getUTCHours()).padStart(2, '0')}:00 UTC`;
const when = (u) => (u.utc ? utcTime(u.when) : fmtTime(u.when));

const TASKS = {
  resident: [
    ['#gate', 'user-plus', 'Pre-approve a visitor', 'Guest or delivery pass'],
    ['#amenities', 'calendar-plus', 'Book an amenity', 'Pick a free slot'],
    ['#bills', 'wallet', 'Pay dues', 'View your ledger'],
    ['#help', 'wrench', 'Report an issue', 'Maintenance request'],
  ],
  guard: [
    ['#gate', 'scan-line', 'Gate desk', 'Walk-ins & check-ins'],
    ['#gate?tab=parcels', 'package', 'Log a parcel', 'Notify a household'],
    ['#vehicles', 'car-front', 'Vehicle movement', 'In / out & bus alerts'],
    ['#gate?tab=materials', 'boxes', 'Material passes', 'Release goods at the gate'],
  ],
  staff: [
    ['#help', 'clipboard-list', 'Request queue', 'Assign & resolve'],
    ['#bills', 'gauge', 'Meter readings', 'Record & remind'],
    ['#community', 'megaphone', 'Post a notice', 'Keep residents informed'],
    ['#help?tab=services', 'hammer', 'Service orders', 'Confirm visits'],
  ],
  admin: [
    ['#community', 'megaphone', 'Post a notice', 'Announcements & events'],
    ['#household', 'user-round-plus', 'Invite someone', 'Residents & staff'],
    ['#bills', 'file-plus', 'Issue a bill', 'Itemized charges'],
    ['#help', 'clipboard-list', 'Help requests', 'Site-wide queue'],
  ],
};

export default async function render(root, { user }) {
  const role = user.role,
    first = String(user.name || '').split(' ')[0];
  const head = (
    sub,
  ) => html`<section class="hero"><div class="hero-copy"><p class="eyebrow">${user.site} · ${user.unit}</p><h1>${greet()}, ${first}.</h1><p>${sub}</p>
    <div class="cluster">${(TASKS[role] || TASKS.resident).slice(0, 2).map(([h, i, t], k) => html`<a class="btn ${k ? '' : 'primary'}" href="${h}">${icon(i)}${t}</a>`)}</div></div>${panorama()}</section>`;
  mount(
    root,
    html`${head(new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }))}${loading(3)}`,
  );
  acts(root, { reload: () => render(root, { user }) });

  // Only ask for what this role may read, so guards/staff never trigger 403s.
  const resident = role === 'resident',
    skip = null;
  const [bills, bookings, passes, help, notices, events] = (
    await Promise.allSettled([
      resident ? api('/api/bills') : skip,
      resident || role === 'admin' ? api('/api/bookings') : skip,
      role !== 'staff' ? api('/api/gate/passes') : skip,
      role !== 'guard' ? api('/api/help') : skip,
      api('/api/community/notices'),
      api('/api/community/events'),
    ])
  ).map(arr);

  const now = Date.now();
  const open = (bills || []).filter(
    (b) => !/^(paid|void|cancel)/i.test(b.status) && b.total_cents - b.paid_cents > 0,
  );
  const due = open.reduce((s, b) => s + (b.total_cents - b.paid_cents), 0);
  const nextDue = open.map((b) => b.due_date).sort()[0];
  const upB = (bookings || [])
    .filter((b) => b.status !== 'cancelled' && slotDate(b.date, b.hour) > now - 36e5)
    .map((b) => ({
      when: slotDate(b.date, b.hour),
      utc: true,
      title: b.name,
      meta: [
        role === 'admin' && b.unit ? `Booking · ${b.unit}` : 'Your booking',
        b.status === 'pending' ? 'Awaiting approval' : '',
      ]
        .filter(Boolean)
        .join(' · '),
      href: '#amenities',
      ic: 'calendar-check',
    }));
  const upE = (events || [])
    .filter((e) => new Date(e.starts_at) > now)
    .map((e) => ({
      when: new Date(e.starts_at),
      title: e.title,
      meta: [e.location, e.my_rsvp === 'going' ? 'You’re going' : `${e.rsvp_count || 0} going`]
        .filter(Boolean)
        .join(' · '),
      href: '#community?tab=events',
      ic: 'party-popper',
    }));
  const upcoming = [...upB, ...upE].sort((a, b) => a.when - b.when).slice(0, 6);
  const pending = (passes || []).filter((p) => p.status === 'pending');
  const active = (passes || []).filter(
    (p) =>
      p.status === 'approved' &&
      !p.checked_out_at &&
      new Date(p.valid_from) <= now &&
      new Date(p.valid_until) > now,
  );
  const openHelp = (help || []).filter((h) => /^(open|in_progress)$/.test(h.status));
  const nextB = upB.sort((a, b) => a.when - b.when)[0];

  const subline =
    role === 'guard'
      ? `${pending.length} awaiting approval · ${active.length} active passes today.`
      : role === 'staff'
        ? `${openHelp.length} open request${openHelp.length === 1 ? '' : 's'} in the queue.`
        : due
          ? `You have ${money(due)} due${nextDue ? ` by ${dd(nextDue)}` : ''}.`
          : resident
            ? bills
              ? 'Your dues are paid.'
              : 'Unable to load dues.'
            : 'Community overview';

  const stats = [];
  if (bills)
    stats.push(
      html`<a class="stat" href="#bills" style="text-decoration:none;color:inherit"><span class="eyebrow">Dues outstanding</span><strong class="num">${money(due)}</strong><small>${nextDue ? `Next due ${dd(nextDue)}` : 'All paid up'}</small></a>`,
    );
  if (bookings)
    stats.push(
      html`<a class="stat" href="#amenities" style="text-decoration:none;color:inherit"><span class="eyebrow">Next booking</span><strong>${nextB ? nextB.title : 'None'}</strong><small>${nextB ? `${nextB.when.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', ...UTC })} · ${utcTime(nextB.when)}` : role === 'resident' ? 'Reserve the gym, pool or hall' : 'No upcoming bookings'}</small></a>`,
    );
  if (passes)
    stats.push(
      html`<a class="stat" href="#gate" style="text-decoration:none;color:inherit"><span class="eyebrow">${can('guard', 'admin') ? 'Gate' : 'Visitors'}</span><strong class="num">${pending.length ? `${pending.length} pending` : `${active.length} active`}</strong><small>${pending.length ? 'Waiting for a decision' : 'Valid passes right now'}</small></a>`,
    );
  if (help)
    stats.push(
      html`<a class="stat" href="#help" style="text-decoration:none;color:inherit"><span class="eyebrow">Help requests</span><strong class="num">${openHelp.length} open</strong><small>${openHelp[0] ? `Latest: ${openHelp[0].title}` : 'Nothing outstanding'}</small></a>`,
    );

  const pendingRows = pending
    .slice(0, 3)
    .map(
      (p) =>
        html`<div class="row hl"><span class="arch-ic">${icon('door-open')}</span><div class="row-main"><div class="row-title">${p.visitor_name} is at the gate</div><div class="row-meta"><span>${label(p.pass_type)}</span><span>${p.purpose}</span><span>${rel(p.created_at || p.valid_from)}</span></div></div><div class="row-side"><a class="btn sm primary" href="#gate">Review</a></div></div>`,
    );

  mount(
    root,
    html`${head(subline)}
    ${stats.length ? html`<div class="stats">${stats}</div>` : ''}
    <section aria-labelledby="qt"><h2 class="sec" id="qt">Quick tasks</h2><div class="tasks">${(TASKS[role] || TASKS.resident).map(([h, i, t, s]) => html`<a class="task" href="${h}"><span class="arch-ic">${icon(i)}</span><span><strong>${t}</strong><small>${s}</small></span></a>`)}</div></section>
    <div class="split">
      <section aria-labelledby="up"><h2 class="sec" id="up">Coming up</h2>
        ${
          pendingRows.length || upcoming.length
            ? html`<div class="list">${pendingRows}${upcoming.map((u) => html`<a class="row" href="${u.href}" style="text-decoration:none;color:inherit">${dateTile(u.when, u.utc)}<div class="row-main"><div class="row-title">${u.title}</div><div class="row-meta"><span>${icon('clock')}${when(u)}</span><span>${u.meta}</span></div></div>${icon('chevron-right', 'faint')}</a>`)}</div>`
            : empty({
                icon: 'calendar',
                title: 'A clear calendar',
                text: bookings
                  ? 'No bookings or community events coming up.'
                  : 'No community events coming up.',
                action: resident
                  ? html`<a class="btn" href="#amenities">${icon('calendar-plus')}Book an amenity</a>`
                  : '',
              })
        }
        ${bills && open.length && role === 'resident' ? html`<h2 class="sec" style="margin-top:22px">Dues</h2><div class="list">${open.slice(0, 3).map((b) => html`<a class="row" href="#bills" style="text-decoration:none;color:inherit"><span class="arch-ic">${icon('receipt')}</span><div class="row-main"><div class="row-title">${b.period}</div><div class="row-meta"><span>Due ${dd(b.due_date)}</span>${badge(b.status)}</div></div><strong class="num">${money(b.total_cents - b.paid_cents)}</strong></a>`)}</div>` : ''}
      </section>
      <aside aria-labelledby="nt"><h2 class="sec" id="nt">From the office</h2>
        ${
          notices?.length
            ? html`<div class="list">${notices.slice(0, 4).map((n) => html`<a class="row" href="#community?tab=notices" style="text-decoration:none;color:inherit;align-items:flex-start"><div class="row-main"><div class="row-title">${n.title}</div><div class="row-meta">${n.urgent ? badge('Urgent', 'red') : ''}<span>${rel(n.created_at)}</span></div></div></a>`)}</div>`
            : notices
              ? empty({
                  icon: 'megaphone',
                  title: 'No notices',
                  text: 'Announcements from management will appear here.',
                })
              : html`<div class="empty err"><p>Notices are unavailable right now.</p><button class="btn sm" data-act="reload">${icon('rotate-cw')}Retry</button></div>`
        }
      </aside>
    </div>`,
  );
}
