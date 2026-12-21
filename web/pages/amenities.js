import {
  api,
  html,
  raw,
  mount,
  acts,
  pageHead,
  loading,
  empty,
  errorBox,
  badge,
  field,
  modal,
  confirmBox,
  toast,
  icon,
  money,
} from '../ui.js';

const HOUR_MS = 3600e3;
// The API works in UTC calendar dates and integer UTC hours. Everything here is labelled in UTC
// (dates formatted with timeZone UTC) so a slot can never appear on the wrong local day.
const UTC = { timeZone: 'UTC' };
const utc = (date, hour) => {
  const [y, m, d] = String(date).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, Number(hour)));
};
const utcToday = () => new Date().toISOString().slice(0, 10);
const hh = (h) => `${String(h).padStart(2, '0')}:00`;
const utcHour = (h) => `${hh(h)} UTC`;
const utcDate = (date, opts = {}) =>
  utc(date, 12).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    ...opts,
    ...UTC,
  });
const localHint = (d) =>
  `Your local time: ${d.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`;
const HOUR_OPTS = Array.from({ length: 25 }, (_, h) => [h, h === 24 ? '24:00 UTC (midnight)' : utcHour(h)]);
const fee = (c) => (Number(c) > 0 ? money(c) : 'Free');
const MAX_HOURS = 6;
const MAX_WEEKS = 12;
/** Whole number within [lo, hi], otherwise null (blank and null inputs fail the range check). */
const whole = (v, lo, hi) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= lo && n <= hi ? n : null;
};
/** "08:00 UTC to 10:00 UTC" for a booking starting at hour for dur hours. */
const spanText = (date, hour, dur) => {
  if (!dur) return '—';
  const s = utc(date, hour),
    e = utc(date, hour + dur);
  return `${utcHour(hour)} to ${hh(e.getUTCHours())} UTC${e.getUTCDate() !== s.getUTCDate() ? ' (next day)' : ''}`;
};
/** Live total for one occurrence times hours times weeks. Never returns NaN. */
const totalText = (feeCents, d, w) => {
  const dn = whole(d, 1, MAX_HOURS),
    wn = whole(w, 1, MAX_WEEKS);
  if (!dn || !wn)
    return { total: '—', detail: `Choose 1 to ${MAX_HOURS} hours and 1 to ${MAX_WEEKS} weeks.` };
  const rate = Number(feeCents) > 0 ? `${money(feeCents)} × ` : '';
  return {
    total: fee((Number(feeCents) || 0) * dn * wn),
    detail: `${rate}${dn} ${dn === 1 ? 'hour' : 'hours'} × ${wn} ${wn === 1 ? 'week' : 'weeks'}`,
  };
};

