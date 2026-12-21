// Courtyard shell: session, auth, navigation, alerts, account / role switch, routing.
import {
  api,
  html,
  raw,
  mount,
  icon,
  toast,
  run,
  acts,
  session,
  field,
  formToObj,
  errorBox,
  loading,
  rel,
  esc,
  paintIcons,
  label,
} from './ui.js';
import { logo, panorama } from './art.js';

const NAV = [
  ['home', 'Home', 'house'],
  ['gate', 'Gate', 'door-open'],
  ['amenities', 'Amenities', 'calendar-days'],
  ['vehicles', 'Vehicles', 'car-front'],
  ['bills', 'Bills', 'receipt'],
  ['help', 'Help', 'life-buoy'],
  ['community', 'Community', 'messages-square'],
  ['household', 'Household', 'users-round'],
];
const SLUGS = new Set(NAV.map((n) => n[0]));
// Pages each role cannot use (API denies or has nothing for them).
const DENY = { staff: new Set(['gate', 'vehicles']), guard: new Set(['help', 'bills']) };
const allowed = (slug) => SLUGS.has(slug) && !DENY[session.user?.role]?.has(slug);
const nav = () => NAV.filter(([s]) => allowed(s));
/** After a role/home change, leave any page the new role cannot open. */
const leaveDenied = () => {
  const { slug } = parseHash();
  if (slug !== 'home' && !allowed(slug)) history.replaceState(null, '', '#home');
};
const CSS = new Set(['gate', 'bills', 'community', 'help', 'amenities', 'vehicles']);
const DEMO = [
  [1, 'Mira Shah', 'Resident'],
  [5, 'Neighbor', 'Resident · B-101'],
  [2, 'Administrator', 'Admin'],
  [3, 'Gate guard', 'Guard'],
  [4, 'Maintenance', 'Staff'],
];
const app = document.getElementById('app');
const OUT = 'cy:signedout';
let alerts = [],
  pollT,
  feed,
  refreshTimer,
  gateTimer,
  routeSeq = 0;

const parseHash = () => {
  const h = location.hash.slice(1),
    i = h.indexOf('?');
  return {
    slug: (i < 0 ? h : h.slice(0, i)) || 'home',
    params: new URLSearchParams(i < 0 ? '' : h.slice(i + 1)),
  };
};
const initials = (n) =>
  String(n || '?')
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

async function loadSession() {
  const s = await api('/api/session');
  Object.assign(session, { user: s.user, homes: s.homes || [], demo: !!s.demo });
  return s;
}

async function boot() {
  try {
    await loadSession();
    if (!session.user && session.demo && !sessionStorage.getItem(OUT) && parseHash().slug !== 'join') {
      await api('/api/demo', { id: 1 });
      await loadSession();
    }
  } catch (e) {
    app.removeAttribute('aria-busy');
    return mount(
      app,
      html`<div class="boot">${errorBox(e)}<button class="btn primary" id="retry">${icon('rotate-cw')}Retry</button></div>`,
    )
      .querySelector('#retry')
      .addEventListener('click', boot);
  }
  app.removeAttribute('aria-busy');
  session.user ? shell() : authView();
}

