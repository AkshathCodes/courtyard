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
  rel,
  fmtDT,
  label,
} from '../ui.js';

const dirLabel = (d) => (d === 'in' ? 'Came in' : d === 'out' ? 'Went out' : label(d));
const newestFirst = (a, b) => new Date(b.created_at) - new Date(a.created_at);

export default async function render(root, ctx) {
  const role = ctx.user?.role;
  const owner = role === 'resident';
  const admin = role === 'admin';
  const ops = role === 'guard' || admin;
  const state = { vehicles: [], units: [], q: '', ready: false };
  const box = (sel) => root.querySelector(sel);
  const find = (id) => state.vehicles.find((v) => String(v.id) === String(id));

  const registerBtn = owner
    ? html`<button type="button" class="btn primary" data-act="register">${icon('plus')}Register vehicle</button>`
    : '';

  mount(
    root,
    html`${pageHead(
      'Vehicles',
      ops ? 'Gate movements and school bus alerts.' : 'Registered vehicles and their gate status.',
      registerBtn,
    )}
    ${ops ? html`<div class="search-row"><input type="search" class="input" style="max-width:360px" data-search aria-label="Search by plate" placeholder="Search by plate" autocomplete="off"></div>` : ''}
    <div id="veh-list">${loading()}</div>
    ${ops ? html`<div id="bus-box">${loading(1)}</div>` : ''}`,
  );

  const dirRow = (h) =>
    html`<li><span>${dirLabel(h.direction)}</span> · <span class="muted" title="${fmtDT(h.created_at)}">${rel(h.created_at)}</span></li>`;

  const vehicleRow = (v) => {
    const hist = [...(v.history || [])].sort(newestFirst);
    const locked = !!v.locked;
    const moveTip = locked ? 'Locked: the owner must unlock before this vehicle can move.' : '';
    return html`<article class="row veh" aria-label="${v.plate}${v.model ? ', ' + v.model : ''}">
      <div class="row-main">
        <div class="cluster veh-id">
          <span class="plate num">${v.plate}</span>
          ${v.model ? html`<span class="row-meta">${v.model}</span>` : ''}
        </div>
        ${v.unit ? html`<div class="row-meta">Unit ${v.unit}</div>` : ''}
        <ul class="hist" aria-label="Recent movement">
          ${hist.slice(0, 3).map(dirRow)}
          ${hist.length ? '' : html`<li class="muted">No movement recorded</li>`}
        </ul>
        ${hist.length > 3 ? html`<button type="button" class="btn ghost sm" data-act="history" data-id="${v.id}">${icon('history')}History</button>` : ''}
      </div>
      <div class="row-side">
        ${v.approved ? badge(locked ? 'Locked' : 'Free to move', locked ? 'red' : 'green') : badge('Awaiting approval', 'amber')}
        <div class="cluster">
          ${
            admin && !v.approved
              ? html`<button type="button" class="btn sm primary" data-act="approve" data-id="${v.id}" aria-label="Approve ${v.plate}">${icon('check')}Approve</button>`
              : ''
          }
          ${
            owner && v.approved && v.owner_id === ctx.user.id
              ? html`<button type="button" class="btn sm" data-act="lock" data-id="${v.id}" data-locked="${locked ? 'true' : 'false'}"
              aria-label="${locked ? 'Unlock' : 'Lock'} ${v.plate}">${icon(locked ? 'lock-open' : 'lock')}${locked ? 'Unlock' : 'Lock'}</button>`
              : ''
          }
          ${
            admin || (owner && v.owner_id === ctx.user.id)
              ? html`<button type="button" class="btn sm danger" data-act="remove" data-id="${v.id}" aria-label="Remove ${v.plate}">${icon('trash-2')}Remove</button>`
              : ''
          }
          ${
            ops && v.approved
              ? html`<button type="button" class="btn sm" data-act="move" data-id="${v.id}" data-dir="in" ${locked ? raw('disabled') : ''} title="${moveTip}" aria-label="Mark ${v.plate} in">Mark in</button>
            <button type="button" class="btn sm" data-act="move" data-id="${v.id}" data-dir="out" ${locked ? raw('disabled') : ''} title="${moveTip}" aria-label="Mark ${v.plate} out">Mark out</button>`
              : ''
          }
        </div>
      </div>
    </article>`;
  };

  function paintList() {
    if (!state.ready) return;
    const list = box('#veh-list');
    if (!state.vehicles.length) {
      return mount(
        list,
        empty({
          icon: 'car',
          title: owner ? 'No vehicles yet' : state.q ? 'No matching vehicles' : 'No vehicles on record',
          text: owner
            ? 'Register your car so the gate can recognise it.'
            : 'Vehicles appear here once residents register them.',
          action: registerBtn,
        }),
      );
    }
    const q = state.q.replace(/\s+/g, '').toUpperCase();
    const rows = state.vehicles.filter(
      (v) => !q || String(v.plate).replace(/\s+/g, '').toUpperCase().includes(q),
    );
    if (!rows.length) {
      return mount(
        list,
        empty({
          icon: 'search',
          title: 'No plate matches',
          text: `Nothing matches "${state.q}". Clear the search to see all ${state.vehicles.length}.`,
        }),
      );
    }
    mount(list, html`<div class="list">${rows.map(vehicleRow)}</div>`);
  }

  async function loadVehicles() {
    const list = box('#veh-list');
    try {
      const q = state.q;
      const results = await api('/api/vehicles?plate=' + encodeURIComponent(q));
      if (q !== state.q) return;
      state.vehicles = results;
      state.ready = true;
      paintList();
    } catch (e) {
      mount(
        list,
        e.status === 403
          ? empty({ icon: 'shield', title: 'Not available for your role', text: e.message })
          : errorBox(e, 'reload'),
      );
    }
  }

  async function loadBus() {
    const el = box('#bus-box');
    try {
      state.units = (await api('/api/household'))?.units || [];
    } catch (e) {
      return mount(el, errorBox(e, 'reload'));
    }
    mount(
      el,
      html`<section class="panel bus" aria-labelledby="bus-h">
      <h2 class="sec" id="bus-h">School bus alert</h2>
      <p class="muted">Let a unit know the school bus is picking up or dropping off their child.</p>
      ${
        state.units.length
          ? html`<div class="cluster bus-form">
            ${field({ label: 'Unit', name: 'unit_id', type: 'select', required: true, options: state.units.map((u) => [u.id, u.label]) })}
            ${field({
              label: 'Direction',
              name: 'direction',
              type: 'select',
              required: true,
              options: [
                ['pickup', 'Pickup'],
                ['dropoff', 'Dropoff'],
              ],
            })}
            <button type="button" class="btn primary" data-act="bus">${icon('bus')}Send alert</button>
          </div>`
          : empty({
              icon: 'house',
              title: 'No units to notify',
              text: 'Units appear here once the site has households.',
            })
      }
    </section>`,
    );
  }

  const loadAll = () => Promise.all([loadVehicles(), ops ? loadBus() : null]);

  root.addEventListener('input', (e) => {
    if (!e.target.matches('[data-search]')) return;
    state.q = e.target.value;
    clearTimeout(state.searchTimer);
    state.searchTimer = setTimeout(loadVehicles, 220);
  });

  acts(root, {
    reload: () => loadAll(),

    register: async () => {
      const res = await modal({
        title: 'Register vehicle',
        submit: 'Register',
        body: html`${field({ label: 'License plate', name: 'plate', required: true, placeholder: 'ABC 1234', attrs: 'autocapitalize="characters" maxlength="12"' })}
          ${field({ label: 'Make and model', name: 'model', placeholder: 'e.g. Honda Civic' })}
          <p class="hint">An administrator approves each vehicle before the gate can use it.</p>`,
        onSubmit: async (d) => {
          await api('/api/vehicles', { plate: String(d.plate).toUpperCase().trim(), model: d.model });
          return true;
        },
      });
      if (res == null) return;
      toast('Vehicle registered, awaiting approval');
      await loadVehicles();
    },

    approve: async (ds) => {
      const v = find(ds.id);
      const ok = await confirmBox(
        `Approve ${v.plate} for ${v.unit}? Check that the vehicle belongs to this home.`,
        { title: 'Approve vehicle', ok: 'Approve', danger: false },
      );
      if (!ok) return;
      await api(`/api/vehicles/${encodeURIComponent(ds.id)}/approve`, {});
      toast('Vehicle approved');
      await loadVehicles();
    },

    lock: async (ds) => {
      const next = ds.locked !== 'true';
      await api(`/api/vehicles/${encodeURIComponent(ds.id)}/lock`, { locked: next });
      toast(next ? 'Vehicle locked' : 'Vehicle unlocked');
      await loadVehicles();
    },

    remove: async (ds) => {
      const v = find(ds.id);
      const ok = await confirmBox(
        `Remove ${v?.plate ?? 'this vehicle'} from ${admin ? v.unit : 'your unit'}?`,
        {
          title: 'Remove vehicle?',
          ok: 'Remove',
        },
      );
      if (!ok) return;
      await api(`/api/vehicles/${encodeURIComponent(ds.id)}/remove`, {});
      toast('Vehicle removed');
      await loadVehicles();
    },

    move: async (ds) => {
      const v = find(ds.id);
      if (v?.locked) throw new Error('Locked vehicles cannot move. The owner must unlock first.');
      await api(`/api/vehicles/${encodeURIComponent(ds.id)}/move`, { direction: ds.dir });
      toast(`${v?.plate ?? 'Vehicle'} marked ${ds.dir}`);
      await loadVehicles();
    },

    history: async (ds) => {
      const v = find(ds.id);
      if (!v) return;
      const rows = [...(v.history || [])].sort(newestFirst);
      await modal({
        title: `History · ${v.plate}`,
        body: html`<div class="list">${rows.map(
          (h) => html`<div class="row">
          <div class="row-main"><div class="row-title">${dirLabel(h.direction)}</div><div class="row-meta">${fmtDT(h.created_at)}</div></div>
          <div class="row-side"><span class="muted num">${rel(h.created_at)}</span></div>
        </div>`,
        )}</div>`,
      });
    },

    bus: async () => {
      const sel = box('[name=unit_id]'),
        dir = box('[name=direction]');
      const unit = state.units.find((u) => String(u.id) === sel?.value);
      if (!unit) throw new Error('Choose a unit to notify.');
      await api('/api/bus', { unit_id: unit.id, direction: dir.value });
      toast(`School bus ${dir.value} alert sent to ${unit.label}`);
    },
  });

  await loadAll();
}