export default async function render(root, ctx) {
  const role = ctx.user?.role;
  const isAdmin = role === 'admin',
    isRes = role === 'resident';
  const seesBookings = isRes || isAdmin; // guards/staff cannot read /api/bookings
  const state = { date: utcToday(), amenities: [] };
  const box = (sel) => root.querySelector(sel);

  mount(
    root,
    html`${pageHead(
      'Amenities',
      'Reserve shared spaces by the hour. All times are in UTC.',
      isAdmin
        ? html`<button type="button" class="btn primary" data-act="add">${icon('plus')}Add amenity</button>`
        : '',
    )}
    <section class="stack" aria-labelledby="av-h">
      <h2 class="sec" id="av-h">Availability</h2>
      <div class="cluster">
        <label for="am-date">Date (UTC)</label>
        <input id="am-date" class="input" style="width:auto" type="date" value="${state.date}" min="${state.date}" data-change="date" aria-describedby="am-date-h">
        <small id="am-date-h" class="hint">${utcDate(state.date)} · now ${hh(new Date().getUTCHours())} UTC</small>
      </div>
      <div id="am-list">${loading()}</div>
    </section>
    ${
      seesBookings
        ? html`<section class="stack" aria-labelledby="bk-h">
      <h2 class="sec" id="bk-h">${isAdmin ? 'Bookings' : 'My bookings'}</h2>
      <div id="bk-list">${loading(2)}</div>
    </section>`
        : ''
    }`,
  );

  const slot = (a, s) => {
    const when = utc(state.date, s.hour),
      past = when.getTime() <= Date.now();
    const off = past || !s.available || !isRes;
    const why = past ? 'passed' : !s.available ? 'booked' : !isRes ? 'residents book here' : 'available';
    return html`<button type="button" class="btn sm slot" data-act="book" data-amenity="${a.id}" data-hour="${s.hour}"
      ${off ? raw('disabled') : ''} aria-disabled="${off ? 'true' : 'false'}" aria-label="${a.name}, ${utcDate(state.date)} at ${utcHour(s.hour)}, ${why}"
      title="${why} · ${localHint(when)}">${hh(s.hour)}</button>`;
  };

  const amenityRow = (a) => {
    const slots = a.slots || [];
    const hrs =
      a.open_hour == null || a.close_hour == null
        ? 'Not set'
        : `${hh(a.open_hour)} to ${hh(a.close_hour)} UTC`;
    return html`<article class="row am-row" aria-label="${a.name}">
      <div class="row-main">
        <div class="row-title">${a.name}</div>
        ${a.description ? html`<p class="row-meta">${a.description}</p>` : ''}
        <p class="row-meta">Hours <span class="num">${hrs}</span> · <span class="num">${fee(a.fee_cents)}</span>${Number(a.fee_cents) > 0 ? ' per 1-hour slot' : ''}${a.requires_approval ? ' · Needs admin approval' : ''}</p>
        ${
          slots.length
            ? html`<div class="cluster slots" role="group" aria-label="Hourly slots for ${a.name}, UTC">${slots.map((s) => slot(a, s))}</div>`
            : html`<p class="muted">Closed on this date.</p>`
        }
      </div>
    </article>`;
  };

  const bookingRow = (b, upcoming) => {
    const when = utc(b.date, b.hour);
    const future = when.getTime() > Date.now();
    const paid = Number(b.fee_cents) > 0;
    // Owners may cancel pending requests, or free bookings that have not started. Paid bookings go via the desk.
    const cancellable = isRes && (b.status === 'pending' || (b.status === 'booked' && !paid && future));
    const label = `${b.name} on ${utcDate(b.date)} at ${utcHour(b.hour)}`;
    return html`<div class="row">
      <div class="row-main">
        <div class="row-title">${b.name}</div>
        <div class="row-meta">${utcDate(b.date)} · <span class="num" title="${localHint(when)}">${utcHour(b.hour)}</span>${Number(b.duration) > 0 ? html` · <span class="num">${Number(b.duration)} h</span>` : ''}${b.fee_cents != null ? html` · <span class="num" title="Fee for this booking">${fee(b.fee_cents)}</span>` : ''}${isAdmin && b.unit ? html` · Unit ${b.unit}` : ''}</div>
        ${b.comment ? html`<p class="booking-note" title="${b.comment}">${b.comment}</p>` : ''}
        ${isRes && b.status === 'booked' && paid && upcoming ? html`<div class="row-meta">Invoice issued in Bills. Contact the desk to change it.</div>` : ''}
      </div>
      <div class="row-side">
        ${badge(b.status === 'pending' ? 'pending approval' : b.status, b.status === 'booked' ? 'green' : b.status === 'pending' ? 'amber' : undefined)}
        ${isAdmin && b.status === 'pending' && future ? html`<button type="button" class="btn sm primary" data-act="decide" data-id="${b.id}" data-approve="true" aria-label="Approve ${label}">${icon('check')}Approve</button><button type="button" class="btn sm danger" data-act="decide" data-id="${b.id}" data-approve="false" aria-label="Reject ${label}">${icon('x')}Reject</button>` : ''}
        ${cancellable ? html`<button type="button" class="btn sm danger" data-act="cancel" data-id="${b.id}" data-pending="${b.status === 'pending'}" aria-label="Cancel ${label}">Cancel</button>` : ''}
      </div>
    </div>`;
  };

  async function loadAmenities() {
    const list = box('#am-list');
    try {
      state.amenities = (await api(`/api/amenities?date=${encodeURIComponent(state.date)}`)) || [];
      mount(
        list,
        state.amenities.length
          ? html`<div class="list">${state.amenities.map(amenityRow)}</div>`
          : empty({
              icon: 'calendar-days',
              title: 'No shared spaces yet',
              text: isAdmin
                ? 'Add a space such as the gym or rooftop so residents can book it.'
                : 'Your community has not added bookable spaces yet. Check back later or ask an admin.',
              action: isAdmin
                ? html`<button type="button" class="btn primary" data-act="add">${icon('plus')}Add amenity</button>`
                : '',
            }),
      );
    } catch (e) {
      mount(list, errorBox(e, 'reload'));
    }
  }

  async function loadBookings() {
    const list = box('#bk-list');
    if (!list) return;
    try {
      const all = (await api('/api/bookings')) || [];
      if (!all.length)
        return mount(
          list,
          empty({
            icon: 'calendar-check',
            title: 'No bookings yet',
            text: isRes
              ? 'Pick a date and an open hour above to reserve a space.'
              : 'Resident bookings for this site appear here.',
          }),
        );
      const start = (b) => utc(b.date, b.hour).getTime();
      const end = (b) => start(b) + (Number(b.duration) > 0 ? Number(b.duration) : 1) * HOUR_MS;
      const now = Date.now();
      const up = all.filter((b) => end(b) > now).sort((a, b) => start(a) - start(b));
      const past = all.filter((b) => end(b) <= now).sort((a, b) => start(b) - start(a));
      const pend = isAdmin ? up.filter((b) => b.status === 'pending') : [];
      const rest = isAdmin ? up.filter((b) => b.status !== 'pending') : up;
      mount(
        list,
        html`
        ${isAdmin ? html`<h3 class="eyebrow">Awaiting approval</h3>${pend.length ? html`<div class="list">${pend.map((b) => bookingRow(b, true))}</div>` : html`<p class="muted">No requests waiting.</p>`}` : ''}
        <h3 class="eyebrow">Upcoming</h3>
        ${rest.length ? html`<div class="list">${rest.map((b) => bookingRow(b, true))}</div>` : html`<p class="muted">Nothing coming up.</p>`}
        <h3 class="eyebrow">Past</h3>
        ${past.length ? html`<div class="list">${past.map((b) => bookingRow(b, false))}</div>` : html`<p class="muted">No past bookings.</p>`}`,
      );
    } catch (e) {
      mount(list, errorBox(e, 'reload'));
    }
  }

  const loadAll = () => Promise.all([loadAmenities(), seesBookings ? loadBookings() : null]);

  acts(root, {
    reload: () => loadAll(),

    date: async (ds, el) => {
      const min = utcToday();
      state.date = /^\d{4}-\d{2}-\d{2}$/.test(el.value) && el.value >= min ? el.value : min;
      el.value = state.date;
      el.min = min;
      const h = box('#am-date-h');
      if (h) h.textContent = `${utcDate(state.date)} · now ${hh(new Date().getUTCHours())} UTC`;
      await loadAmenities();
    },

    book: async (ds) => {
      if (!isRes) return;
      const a = state.amenities.find((x) => String(x.id) === ds.amenity);
      const hour = Number(ds.hour);
      if (!a) return;
      const when = utc(state.date, hour),
        date = state.date;
      const paid = Number(a.fee_cents) > 0;
      const first = totalText(a.fee_cents, 1, 1);
      const res = await modal({
        title: 'Confirm booking',
        body: html`<dl class="kv">
            <dt>Space</dt><dd>${a.name}</dd>
            <dt>Date</dt><dd>${utcDate(date)}</dd>
            <dt>Time</dt><dd><span class="num am-span">${spanText(date, hour, 1)}</span></dd>
            <dt>Hourly fee</dt><dd class="num">${fee(a.fee_cents)}</dd>
            <dt>Approval</dt><dd>${a.requires_approval ? 'Required. An admin reviews the request first.' : 'Not needed. Confirmed instantly.'}</dd>
          </dl>
          <div class="grid2">
            ${field({ label: 'Hours', name: 'duration', type: 'number', min: 1, max: MAX_HOURS, step: 1, value: 1, required: true, hint: `Whole hours, 1 to ${MAX_HOURS}.` })}
            ${field({ label: 'Weeks', name: 'weeks', type: 'number', min: 1, max: MAX_WEEKS, step: 1, value: 1, required: true, hint: `Weekly, including this week. 1 to ${MAX_WEEKS}.` })}
          </div>
          ${field({ label: 'Comment', name: 'comment', type: 'textarea', rows: 2, attrs: 'maxlength="400"', hint: 'Optional. Visible to the building team.' })}
          <div class="am-total"><span>Total</span><strong class="num am-total-val">${first.total}</strong></div>
          <p class="hint am-detail">${first.detail}</p>
          <p class="hint">Approval applies per occurrence. Each week is a separate booking that is approved or cancelled individually.</p>
          <p class="hint">${localHint(when)}.${paid ? ' Each session is invoiced separately in Bills once it is confirmed.' : ''}</p>`,
        submit: a.requires_approval ? 'Request booking' : 'Book',
        onOpen: (dlg, form) => {
          const paint = () => {
            const d = form.elements.duration.value;
            const t = totalText(a.fee_cents, d, form.elements.weeks.value);
            dlg.querySelector('.am-total-val').textContent = t.total;
            dlg.querySelector('.am-detail').textContent = t.detail;
            dlg.querySelector('.am-span').textContent = spanText(date, hour, whole(d, 1, MAX_HOURS));
          };
          form.addEventListener('input', paint);
        },
        onSubmit: async (d) => {
          const duration = whole(d.duration, 1, MAX_HOURS),
            weeks = whole(d.weeks, 1, MAX_WEEKS);
          if (!duration) throw new Error(`Hours must be a whole number from 1 to ${MAX_HOURS}.`);
          if (!weeks) throw new Error(`Weeks must be a whole number from 1 to ${MAX_WEEKS}.`);
          const r = await api('/api/bookings', {
            amenity_id: a.id,
            date,
            hour,
            duration,
            weeks,
            comment: d.comment,
          });
          return r ?? true;
        },
      });
      if (res == null) return;
      // The POST returns the first occurrence plus a count of weekly bookings created. Fall back to 1.
      const n = Math.max(1, Math.floor(Number(res?.count)) || 1);
      let msg;
      if (res?.status === 'pending')
        msg =
          n > 1
            ? `Requested ${n} weekly sessions. Awaiting admin approval.`
            : `Requested ${a.name} at ${utcHour(hour)}. Awaiting admin approval.`;
      else if (n > 1) msg = `Booked ${n} weekly sessions`;
      else
        msg = `Booked ${a.name} on ${utcDate(date, { weekday: undefined, year: undefined })} at ${utcHour(hour)}${paid ? '. Invoice issued in Bills.' : ''}`;
      toast(msg);
      await loadAll();
    },

    decide: async (ds) => {
      const approve = ds.approve === 'true';
      if (
        !approve &&
        !(await confirmBox('The resident is notified and the slot is released.', {
          title: 'Reject booking?',
          ok: 'Reject',
        }))
      )
        return;
      const r = await api(`/api/bookings/${encodeURIComponent(ds.id)}/decision`, { approve });
      toast(
        approve
          ? r?.bill_id
            ? 'Booking approved. Invoice issued.'
            : 'Booking approved'
          : 'Booking rejected',
      );
      await loadAll();
    },

    cancel: async (ds) => {
      const pending = ds.pending === 'true';
      const ok = await confirmBox(
        pending ? 'Withdraw this booking request?' : 'This releases the slot for other residents.',
        {
          title: pending ? 'Withdraw request?' : 'Cancel booking?',
          ok: pending ? 'Withdraw' : 'Cancel booking',
        },
      );
      if (!ok) return;
      await api(`/api/bookings/${encodeURIComponent(ds.id)}/cancel`, {});
      toast(pending ? 'Request withdrawn' : 'Booking cancelled');
      await loadAll();
    },

    add: async () => {
      const res = await modal({
        title: 'Add amenity',
        submit: 'Add amenity',
        body: html`${field({ label: 'Name', name: 'name', required: true, placeholder: 'Rooftop pool', attrs: 'maxlength="160"' })}
          ${field({ label: 'Description', name: 'description', type: 'textarea', rows: 3 })}
          <div class="grid2">
            ${field({ label: 'Opens (UTC)', name: 'open_hour', type: 'select', required: true, options: HOUR_OPTS.slice(0, 24), value: 8 })}
            ${field({ label: 'Closes (UTC)', name: 'close_hour', type: 'select', required: true, options: HOUR_OPTS.slice(1), value: 21 })}
          </div>
          <p class="hint">Hours are UTC and apply to every UTC calendar day. Now it is ${hh(new Date().getUTCHours())} UTC.</p>
          ${field({ label: 'Fee per booking (USD)', name: 'fee', type: 'number', min: 0, step: '0.01', value: '0', hint: 'Use 0 for free. Paid bookings issue an invoice when confirmed.' })}
          ${field({ label: 'Requires admin approval', name: 'requires_approval', type: 'checkbox', hint: 'Bookings stay pending until an admin approves them.' })}`,
        onSubmit: async (d) => {
          const o = Number(d.open_hour),
            c = Number(d.close_hour);
          if (!(c > o)) throw new Error('Closing time must be after opening time.');
          const dollars = d.fee == null ? 0 : Number(d.fee);
          if (!Number.isFinite(dollars) || dollars < 0) throw new Error('Fee must be zero or more.');
          const fee_cents = Math.round(dollars * 100);
          await api('/api/amenities', {
            name: d.name,
            description: d.description,
            open_hour: o,
            close_hour: c,
            requires_approval: !!d.requires_approval,
            fee_cents,
          });
          return true;
        },
      });
      if (res == null) return;
      toast('Amenity added');
      await loadAll();
    },
  });

  await loadAll();
}