/* ---------- sign in / invitation ---------- */
function authView(mode) {
  stopFeed();
  const { slug, params } = parseHash();
  mode ||= slug === 'join' ? 'join' : 'signin';
  const join = mode === 'join';
  mount(
    app,
    html`<div class="auth">
    <section class="auth-art"><div class="brandline">${logo()}<span>Courtyard</span></div>
      <div class="copy"><h1>Your home, your neighbours, one calm place.</h1><p class="lede">Visitors, dues, bookings and help requests for your residence — handled in a few quiet taps.</p></div>${panorama()}</section>
    <main class="auth-form" id="main">
      <form id="authf" novalidate>
        <h2>${join ? 'Accept your invitation' : 'Sign in'}</h2>
        <p class="sub">${join ? 'Use the one-time code shared with you by your household or the management office.' : 'Welcome back. Sign in with your residence account.'}</p>
        ${join ? [field({ label: 'Full name', name: 'name', required: true, attrs: 'autocomplete="name" maxlength="120"' }), field({ label: 'Invitation code', name: 'code', required: true, value: params.get('code') || '', attrs: 'autocomplete="off" maxlength="200"' })] : ''}
        ${field({ label: 'Email', name: 'email', type: 'email', required: true, attrs: 'autocomplete="email" maxlength="200"' })}
        ${field({ label: 'Password', name: 'password', type: 'password', required: true, hint: join ? '12 to 128 characters.' : '', attrs: join ? 'autocomplete="new-password" minlength="12" maxlength="128"' : 'autocomplete="current-password" maxlength="128"' })}
        <p class="form-err" role="alert" hidden></p>
        <button class="btn primary" type="submit">${join ? 'Create account' : 'Sign in'}</button>
        <p class="muted" style="margin-top:16px;font-size:14px">${join ? html`Already have an account? <a href="#home" data-mode="signin">Sign in</a>` : html`Have an invitation code? <a href="#join" data-mode="join">Join your residence</a>`}</p>
      </form>
      ${session.demo ? html`<div style="margin-top:28px;max-width:400px"><p class="eyebrow">Demo — explore as</p><div class="demo-row">${DEMO.map(([id, n, r]) => html`<button class="btn" data-demo="${id}"><span class="avatar" style="width:26px;height:26px;font-size:11px">${initials(n)}</span><span>${n}<small class="faint" style="display:block;font-weight:500;font-size:11.5px">${r}</small></span></button>`)}</div></div>` : ''}
    </main></div>`,
  );
  const f = app.querySelector('#authf'),
    err = f.querySelector('.form-err');
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!f.reportValidity()) return;
    const btn = f.querySelector('[type=submit]'),
      d = formToObj(f);
    err.hidden = true;
    run(btn, async () => {
      try {
        await api(
          join ? '/api/register' : '/api/login',
          join
            ? { name: d.name, email: d.email, password: f.password.value, code: d.code }
            : { email: d.email, password: f.password.value },
        );
      } catch (x) {
        err.textContent = x.message;
        err.hidden = false;
        return;
      }
      sessionStorage.removeItem(OUT);
      await loadSession();
      if (join) history.replaceState(null, '', '#home');
      session.user
        ? shell()
        : ((err.textContent = 'Sign-in did not complete. Please try again.'), (err.hidden = false));
    });
  });
  app.querySelectorAll('[data-mode]').forEach((a) =>
    a.addEventListener('click', (e) => {
      e.preventDefault();
      history.replaceState(null, '', a.dataset.mode === 'join' ? '#join' : '#home');
      authView(a.dataset.mode);
    }),
  );
  app
    .querySelectorAll('[data-demo]')
    .forEach((b) => b.addEventListener('click', () => run(b, () => demoAs(+b.dataset.demo))));
}

async function demoAs(id) {
  await api('/api/demo', { id });
  sessionStorage.removeItem(OUT);
  await loadSession();
  closePops();
  leaveDenied();
  shell();
  toast(`Now viewing as ${session.user.name} (${label(session.user.role)})`);
}

/* ---------- shell ---------- */
function shell() {
  const u = session.user;
  mount(
    app,
    html`<div class="shell">
    <aside class="rail" id="rail" aria-label="Primary">
      <a class="brand" href="#home" title="Courtyard home">${logo()}</a>
      <nav class="nav">${nav().map(([s, t, i]) => html`<a href="#${s}" data-nav="${s}">${icon(i)}<span>${t}</span></a>`)}</nav>
      <div class="rail-foot">${u.site}</div>
    </aside>
    <div class="main">
      <header class="topbar">
        <button class="icon-btn menu-btn" id="menuBtn" aria-label="Open menu" aria-expanded="false" aria-controls="rail">${icon('menu')}</button>
        <a class="m-brand" href="#home" aria-label="Courtyard home">${logo()}</a>
        <div class="where">${icon('map-pin')}<strong>${u.site}</strong><span>·</span><span>${u.unit}</span></div>
        <span class="grow"></span>
        ${session.demo ? html`<span class="demo-chip" title="Demo data">Demo</span>` : ''}
        <div class="pop-wrap"><button class="icon-btn" id="bellBtn" aria-haspopup="true" aria-expanded="false" aria-label="Alerts">${icon('bell')}<span class="dot" id="bellDot" hidden></span></button><div class="pop" id="bellPop" hidden></div></div>
        <div class="pop-wrap"><button class="acct-btn" id="acctBtn" aria-haspopup="true" aria-expanded="false" aria-label="Account menu"><span class="avatar">${initials(u.name)}</span><span class="nm">${u.name}</span>${icon('chevron-down')}</button><div class="pop" id="acctPop" hidden></div></div>
      </header>
      <main class="content" id="main"></main>
    </div></div>`,
  );
  const rail = app.querySelector('#rail'),
    menuBtn = app.querySelector('#menuBtn');
  const setMenu = (open) => {
    rail.classList.toggle('open', open);
    menuBtn.setAttribute('aria-expanded', open);
    document.querySelector('.scrim')?.remove();
    if (open) {
      const s = document.createElement('button');
      s.className = 'scrim';
      s.setAttribute('aria-label', 'Close menu');
      s.onclick = () => setMenu(false);
      document.body.append(s);
      rail.querySelector('a[aria-current]')?.focus();
    }
  };
  menuBtn.addEventListener('click', () => setMenu(!rail.classList.contains('open')));
  rail.addEventListener('click', (e) => e.target.closest('a') && setMenu(false));
  app
    .querySelector('#bellBtn')
    .addEventListener('click', (e) => togglePop(e.currentTarget, 'bellPop', renderAlerts));
  app
    .querySelector('#acctBtn')
    .addEventListener('click', (e) => togglePop(e.currentTarget, 'acctPop', renderAccount));
  acts(app.querySelector('.topbar'), {
    readAll: async () => {
      await api('/api/alerts/read', {});
      await pollAlerts();
      renderAlerts();
    },
    demo: (d) => demoAs(+d.id),
    home: async (d) => {
      await api('/api/switch', { unit_id: +d.unit });
      await loadSession();
      closePops();
      leaveDenied();
      shell();
      toast(`Switched to ${session.user.unit} · ${session.user.site}`);
    },
    signout: async () => {
      await api('/api/logout', {});
      sessionStorage.setItem(OUT, '1');
      Object.assign(session, { user: null });
      closePops();
      history.replaceState(null, '', '#home');
      authView('signin');
      toast('Signed out');
    },
  });
  stopFeed();
  route();
  startFeed();
}

