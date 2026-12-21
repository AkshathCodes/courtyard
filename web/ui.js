// Courtyard UI primitives shared by the resident and operations screens.
class Raw {
  constructor(s) {
    this.s = s;
  }
  toString() {
    return this.s;
  }
}
export const raw = (s) => new Raw(String(s ?? ''));
const MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"'`]/g, (c) => MAP[c]);
const enc = (v) =>
  v == null || v === false ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(enc).join('') : esc(v);
/** Auto-escaping template: html`<b>${untrusted}</b>` -> Raw. Nest html`` / arrays freely. */
export const html = (str, ...vals) =>
  raw(str.reduce((a, s, i) => a + s + (i < vals.length ? enc(vals[i]) : ''), ''));
/** Only http(s), mailto, tel, or same-origin relative URLs survive; everything else becomes '#'. */
export function safeUrl(u) {
  const s = String(u ?? '').trim();
  if (!s) return '#';
  if (/^(\/(?!\/)|#|\?)/.test(s)) return s;
  try {
    const p = new URL(s, location.origin);
    return ['http:', 'https:', 'mailto:', 'tel:'].includes(p.protocol) ? p.href : '#';
  } catch {
    return '#';
  }
}
export const qrUrl = (text) => '/api/qr?text=' + encodeURIComponent(text);

export const session = { user: null, homes: [], demo: false };
export const can = (...roles) => roles.includes(session.user?.role);

/** api('/api/x') GET; api('/api/x', body) POST; api(path, body, 'PUT'|'PATCH'). Throws Error(message) with .status. */
export async function api(path, body, method) {
  const m = method || (body === undefined ? 'GET' : 'POST');
  const o = { method: m, credentials: 'same-origin', headers: { Accept: 'application/json' } };
  if (m !== 'GET') {
    o.headers['Content-Type'] = 'application/json';
    o.headers['X-Courtyard'] = '1';
    o.body = JSON.stringify(body ?? {});
  }
  let r;
  try {
    r = await fetch(path, o);
  } catch {
    throw Object.assign(new Error('Network unavailable. Check your connection.'), { status: 0 });
  }
  const t = await r.text();
  let d = null;
  try {
    d = t ? JSON.parse(t) : null;
  } catch {
    d = t;
  }
  if (!r.ok) {
    if (r.status === 401) dispatchEvent(new Event('cy:unauth'));
    throw Object.assign(new Error((d && d.error) || `Request failed (${r.status})`), { status: r.status });
  }
  return d;
}

export const icon = (name, cls = '') =>
  raw(`<i data-lucide="${esc(name)}" class="ic ${esc(cls)}" aria-hidden="true"></i>`);
export function paintIcons(root = document) {
  try {
    window.lucide?.createIcons({ root, attrs: { 'stroke-width': 1.75 } });
  } catch {
    /* icons optional */
  }
}
export function mount(root, content) {
  root.innerHTML = String(content ?? '');
  paintIcons(root);
  return root;
}

export function toast(msg, kind = 'ok') {
  let box = document.getElementById('toasts');
  if (!box) {
    box = document.createElement('div');
    box.id = 'toasts';
    box.setAttribute('aria-live', 'polite');
    document.body.append(box);
  }
  const el = document.createElement('div');
  el.className = 'toast ' + (kind === 'err' ? 'err' : 'ok');
  el.setAttribute('role', kind === 'err' ? 'alert' : 'status');
  el.innerHTML = String(html`${icon(kind === 'err' ? 'circle-alert' : 'circle-check')}<span>${msg}</span>`);
  box.append(el);
  paintIcons(el);
  setTimeout(
    () => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 300);
    },
    kind === 'err' ? 5200 : 3200,
  );
}

/** Disable el while fn runs; errors -> toast. Returns fn result or undefined on error. */
export async function run(el, fn) {
  if (el?.disabled) return;
  el && ((el.disabled = true), el.setAttribute('aria-busy', 'true'));
  try {
    return await fn();
  } catch (e) {
    toast(e.message || 'Something went wrong', 'err');
  } finally {
    if (el) {
      el.disabled = false;
      el.removeAttribute('aria-busy');
    }
  }
}

