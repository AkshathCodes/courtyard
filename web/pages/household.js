import {
  api,
  html,
  mount,
  icon,
  badge,
  label,
  can,
  session,
  pageHead,
  loading,
  empty,
  errorBox,
  acts,
  modal,
  field,
  confirmBox,
  toast,
} from '../ui.js';

const initials = (n) =>
  String(n || '?')
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

export default async function render(root, ctx) {
  const u = ctx.user,
    admin = can('admin'),
    inviter = can('admin', 'resident'); // invitations are admin/resident only
  let data,
    q = '';
  const head = pageHead(
    'Household',
    `${u.unit} · ${u.site}`,
    html`${inviter ? html`<button class="btn primary" data-act="invite">${icon('user-plus')}Invite</button>` : ''}${admin ? html`<button class="btn" data-act="unit">${icon('building-2')}Add unit</button>` : ''}`,
  );
  mount(root, html`${head}${loading(3)}`);

  const load = async () => {
    try {
      data = await api('/api/household');
    } catch (e) {
      return mount(root, html`${head}${errorBox(e, 'reload')}`);
    }
    draw();
  };
  const dir = () =>
    (data.directory || []).filter((d) => !q || `${d.name} ${d.unit} ${d.role}`.toLowerCase().includes(q));
  const dirRows = () => {
    const list = dir();
    return list.length
      ? html`<div class="list">${list.map((d) => html`<div class="row"><span class="avatar" aria-hidden="true">${initials(d.name)}</span><div class="row-main"><div class="row-title">${d.name}</div><div class="row-meta"><span>${icon('home')}${d.unit}</span><span>${label(d.role)}</span></div></div></div>`)}</div>`
      : empty({
          icon: 'book-user',
          title: q ? 'No matches' : 'Directory is empty',
          text: q
            ? 'Try a different name or unit.'
            : 'Neighbours appear here once they choose to be listed.',
        });
  };
  const draw = () => {
    const m = data.members || [];
    mount(
      root,
      html`${head}
      <div class="split">
        <section aria-labelledby="hm"><h2 class="sec" id="hm">People in ${admin ? u.site : u.unit}</h2>
          ${
            m.length
              ? html`<div class="list">${m.map((p) => html`<div class="row"><span class="avatar" aria-hidden="true">${initials(p.name)}</span><div class="row-main"><div class="row-title">${p.name}${p.id === u.id ? html` <span class="faint">(you)</span>` : ''}</div><div class="row-meta">${admin ? p.unit + ' · ' : ''}${badge(label(p.role), p.role === 'resident' ? 'green' : 'gray')}</div></div><div class="row-side">${admin && p.id !== u.id ? html`<button class="btn sm danger" data-act="remove" data-unit="${p.unit_id}" data-id="${p.id}" data-name="${p.name}">${icon('user-minus')}Remove</button>` : ''}</div></div>`)}</div>`
              : empty({
                  icon: 'users-round',
                  title: 'No members yet',
                  text: inviter
                    ? 'Invite family or co-residents to share passes and bookings.'
                    : 'Residents of this unit appear here.',
                  action: inviter
                    ? html`<button class="btn" data-act="invite">${icon('user-plus')}Invite someone</button>`
                    : '',
                })
          }
          <h2 class="sec" style="margin-top:26px" id="dr">Resident directory</h2>
          <div class="search fld" style="max-width:360px">${icon('search')}<label class="sr" for="dq">Search directory</label><input id="dq" class="input" type="search" placeholder="Search name or unit" value="${q}"></div>
          <div id="dirList">${dirRows()}</div>
        </section>
        <aside class="stack">
          <div class="panel stack"><div class="cluster" style="justify-content:space-between"><h2>Directory listing</h2>${badge(data.listed ? 'Listed' : 'Hidden', data.listed ? 'green' : 'gray')}</div>
            <p class="muted">Opt in to share your name and unit with neighbours at ${u.site}. Contact details are never shown.</p>
            <label class="fld check" style="margin:0"><input type="checkbox" data-change="listing" ${data.listed ? 'checked' : ''}><span>Show me in the directory</span></label></div>
          ${inviter ? html`<div class="panel stack"><h2>Invitations</h2><p class="muted">${admin ? 'Invite residents, guards, staff or admins to any unit on this site.' : 'Invite another resident to your unit.'} Each code works once — share it privately.</p><button class="btn" data-act="invite">${icon('ticket')}Create invitation</button></div>` : ''}
          ${data.units?.length ? html`<div class="panel stack"><h2>Units</h2><div class="cluster">${data.units.map((x) => html`<span class="badge tone-gray">${x.label}</span>`)}</div></div>` : ''}
        </aside>
      </div>`,
    );
    const inp = root.querySelector('#dq');
    inp.addEventListener('input', () => {
      q = inp.value.trim().toLowerCase();
      const box = root.querySelector('#dirList');
      mount(box, dirRows());
    });
  };

  acts(root, {
    reload: load,
    listing: async (_, el) => {
      await api('/api/listing', { listed: el.checked });
      toast(el.checked ? 'You are now listed in the directory' : 'You are hidden from the directory');
      await load();
    },
    remove: async (d) => {
      if (
        !(await confirmBox(`Remove ${d.name} from ${u.unit}? They will lose access to this home.`, {
          ok: 'Remove',
        }))
      )
        return;
      await api('/api/members/remove', { id: +d.id, unit_id: +d.unit });
      toast(`${d.name} removed`);
      await load();
    },
    unit: async () => {
      const ok = await modal({
        title: 'Add a unit',
        submit: 'Add unit',
        body: field({
          label: 'Unit label',
          name: 'label',
          required: true,
          placeholder: 'e.g. D-305',
          attrs: 'maxlength="40"',
        }),
        onSubmit: (d) => api('/api/units', d),
      });
      if (ok) {
        toast('Unit added');
        await load();
      }
    },
    invite: async () => {
      const units = data?.units?.length ? data.units : [{ id: u.unit_id, label: u.unit }];
      const res = await modal({
        title: 'Invite to Courtyard',
        submit: 'Create code',
        body: html`${field({ label: 'Email', name: 'email', type: 'email', required: true, attrs: 'maxlength="200" autocomplete="off"' })}
          ${
            admin
              ? html`<div class="fld-row">${field({ label: 'Role', name: 'role', type: 'select', value: 'resident', options: ['resident', 'admin', 'guard', 'staff'].map((r) => [r, label(r)]) })}${field({ label: 'Unit', name: 'unit_id', type: 'select', value: u.unit_id, options: units.map((x) => [x.id, x.label]) })}</div>`
              : html`<p class="muted">They'll join <strong>${u.unit}</strong> as a resident.</p>`
          }`,
        onSubmit: (d) =>
          api('/api/invite', {
            email: d.email,
            role: admin ? d.role : 'resident',
            unit_id: admin ? +d.unit_id : u.unit_id,
          }),
      });
      if (!res?.code) return;
      const link = `${location.origin}/#join?code=${encodeURIComponent(res.code)}`;
      await modal({
        title: 'Invitation ready',
        body: html`<p class="muted">Share this one-time code privately (in person or a trusted message). It can be used once.</p><p class="code-box" style="margin:14px 0">${res.code}</p>
        <div class="fld"><label for="jl">Join link</label><input id="jl" class="input" readonly value="${link}"></div><button type="button" class="btn" id="cp">${icon('copy')}Copy link</button>`,
        onOpen: (dlg) =>
          dlg.querySelector('#cp').addEventListener('click', async () => {
            try {
              await navigator.clipboard.writeText(link);
              toast('Link copied');
            } catch {
              dlg.querySelector('#jl').select();
              toast('Press Ctrl+C to copy', 'err');
            }
          }),
      });
    },
  });
  await load();
}
