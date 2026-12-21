// Dues & payments page. API contract: docs/bills.md. Helpers: web/ui.js.
import {
  api,
  html,
  mount,
  acts,
  modal,
  field,
  icon,
  pageHead,
  loading,
  empty,
  errorBox,
  badge,
  money,
  fmtDate,
  fmtDT,
  label,
  toast,
  session,
  safeUrl,
} from '../ui.js';

const bal = (b) => Math.max(0, (b.total_cents || 0) - (b.paid_cents || 0));
const isUnpaid = (b) =>
  !['paid', 'canceled', 'cancelled', 'void'].includes(String(b.status).toLowerCase()) && bal(b) > 0;
// Date-only values are pinned to noon so they never shift to the previous day in local time.
const dd = (v) => fmtDate(/^\d{4}-\d{2}-\d{2}$/.test(v ?? '') ? `${v}T12:00:00` : v);
const soft = (p) =>
  p.catch((e) => {
    if (e.status === 403) return [];
    throw e;
  });
const encId = (id) => encodeURIComponent(id);
const num = (row, name) => Number(row.querySelector(`[name=${name}]`).value) || 0;
const CHECKOUT = 'cy:checkout';
const dialog = (o) =>
  modal({
    ...o,
    onOpen: (d, f) => {
      d.classList.add('pg-bills');
      o.onOpen?.(d, f);
    },
  });

const unitField = (list) =>
  list.length
    ? field({
        label: 'Unit',
        name: 'unit_id',
        type: 'select',
        options: list.map((u) => [u.id, u.label]),
        required: true,
      })
    : field({
        label: 'Unit ID',
        name: 'unit_id',
        type: 'number',
        min: 1,
        step: 1,
        required: true,
        hint: 'Enter the numeric unit ID.',
      });

const itemsTable = (items) =>
  items?.length
    ? html`<div class="tbl-wrap"><table class="tbl"><thead><tr><th scope="col">Description</th><th scope="col" class="r">Qty</th><th scope="col" class="r">Unit price</th><th scope="col" class="r">Total</th></tr></thead><tbody>${items.map((i) => html`<tr><td>${i.description}</td><td class="r num">${i.quantity}</td><td class="r num">${money(i.unit_cents)}</td><td class="r num">${money(i.total_cents)}</td></tr>`)}</tbody></table></div>`
    : html`<p class="muted">No line items.</p>`;

const payList = (ps, link = false) =>
  ps?.length
    ? html`<div class="list">${ps.map((p) => html`<div class="row"><div class="row-main"><span class="row-title num">${money(p.amount_cents)}</span><span class="row-meta">${fmtDT(p.created_at)}${p.method ? html` · ${label(p.method)}` : ''}${p.reference ? html` · Ref ${p.reference}` : ''}</span></div><div class="row-side">${badge(p.status)}${link && p.bill_id ? html`<button type="button" class="btn ghost sm" data-act="open-bill" data-id="${p.bill_id}">View bill</button>` : ''}</div></div>`)}</div>`
    : html`<p class="muted">No payments recorded yet.</p>`;

const itemRow = () => html`<div class="item-row">
  <input name="desc" aria-label="Description" placeholder="Description" maxlength="120" required>
  <input name="qty" type="number" aria-label="Quantity" min="1" step="1" value="1" required>
  <input name="price" type="number" aria-label="Unit price in dollars" min="0" step="0.01" placeholder="0.00" required>
  <button type="button" class="icon-btn" data-act="rm-item" aria-label="Remove item">${icon('trash-2')}</button>
</div>`;