function stopFeed() {
  clearInterval(pollT);
  clearTimeout(refreshTimer);
  clearTimeout(gateTimer);
  feed?.close();
  feed = null;
  alerts = [];
}
function startFeed() {
  const user = session.user;
  const reloadGate = () => {
    if (
      parseHash().slug === 'gate' &&
      !document.querySelector('dialog[open]') &&
      !document.activeElement?.matches('input,textarea,select')
    )
      document.querySelector('.pg-gate')?.dispatchEvent(new Event('gate-refresh'));
  };
  if ('EventSource' in window) {
    const stream = (feed = new EventSource('/api/alerts/live'));
    let connected = false;
    stream.addEventListener('ready', () => {
      pollAlerts();
      if (connected) reloadGate();
      connected = true;
    });
    stream.addEventListener('gate', () => {
      clearTimeout(gateTimer);
      gateTimer = setTimeout(reloadGate, 250);
    });
    stream.onmessage = () => {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(async () => {
        const previous = alerts[0]?.id;
        await pollAlerts();
        if (session.user !== user || !alerts.length || previous === alerts[0].id) return;
        const item = alerts[0];
        if (item.page === 'gate' && user.role === 'resident') reloadGate();
        if (!item.seen) toast(item.message);
      }, 150);
    };
    stream.addEventListener('expired', () => {
      stream.close();
      // A role or unit change also rotates the cookie. Let the active page finish that change first.
      setTimeout(async () => {
        if (stream !== feed) return;
        await loadSession();
        if (!session.user) authView('signin');
        else {
          leaveDenied();
          shell();
        }
      }, 600);
    });
  }
  pollT = setInterval(() => {
    if (document.visibilityState === 'visible' && (!feed || feed.readyState !== EventSource.OPEN))
      pollAlerts();
  }, 30000);
}
function closePops() {
  document.querySelectorAll('.pop').forEach((p) => (p.hidden = true));
  document.querySelectorAll('[aria-haspopup]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
}
function togglePop(btn, id, render) {
  const pop = document.getElementById(id),
    open = pop.hidden;
  closePops();
  if (!open) return;
  render();
  pop.hidden = false;
  btn.setAttribute('aria-expanded', 'true');
  pop.querySelector('a,button')?.focus();
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('.pop-wrap')) closePops();
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const open = document.querySelector('.pop:not([hidden])');
  if (open) {
    closePops();
    open.previousElementSibling?.focus();
  }
  const rail = document.querySelector('.rail.open');
  if (rail) {
    document.querySelector('.scrim')?.click();
    document.getElementById('menuBtn')?.focus();
  }
});