/** Delegated, idempotent: clicks on [data-act=name] and changes on [data-change=name] call map[name](dataset, el, event). */
export function acts(root, map) {
  root._acts = map;
  if (root._actsBound) return;
  root._actsBound = true;
  const handle = (attr) => (e) => {
    const el = e.target.closest(`[${attr}]`);
    if (!el || !root.contains(el)) return;
    const f = root._acts?.[el.getAttribute(attr)];
    if (!f) return;
    if (attr === 'data-act') e.preventDefault();
    run(attr === 'data-act' ? el : null, () => f(el.dataset, el, e));
  };
  root.addEventListener('click', handle('data-act'));
  root.addEventListener('change', handle('data-change'));
}

let uid = 0;
export function formToObj(form) {
  const o = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled || el.type === 'file' || el.type === 'submit' || el.type === 'button')
      continue;
    if (el.type === 'checkbox') o[el.name] = el.checked;
    else if (el.type === 'radio') {
      if (el.checked) o[el.name] = el.value;
    } else if (el.type === 'number') o[el.name] = el.value === '' ? null : Number(el.value);
    else o[el.name] = el.value.trim();
  }
  return o;
}

/** field({label,name,type,value,required,options,hint,placeholder,min,max,step,rows,attrs}) -> Raw.
 * type: text|email|tel|number|date|datetime-local|time|password|textarea|select|checkbox|file|url. options: ['a',...] or [[value,label],...] */
export function field(f) {
  const id = 'f' + ++uid,
    t = f.type || 'text';
  const common = html`id="${id}" name="${f.name}" ${f.required ? raw('required') : ''} ${f.placeholder ? html`placeholder="${f.placeholder}"` : ''} ${f.hint ? html`aria-describedby="${id}h"` : ''} ${raw(f.attrs || '')}`;
  const hint = f.hint ? html`<small id="${id}h" class="hint">${f.hint}</small>` : '';
  if (t === 'checkbox')
    return html`<label class="fld check"><input type="checkbox" ${common} ${f.value ? raw('checked') : ''}><span>${f.label}</span>${hint}</label>`;
  let ctl;
  if (t === 'textarea') ctl = html`<textarea ${common} rows="${f.rows || 4}">${f.value ?? ''}</textarea>`;
  else if (t === 'select')
    ctl = html`<select ${common}>${(f.options || []).map((o) => {
      const [v, l] = Array.isArray(o) ? o : [o, o];
      return html`<option value="${v}" ${String(v) === String(f.value ?? '') ? raw('selected') : ''}>${l}</option>`;
    })}</select>`;
  else
    ctl = html`<input type="${t}" ${common} ${f.value != null && t !== 'file' ? html`value="${f.value}"` : ''} ${f.min != null ? html`min="${f.min}"` : ''} ${f.max != null ? html`max="${f.max}"` : ''} ${f.step != null ? html`step="${f.step}"` : ''}>`;
  return html`<div class="fld"><label for="${id}">${f.label}${f.required ? '' : html` <span class="opt">optional</span>`}</label>${ctl}${hint}</div>`;
}

/** Accessible modal (native <dialog>). onSubmit(data, form) may throw -> inline error. Resolves result (or true) on success, null on cancel.
 * Without onSubmit it is an info dialog with a Close button. */
export function modal({
  title,
  body = '',
  submit = 'Save',
  danger = false,
  wide = false,
  onSubmit,
  onOpen,
}) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog'),
      id = 'm' + ++uid;
    const pg = [...(document.querySelector('.page')?.classList || [])].find((c) => c.startsWith('pg-'));
    d.className = 'modal' + (wide ? ' wide' : '') + (pg ? ' ' + pg : ''); // page-scoped CSS reaches its dialogs
    d.setAttribute('aria-labelledby', id);
    d.innerHTML = String(html`<form class="form">
      <header class="modal-head"><h2 id="${id}">${title}</h2><button type="button" class="icon-btn" data-x aria-label="Close">${icon('x')}</button></header>
      <div class="modal-body">${body}<p class="form-err" role="alert" hidden></p></div>
      <footer class="modal-foot">${onSubmit ? html`<button type="button" class="btn ghost" data-x>Cancel</button><button type="submit" class="btn ${danger ? 'danger' : 'primary'}">${submit}</button>` : html`<button type="button" class="btn primary" data-x>Close</button>`}</footer>
    </form>`);
    const form = d.querySelector('form'),
      err = d.querySelector('.form-err');
    let result = null;
    const close = () => d.close();
    d.addEventListener('close', () => {
      d.remove();
      resolve(result);
    });
    d.addEventListener('click', (e) => {
      if (e.target.closest('[data-x]') || e.target === d) close();
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!onSubmit) return close();
      if (!form.reportValidity()) return;
      const btn = form.querySelector('[type=submit]');
      err.hidden = true;
      btn.disabled = true;
      btn.setAttribute('aria-busy', 'true');
      try {
        const r = await onSubmit(formToObj(form), form);
        result = r === undefined ? true : r;
        close();
      } catch (x) {
        err.textContent = x.message || 'Something went wrong';
        err.hidden = false;
      } finally {
        btn.disabled = false;
        btn.removeAttribute('aria-busy');
      }
    });
    document.body.append(d);
    paintIcons(d);
    d.showModal();
    (
      d.querySelector('.modal-body input, .modal-body select, .modal-body textarea') ||
      d.querySelector('[type=submit],[data-x]')
    )?.focus();
    onOpen?.(d, form);
  });
}
export const confirmBox = (text, { title = 'Please confirm', ok = 'Confirm', danger = true } = {}) =>
  modal({ title, body: html`<p>${text}</p>`, submit: ok, danger, onSubmit: async () => true }).then(
    Boolean,
  );