export default async function render(root, ctx) {
  const role = ctx.user?.role,
    resident = role === 'resident',
    manage = role === 'admin' || role === 'staff';
  const demo = !!session.demo;
  const S = { bills: [], payments: [], meters: [], tab: 'bills', error: null };

  const reminderBtn = html`<button type="button" class="btn" data-act="reminder">${icon('bell')}Send reminder</button>`;
  const newBtn = html`<button type="button" class="btn primary" data-act="new-bill">${icon('plus')}New bill</button>`;
  const head = pageHead(
    'Dues & payments',
    resident
      ? 'Dues, balances and your payment history.'
      : 'Ledger, meter readings and reminders for your site.',
    html`${manage ? reminderBtn : ''}${role === 'admin' ? newBtn : ''}`,
  );

  // Returning from hosted checkout: the URL alone proves nothing. Strip it and only
  // announce success once the API lists a succeeded payment for the bill we sent.
  const params = ctx.params;
  const returned = params?.get('paid') === '1' || params?.get('canceled') === '1';
  if (returned) history.replaceState(null, '', '#bills');
  if (params?.get('canceled') === '1') {
    sessionStorage.removeItem(CHECKOUT);
    toast('Checkout canceled. No charge was made.', 'err');
  }
  let pend = null;
  try {
    pend = JSON.parse(sessionStorage.getItem(CHECKOUT) || 'null');
  } catch {
    /* ignore */
  }
  if (pend && !(Date.now() - pend.at < 2 * 3600e3)) {
    sessionStorage.removeItem(CHECKOUT);
    pend = null;
  }
  if (pend && !resident) pend = null;
  let tries = 0,
    pollT = 0;

  if (role === 'guard') {
    mount(
      root,
      html`${pageHead('Dues & payments', 'Billing is managed by the office.')}${empty({ icon: 'receipt', title: 'Billing is managed by the office', text: 'Dues and payments are handled by the management office. Ask them about any bill.' })}`,
    );
    return;
  }

  const unitList = async () => {
    if (!manage) return []; // admin and staff both receive site units from /api/household
    try {
      return (await api('/api/household')).units || [];
    } catch {
      return [];
    }
  };

  async function reload() {
    S.error = null;
    try {
      [S.bills, S.payments, S.meters] = await Promise.all([
        soft(api('/api/bills')),
        resident ? soft(api('/api/bills/payments')) : [],
        manage ? soft(api('/api/bills/meters')) : [],
      ]);
    } catch (e) {
      S.error = e;
    }
    verify();
    draw();
  }

  /** Confirms a hosted-checkout payment from API data only. */
  function verify() {
    if (!pend || S.error) return;
    const hit = S.payments.find(
      (p) =>
        String(p.bill_id) === String(pend.bill) &&
        p.method === 'stripe' &&
        p.status === 'succeeded' &&
        Date.parse(p.created_at) >= pend.at - 10 * 60e3,
    );
    const failed =
      !hit &&
      S.payments.find(
        (p) =>
          String(p.bill_id) === String(pend.bill) &&
          p.method === 'stripe' &&
          ['failed', 'expired', 'canceled'].includes(p.status) &&
          Date.parse(p.created_at) >= pend.at - 10 * 60e3,
      );
    if (hit) {
      sessionStorage.removeItem(CHECKOUT);
      pend = null;
      S.notice = null;
      toast(`Payment of ${money(hit.amount_cents)} confirmed. Thank you!`);
      return;
    }
    if (failed) {
      sessionStorage.removeItem(CHECKOUT);
      pend = null;
      S.notice = null;
      toast('The payment was not completed. No charge was confirmed.', 'err');
      return;
    }
    if (++tries <= 6) {
      S.notice =
        'Confirming your payment with the payment provider. Your balance updates once it is confirmed.';
      clearTimeout(pollT);
      pollT = setTimeout(() => {
        if (root.isConnected) reload();
      }, 4000);
    } else {
      S.notice =
        'We have not received confirmation yet. Check Payments again shortly; you will not be charged twice.';
    }
  }

  function summary() {
    const unpaid = S.bills.filter(isUnpaid);
    const out = unpaid.reduce((s, b) => s + bal(b), 0);
    const next = unpaid
      .map((b) => b.due_date)
      .filter(Boolean)
      .sort()[0];
    const last = S.payments
      .filter((p) => !['failed', 'canceled'].includes(p.status))
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0];
    return html`<section class="grid3 summary" aria-label="Account summary">
      <div class="stat"><span class="eyebrow">Outstanding</span><strong class="num">${money(out)}</strong><span class="muted">${unpaid.length} open ${unpaid.length === 1 ? 'bill' : 'bills'}</span></div>
      <div class="stat"><span class="eyebrow">Next due</span><strong class="num">${next ? dd(next) : 'Nothing due'}</strong></div>
      <div class="stat"><span class="eyebrow">Last payment</span><strong class="num">${last ? money(last.amount_cents) : '—'}</strong><span class="muted">${last ? fmtDate(last.created_at) : 'None yet'}</span></div>
    </section>`;
  }

  const billView = () =>
    S.bills.length
      ? html`<div class="list">${S.bills.map((b) => html`<div class="row"><div class="row-main"><button type="button" class="open" data-act="open-bill" data-id="${b.id}">Period ${b.period}</button><span class="row-meta">Due ${dd(b.due_date)} · Total ${money(b.total_cents)}</span></div><div class="row-side">${badge(b.status)}<span class="bal"><span class="muted">Balance</span> <strong class="num">${money(bal(b))}</strong></span></div></div>`)}</div>`
      : empty({
          icon: 'receipt',
          title: 'No bills yet',
          text: resident
            ? 'Bills for your unit appear here once the office issues them.'
            : 'No bills are visible for your account.',
        });

  const payView = () =>
    S.payments.length
      ? payList(S.payments, true)
      : empty({
          icon: 'wallet',
          title: 'No payments yet',
          text: 'Payments you make will be listed here with their references.',
        });

  const meterView =
    () => html`<div class="tools"><p class="muted">Readings recorded for this site.</p><button type="button" class="btn primary sm" data-act="meter-add">${icon('gauge')}Record reading</button></div>
    ${
      S.meters.length
        ? html`<div class="list">${S.meters.map((m) => html`<div class="row"><div class="row-main"><span class="row-title">${m.unit}</span><span class="row-meta">${fmtDT(m.recorded_at)}${m.recorded_by ? html` · ${m.recorded_by}` : ''}</span></div><div class="row-side"><span class="num">${m.reading}</span></div></div>`)}</div>`
        : empty({
            icon: 'gauge',
            title: 'No meter readings yet',
            text: 'Record a reading to start tracking usage by unit.',
            action: html`<button type="button" class="btn primary" data-act="meter-add">${icon('gauge')}Record reading</button>`,
          })
    }`;

  function draw() {
    if (S.error) return mount(root, html`${head}${errorBox(S.error, 'reload')}`);
    const tabs = resident
      ? [
          ['bills', 'Bills'],
          ['payments', 'Payments'],
        ]
      : [
          ['bills', 'Ledger'],
          ['meters', 'Meter readings'],
        ];
    if (!tabs.some(([k]) => k === S.tab)) S.tab = 'bills';
    const seg = html`<div class="seg" role="tablist" aria-label="Sections">${tabs.map(([k, l]) => html`<button type="button" role="tab" aria-selected="${String(S.tab === k)}" data-act="tab" data-tab="${k}">${l}</button>`)}</div>`;
    const view = S.tab === 'meters' ? meterView() : S.tab === 'payments' ? payView() : billView();
    mount(
      root,
      html`${head}${S.notice ? html`<p class="notice" role="status">${S.notice}</p>` : ''}${resident ? summary() : ''}${seg}<div role="tabpanel" class="stack">${view}</div>`,
    );
  }

  async function openBill(id) {
    const b = await api(`/api/bills/${encId(id)}`);
    const payable = resident && bal(b) > 0;
    await dialog({
      title: `Bill ${b.period}`,
      wide: true,
      body: html`<dl class="kv"><dt>Due</dt><dd>${dd(b.due_date)}</dd><dt>Status</dt><dd>${badge(b.status)}</dd><dt>Total</dt><dd class="num">${money(b.total_cents)}</dd><dt>Paid</dt><dd class="num">${money(b.paid_cents)}</dd><dt>Balance</dt><dd class="num">${money(bal(b))}</dd></dl>
        <h3 class="sec">Items</h3>${itemsTable(b.items)}
        <h3 class="sec">Payments</h3>${payList(b.payments)}
        <div class="cluster actions-row">${payable ? html`<button type="button" class="btn primary" data-act="pay">${icon('credit-card')}Pay ${money(bal(b))}</button>` : ''}${b.paid_cents > 0 ? html`<button type="button" class="btn" data-act="receipt">${icon('receipt')}View receipt</button>` : ''}</div>`,
      onOpen: (d) =>
        acts(d, {
          pay: async () => {
            d.close();
            if (!demo) return checkout(b.id);
            if (await payModal(b)) await reload();
            return openBill(b.id);
          },
          receipt: () => {
            d.close();
            return openReceipt(b.id);
          },
        }),
    });
  }

  async function openReceipt(id) {
    const r = await api(`/api/bills/${encId(id)}/receipt`);
    await dialog({
      title: 'Receipt',
      wide: true,
      body: html`<div class="tools"><p class="muted">Print or save this receipt for your records.</p><button type="button" class="btn sm" data-act="print">${icon('printer')}Print</button></div>
        <article class="receipt" aria-label="Receipt">
          <p class="eyebrow">Receipt</p><p class="receipt-no num">${r.receipt_number}</p>
          <dl class="kv"><dt>Period</dt><dd>${r.period}</dd><dt>Due</dt><dd>${dd(r.due_date)}</dd><dt>Total</dt><dd class="num">${money(r.total_cents)}</dd><dt>Paid</dt><dd class="num">${money(r.paid_cents)}</dd></dl>
          ${itemsTable(r.items)}
          <h3 class="sec">Payments</h3>${payList(r.payments)}
        </article>`,
      onOpen: (d) => acts(d, { print: () => window.print() }),
    });
  }

  // Simulated payment, demo mode only. Resolves true when recorded.
  const payModal = (b) =>
    dialog({
      title: 'Simulated payment',
      submit: 'Record payment',
      body: html`<p class="notice">Simulated demo payment, no card details are collected. Nothing is charged.</p>${field({ label: 'Amount (USD)', name: 'amount', type: 'number', value: (bal(b) / 100).toFixed(2), min: 0.01, max: (bal(b) / 100).toFixed(2), step: '0.01', required: true })}`,
      onSubmit: async ({ amount }) => {
        const cents = Math.round(Number(amount) * 100);
        if (!(cents > 0 && cents <= bal(b)))
          throw new Error(`Enter an amount from $0.01 to ${money(bal(b))}.`);
        await api(`/api/bills/${encId(b.id)}/pay`, { amount_cents: cents });
        toast('Simulated payment recorded.');
        return true;
      },
    });

  async function checkout(id) {
    let r;
    try {
      r = await api(`/api/bills/${encId(id)}/checkout`, {});
    } catch (e) {
      return toast(e.status === 503 ? 'Online payment not configured.' : e.message, 'err');
    }
    const url = safeUrl(r?.url);
    if (!url.startsWith('https://')) return toast('Payment link was not valid.', 'err');
    sessionStorage.setItem(CHECKOUT, JSON.stringify({ bill: id, at: Date.now() }));
    location.href = url;
  }

  async function createBill() {
    const list = await unitList();
    await dialog({
      title: 'New bill',
      wide: true,
      submit: 'Create bill',
      body: html`<div class="grid2">${unitField(list)}${field({ label: 'Period', name: 'period', required: true, placeholder: '2026-12', hint: 'Format YYYY-MM', attrs: 'pattern="\\d{4}-\\d{2}"' })}</div>
        ${field({ label: 'Due date', name: 'due_date', type: 'date', required: true })}
        <fieldset class="items"><legend>Line items</legend><div class="item-rows"></div>
          <div class="tools"><button type="button" class="btn sm" data-act="add-item">${icon('plus')}Add item</button><p class="total">Total <strong class="num" data-total>$0.00</strong></p></div>
        </fieldset>`,
      onOpen: (d, form) => {
        const rows = form.querySelector('.item-rows');
        const recalc = () => {
          const cents = [...rows.querySelectorAll('.item-row')].reduce(
            (s, r) => s + Math.round(num(r, 'qty') * num(r, 'price') * 100),
            0,
          );
          form.querySelector('[data-total]').textContent = money(cents);
        };
        const addRow = () => {
          rows.insertAdjacentHTML('beforeend', String(itemRow()));
          recalc();
          rows.lastElementChild.querySelector('input').focus();
        };
        form.addEventListener('input', recalc);
        acts(d, {
          'add-item': addRow,
          'rm-item': (ds, el) => {
            el.closest('.item-row').remove();
            recalc();
          },
        });
        addRow();
      },
      onSubmit: async (data, form) => {
        const items = [...form.querySelectorAll('.item-row')].map((r) => ({
          description: r.querySelector('[name=desc]').value.trim(),
          quantity: Number(r.querySelector('[name=qty]').value),
          unit_cents: Math.round(Number(r.querySelector('[name=price]').value) * 100),
        }));
        if (!(Number(data.unit_id) > 0)) throw new Error('Choose a unit.');
        if (!/^\d{4}-\d{2}$/.test(data.period || '')) throw new Error('Period must look like 2026-12.');
        if (!items.length) throw new Error('Add at least one line item.');
        if (
          items.some(
            (i) => !i.description || !Number.isInteger(i.quantity) || i.quantity < 1 || i.unit_cents < 0,
          )
        )
          throw new Error(
            'Each item needs a description, a whole-number quantity of 1 or more, and a price of 0 or more.',
          );
        await api('/api/bills/charges', {
          unit_id: Number(data.unit_id),
          period: data.period,
          due_date: data.due_date,
          items,
        });
        toast('Bill created.');
        await reload();
        return true;
      },
    });
  }

  async function reminder() {
    const list = await unitList();
    await dialog({
      title: 'Send dues reminder',
      submit: 'Send reminder',
      body: html`${unitField(list)}${field({ label: 'Message', name: 'message', type: 'textarea', rows: 4, required: true, value: 'Friendly reminder: you have a balance due. Please contact the office with any questions.' })}`,
      onSubmit: async (data) => {
        const unit_id = Number(data.unit_id);
        if (!(unit_id > 0)) throw new Error('Choose a unit.');
        await api('/api/bills/reminders', { unit_id, message: data.message });
        toast('Reminder sent.');
        return true;
      },
    });
  }

  async function addMeter() {
    const list = await unitList();
    await dialog({
      title: 'Record meter reading',
      submit: 'Record',
      body: html`${unitField(list)}${field({ label: 'Reading', name: 'reading', type: 'number', min: 0, step: 'any', required: true })}`,
      onSubmit: async (data) => {
        const reading = Number(data.reading);
        if (!(Number(data.unit_id) > 0) || data.reading == null || !(reading >= 0))
          throw new Error('Choose a unit and enter a reading of zero or more.');
        await api('/api/bills/meters', { unit_id: Number(data.unit_id), reading });
        toast('Meter reading recorded.');
        await reload();
        return true;
      },
    });
  }

  acts(root, {
    tab: (ds) => {
      S.tab = ds.tab;
      draw();
    },
    reload: () => reload(),
    'open-bill': (ds) => openBill(ds.id),
    'new-bill': () => createBill(),
    reminder: () => reminder(),
    'meter-add': () => addMeter(),
  });
  mount(root, html`${head}${loading()}`);
  await reload();
}