function renderAccount() {
  const u = session.user,
    pop = document.getElementById('acctPop');
  mount(
    pop,
    html`<div class="pop-head"><div style="display:flex;gap:10px;align-items:center;min-width:0"><span class="avatar">${initials(u.name)}</span><div style="min-width:0"><strong>${u.name}</strong><div class="faint" style="font-size:12.5px;overflow-wrap:anywhere">${u.email} · ${label(u.role)}</div></div></div></div>
    ${session.homes.length > 1 ? html`<hr><p class="pop-sec eyebrow">Your homes</p>${session.homes.map((h) => html`<button class="pop-item" data-act="home" data-unit="${h.unit_id}" aria-current="${h.unit_id === u.unit_id}">${icon('building-2')}<span>${h.unit}<small>${h.site} · ${label(h.role)}</small></span></button>`)}` : ''}
    ${session.demo ? html`<hr><p class="pop-sec eyebrow">Demo · view as</p>${DEMO.map(([id, n, r]) => html`<button class="pop-item" data-act="demo" data-id="${id}" aria-current="${u.id === id}">${icon(id === 2 ? 'shield-check' : id === 3 ? 'scan-line' : id === 4 ? 'wrench' : 'user-round')}<span>${n}<small>${r}</small></span></button>`)}` : ''}
    <hr><a class="pop-item" href="#household">${icon('users-round')}<span>Household & invitations</span></a>
    <button class="pop-item" data-act="signout">${icon('log-out')}<span>Sign out</span></button>`,
  );
}

async function pollAlerts() {
  try {
    const user = session.user;
    const result = await api('/api/alerts');
    if (user !== session.user) return;
    alerts = result || [];
  } catch {
    return;
  }
  const n = alerts.filter((a) => !a.seen).length,
    dot = document.getElementById('bellDot');
  if (!dot) return;
  dot.hidden = !n;
  dot.textContent = n > 9 ? '9+' : n;
  document.getElementById('bellBtn').setAttribute('aria-label', n ? `Alerts, ${n} unread` : 'Alerts');
  if (!document.getElementById('bellPop').hidden) renderAlerts();
}
function renderAlerts() {
  const pop = document.getElementById('bellPop'),
    unread = alerts.some((a) => !a.seen);
  mount(
    pop,
    html`<div class="pop-head"><strong>Alerts</strong>${unread ? html`<button class="btn ghost sm" data-act="readAll">${icon('check-check')}Mark all read</button>` : ''}</div>
    ${
      alerts.length
        ? alerts.map(
            (a) =>
              html`<a class="alert-item ${a.seen ? '' : 'new'}" href="#${allowed(a.page) ? a.page : 'home'}"><span class="pin"></span><span><span class="alert-msg">${a.message}</span><small class="faint" style="display:block">${rel(a.created_at)} · ${label(a.page || 'home')}</small></span></a>`,
          )
        : html`<div style="padding:24px 12px;text-align:center" class="muted">${icon('bell-off')}<p style="margin-top:6px">You're all caught up.</p></div>`
    }`,
  );
}

/* ---------- routing ---------- */
async function route() {
  const main = document.getElementById('main');
  if (!session.user) return;
  if (!main) return shell();
  closePops();
  let { slug, params } = parseHash();
  if (slug === 'join') {
    history.replaceState(null, '', '#home');
    slug = 'home';
  }
  if (!allowed(slug)) {
    if (slug !== 'home') history.replaceState(null, '', '#home');
    slug = 'home';
  }
  const seq = ++routeSeq;
  document
    .querySelectorAll('[data-nav]')
    .forEach((a) =>
      a.dataset.nav === slug ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'),
    );
  const title = NAV.find((n) => n[0] === slug)[1];
  document.title = `${title} · Courtyard`;
  if (CSS.has(slug) && !document.querySelector(`link[data-pg="${slug}"]`)) {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = `/pages/${slug}.css`;
    l.dataset.pg = slug;
    document.head.append(l);
  }
  const sec = document.createElement('section');
  sec.className = `page pg-${slug}`;
  sec.tabIndex = -1;
  sec.setAttribute('aria-label', title);
  mount(sec, loading(4));
  main.replaceChildren(sec);
  if (routeSeq > 1 && !sec.contains(document.activeElement)) sec.focus({ preventScroll: true });
  scrollTo(0, 0);
  try {
    const mod = await import(`./pages/${slug}.js`);
    if (seq !== routeSeq) return;
    await mod.default(sec, { user: session.user, params, refresh: route });
  } catch (e) {
    if (seq === routeSeq) {
      mount(sec, errorBox(e, 'retry'));
      acts(sec, { retry: route });
    }
  }
  if (seq === routeSeq) {
    paintIcons(sec);
    pollAlerts();
  }
}
addEventListener('hashchange', () => (session.user ? route() : authView()));
addEventListener('cy:unauth', async () => {
  if (document.querySelector('.auth')) return;
  try {
    await loadSession();
  } catch {}
  if (!session.user) authView('signin');
});
export const refreshAlerts = pollAlerts;
boot();