export const pageHead = (title, sub = '', actions = '') =>
  html`<header class="page-head"><div><h1>${title}</h1>${sub ? html`<p class="sub">${sub}</p>` : ''}</div>${actions ? html`<div class="actions">${actions}</div>` : ''}</header>`;
export const loading = (rows = 3) =>
  html`<div class="skel-wrap" role="status" aria-label="Loading">${Array.from({ length: rows }, () => raw('<div class="skel"></div>'))}</div>`;
export const empty = ({ icon: ic = 'sparkles', title, text = '', action = '' }) =>
  html`<div class="empty"><span class="arch-ic">${icon(ic)}</span><h3>${title}</h3>${text ? html`<p>${text}</p>` : ''}${action}</div>`;
export const errorBox = (e, retryAct = '') =>
  html`<div class="empty err"><span class="arch-ic">${icon('cloud-off')}</span><h3>Couldn't load this</h3><p>${e?.message || e}</p>${retryAct ? html`<button class="btn" data-act="${retryAct}">${icon('rotate-cw')}Try again</button>` : ''}</div>`;

const TONES = {
  green:
    /^(approved|paid|active|resolved|confirmed|completed|going|checked_in|collected|done|in|available|listed)$/,
  amber: /^(pending|open|in_progress|unpaid|partial|partially_paid|due|scheduled|requested|out)$/,
  red: /^(denied|cancelled|canceled|revoked|overdue|expired|failed|locked|closed_unresolved|urgent)$/,
};
export const tone = (s) => {
  s = String(s ?? '').toLowerCase();
  for (const k in TONES) if (TONES[k].test(s)) return k;
  return 'gray';
};
export const label = (s) =>
  String(s ?? '')
    .replace(/_/g, ' ')
    .replace(/^./, (c) => c.toUpperCase());
/** badge('pending') auto-tones; badge('Text','green'|'mint'|'amber'|'red'|'gray') */
export const badge = (text, t) => html`<span class="badge tone-${t || tone(text)}">${label(text)}</span>`;

const D = (v) => (v instanceof Date ? v : new Date(v));
const ok = (v) => v != null && v !== '' && !isNaN(D(v));
export const money = (c) =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }).format((Number(c) || 0) / 100);
export const fmtDate = (v) =>
  ok(v) ? D(v).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—';
export const fmtTime = (v) =>
  ok(v) ? D(v).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '—';
export const fmtDT = (v) =>
  ok(v)
    ? D(v).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : '—';
export function rel(v) {
  if (!ok(v)) return '—';
  const s = (D(v) - Date.now()) / 1000,
    a = Math.abs(s),
    f = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  for (const [u, n] of [
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60],
  ])
    if (a >= n) return f.format(Math.round(s / n), u);
  return 'just now';
}
const p2 = (n) => String(n).padStart(2, '0');
/** Local 'YYYY-MM-DD' */
export const today = (d = new Date()) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
/** Date -> value for <input type=datetime-local> */
export const toLocalInput = (d = new Date()) => `${today(d)}T${p2(d.getHours())}:${p2(d.getMinutes())}`;
/** datetime-local value -> ISO string */
export const fromLocalInput = (v) => new Date(v).toISOString();

export const go = (hash) => {
  location.hash = hash;
};
const scripts = {};
export const loadScript = (src) =>
  (scripts[src] ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = res;
    s.onerror = () => rej(new Error('Could not load ' + src));
    document.head.append(s);
  }));
export const fileToDataUrl = (file) =>
  new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(new Error('Could not read file'));
    r.readAsDataURL(file);
  });
