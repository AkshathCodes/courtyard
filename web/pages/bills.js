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
  confirmBox,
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
const fmtNum = (v) =>
  v == null || v === '' || !Number.isFinite(Number(v)) ? '—' : Number(v).toLocaleString();
const CHECKOUT = 'cy:checkout';
const KINDS = [
  ['water', 'Water'],
  ['electricity', 'Electricity'],
  ['gas', 'Gas'],
  ['generator', 'Generator'],
];
// Tabs that are fetched only when the user opens them.
const LAZY = { meters: '/api/bills/meters', transfers: '/api/bills/transfers' };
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
    manage = role === 'admin' || role === 'staff',
    admin = role === 'admin';
  const demo = !!session.demo;
  const S = {
    bills: [],
    payments: [],
    meters: [],
    transfers: [],
    tab: 'bills',
    error: null,
    notice: null,
    lazy: {},
  };
  const lz = (k) => (S.lazy[k] ||= { st: 'idle', err: null });

  const reminderBtn = html`<button type="button" class="btn" data-act="reminder">${icon('bell')}Send reminder</button>`;
  const newBtn = html`<button type="button" class="btn primary" data-act="new-bill">${icon('plus')}New bill</button>`;
  const head = pageHead(
    'Dues & payments',
    resident
      ? 'Dues, balances and your payment history.'
      : 'Ledger, meter readings and reminders for your site.',
    html`${manage ? reminderBtn : ''}${admin ? newBtn : ''}`,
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
      const [bills, pays, mets] = await Promise.all([
        soft(api('/api/bills')),
        resident ? soft(api('/api/bills/payments')) : [],
        manage ? soft(api('/api/bills/meters')) : [],
      ]);
      S.bills = bills;
      S.payments = pays;
      if (manage) {
        // Staff and admin get meter readings on load; residents fetch them lazily on the tab.
        S.meters = mets;
        lz('meters').st = 'ok';
      }
    } catch (e) {
      S.error = e;
    }
    verify();
    draw();
  }

  /** Fetches a lazy tab's data on user action (tab open or retry). */
  async function loadLazy(k) {
    const L = lz(k);
    if (L.st === 'loading') return;
    L.st = 'loading';
    L.err = null;
    draw();
    try {
      S[k] = (await soft(api(LAZY[k]))) || [];
      L.st = 'ok';
    } catch (e) {
      L.err = e;
      L.st = 'err';
    }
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
      ? html`<div class="list">${S.bills.map((b) => html`<div class="row"><div class="row-main"><button type="button" class="open" data-act="open-bill" data-id="${b.id}">${admin ? b.unit + ' · ' : ''}Period ${b.period}</button><span class="row-meta">Due ${dd(b.due_date)} · Total ${money(b.total_cents)}</span></div><div class="row-side">${badge(b.status)}<span class="bal"><span class="muted">Balance</span> <strong class="num">${money(bal(b))}</strong></span></div></div>`)}</div>`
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

  const meterRow = (m) => {
    const billed =
      m.consumption != null && m.rate_cents != null ? Math.round(m.consumption * m.rate_cents) : null;
    return html`<div class="row"><div class="row-main"><span class="row-title">${m.kind ? label(m.kind) : 'Meter'} · ${m.unit || '—'}</span><span class="row-meta">${fmtDT(m.recorded_at)}${m.recorded_by ? html` · ${m.recorded_by}` : ''}</span><span class="row-meta"><span>Reading <span class="num">${fmtNum(m.reading)}</span> · Previous <span class="num">${fmtNum(m.previous_reading)}</span></span></span>${m.rate_cents != null ? html`<span class="row-meta"><span>Rate <span class="num">${money(m.rate_cents)}</span> per unit${billed != null ? html` · Billed <span class="num">${money(billed)}</span>` : ''}</span></span>` : ''}</div><div class="row-side">${m.consumption == null ? html`<span class="muted">Baseline</span>` : html`<span class="bal"><span class="muted">Consumption</span> <strong class="num">${fmtNum(m.consumption)}</strong></span>`}${m.bill_id ? html`<button type="button" class="btn ghost sm" data-act="open-bill" data-id="${m.bill_id}">${icon('receipt')}View bill</button>` : ''}</div></div>`;
  };

  const meterView = () => {
    const L = lz('meters');
    const bar = html`<div class="tools"><p class="muted">${resident ? 'Meter readings for your unit.' : 'Readings recorded for this site.'}</p>${manage ? html`<button type="button" class="btn primary sm" data-act="meter-add">${icon('gauge')}Record reading</button>` : ''}</div>`;
    if (L.st === 'err') return html`${bar}${errorBox(L.err, 'retry-tab')}`;
    if (L.st !== 'ok') return html`${bar}${loading()}`;
    return S.meters.length
      ? html`${bar}<div class="list">${S.meters.map(meterRow)}</div>`
      : html`${bar}${empty({
          icon: 'gauge',
          title: 'No meter readings yet',
          text: resident
            ? 'Readings for your unit appear here once the office records them.'
            : 'Record a reading to start tracking usage by unit.',
          action: manage
            ? html`<button type="button" class="btn primary" data-act="meter-add">${icon('gauge')}Record reading</button>`
            : '',
        })}`;
  };

  const transferRow = (t) => {
    const pending = String(t.status).toLowerCase() === 'pending';
    const meta = [
      t.unit,
      t.period ? `Period ${t.period}` : '',
      t.reference ? `Ref ${t.reference}` : '',
      fmtDT(t.created_at),
    ]
      .filter(Boolean)
      .join(' · ');
    return html`<div class="row"><div class="row-main"><span class="row-title num">${money(t.amount_cents)}</span><span class="row-meta">${meta}</span></div><div class="row-side">${badge(t.status, /reject|denied|declined/i.test(String(t.status)) ? 'red' : undefined)}${admin && pending ? html`<div class="cluster"><button type="button" class="btn sm" data-act="decide" data-id="${t.id}" data-approve="false">${icon('x')}Reject</button><button type="button" class="btn primary sm" data-act="decide" data-id="${t.id}" data-approve="true">${icon('check')}Approve</button></div>` : ''}</div></div>`;
  };

  const transferView = () => {
    const L = lz('transfers');
    if (L.st === 'err') return errorBox(L.err, 'retry-tab');
    if (L.st !== 'ok') return loading();
    return S.transfers.length
      ? html`<div class="list">${S.transfers.map(transferRow)}</div>`
      : empty({
          icon: 'landmark',
          title: 'No bank transfers',
          text: resident
            ? 'Transfers you report for a bill appear here while management verifies them.'
            : 'Transfers residents report for a bill appear here for verification.',
        });
  };

  function draw() {
    if (S.error) return mount(root, html`${head}${errorBox(S.error, 'reload')}`);
    const tabs = resident
      ? [
          ['bills', 'Bills'],
          ['payments', 'Payments'],
          ['meters', 'Meters'],
          ['transfers', 'Transfers'],
        ]
      : [
          ...(admin ? [['bills', 'Ledger']] : []),
          ['meters', 'Meter readings'],
          ...(admin ? [['transfers', 'Transfers']] : []),
        ];
    if (!tabs.some(([k]) => k === S.tab)) S.tab = tabs[0][0];
    const seg = html`<div class="seg" role="tablist" aria-label="Sections">${tabs.map(([k, l]) => html`<button type="button" role="tab" aria-selected="${String(S.tab === k)}" data-act="tab" data-tab="${k}">${l}</button>`)}</div>`;
    const view =
      S.tab === 'meters'
        ? meterView()
        : S.tab === 'transfers'
          ? transferView()
          : S.tab === 'payments'
            ? payView()
            : billView();
    mount(
      root,
      html`${head}${S.notice ? html`<p class="notice" role="status">${S.notice}</p>` : ''}${resident ? summary() : ''}${seg}<div role="tabpanel" class="stack">${view}</div>`,
    );
  }

  async function openBill(id) {
    const b = await api(`/api/bills/${encId(id)}`);
    const payable = resident && !b.transfer_pending && bal(b) > 0;
    const transferable = resident && !b.transfer_pending && isUnpaid(b);
    // Receipts are issued only once the bill is fully paid.
    const paid = bal(b) === 0 && (b.paid_cents || 0) > 0;
    await dialog({
      title: `Bill ${b.period}`,
      wide: true,
      body: html`<dl class="kv"><dt>Due</dt><dd>${dd(b.due_date)}</dd><dt>Status</dt><dd>${badge(b.status)}</dd><dt>Total</dt><dd class="num">${money(b.total_cents)}</dd><dt>Paid</dt><dd class="num">${money(b.paid_cents)}</dd><dt>Balance</dt><dd class="num">${money(bal(b))}</dd></dl>
        <h3 class="sec">Items</h3>${itemsTable(b.items)}
        <h3 class="sec">Payments</h3>${payList(b.payments)}
        ${b.transfer_pending ? html`<p class="notice">Your bank transfer is awaiting verification.</p>` : ''}<div class="cluster actions-row">${payable ? html`<button type="button" class="btn primary" data-act="pay">${icon('credit-card')}Pay ${money(bal(b))}</button>` : ''}${transferable ? html`<button type="button" class="btn" data-act="transfer">${icon('landmark')}Paid by bank transfer</button>` : ''}${paid ? html`<button type="button" class="btn" data-act="receipt">${icon('receipt')}View receipt</button>` : ''}</div>`,
      onOpen: (d) =>
        acts(d, {
          pay: async () => {
            d.close();
            if (!demo) return checkout(b.id);
            if (await payModal(b)) await reload();
            return openBill(b.id);
          },
          transfer: async () => {
            d.close();
            if ((await transferModal(b)) && lz('transfers').st !== 'idle') loadLazy('transfers');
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

  // Manual bank-transfer claim. The full balance is claimed; management verifies it.
  // Resolves true when submitted.
  const transferModal = (b) =>
    dialog({
      title: 'Paid by bank transfer',
      submit: 'Send for verification',
      body: html`<p class="notice">Transfer the full balance using the bank details the office gave you, then enter the transfer reference here. Management verifies the transfer and then marks this bill paid. No bank or card details are collected here.</p>
        <dl class="kv tr-amt"><dt>Bill</dt><dd>Period ${b.period}</dd><dt>Amount</dt><dd class="num">${money(bal(b))}</dd></dl>
        ${field({ label: 'Transfer reference', name: 'reference', required: true, placeholder: 'Bank confirmation or reference number', attrs: 'maxlength="80"', hint: 'Shown on your bank confirmation, so management can match the payment.' })}`,
      onSubmit: async ({ reference }) => {
        if (!reference) throw new Error('Enter the transfer reference.');
        await api(`/api/bills/${encId(b.id)}/transfer`, { reference, amount_cents: bal(b) });
        toast('Transfer submitted. Management will verify it.');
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
      body: html`${unitField(list)}<div class="grid2">${field({ label: 'Meter type', name: 'kind', type: 'select', options: KINDS, value: 'water', required: true })}${field({ label: 'Reading', name: 'reading', type: 'number', min: 0, step: 1, required: true })}</div>${admin ? field({ label: 'Rate (cents per unit)', name: 'rate_cents', type: 'number', min: 0, step: 1, hint: 'USD cents per unit. Bills the difference from the previous reading.' }) : ''}`,
      onSubmit: async (data) => {
        const reading = Number(data.reading);
        const rate = admin ? data.rate_cents : null; // null when left blank
        if (!(Number(data.unit_id) > 0) || data.reading == null || !(reading >= 0))
          throw new Error('Choose a unit and enter a reading of zero or more.');
        if (!KINDS.some(([k]) => k === data.kind)) throw new Error('Choose a meter type.');
        if (rate != null && !(Number.isInteger(rate) && rate >= 0))
          throw new Error('Rate must be a whole number of cents, zero or more.');
        await api('/api/bills/meters', {
          unit_id: Number(data.unit_id),
          kind: data.kind,
          reading,
          ...(rate != null ? { rate_cents: rate } : {}),
        });
        toast('Meter reading recorded.');
        await reload();
        return true;
      },
    });
  }

  acts(root, {
    tab: (ds) => {
      S.tab = ds.tab;
      // Staff and admin meters are already loaded with the page; only lazy tabs fetch on open.
      if (LAZY[S.tab] && !(manage && S.tab === 'meters')) return loadLazy(S.tab);
      draw();
    },
    'retry-tab': () => (LAZY[S.tab] ? loadLazy(S.tab) : draw()),
    reload: () => reload(),
    'open-bill': (ds) => openBill(ds.id),
    'new-bill': () => createBill(),
    reminder: () => reminder(),
    'meter-add': () => addMeter(),
    decide: async (ds) => {
      const approve = ds.approve === 'true';
      const ok = await confirmBox(
        approve
          ? 'Approve this transfer? The bill will be marked paid for the amount shown.'
          : 'Reject this transfer? The resident will need to submit a new claim.',
        {
          title: approve ? 'Approve transfer' : 'Reject transfer',
          ok: approve ? 'Approve' : 'Reject',
          danger: !approve,
        },
      );
      if (!ok) return;
      await api(`/api/bills/transfers/${encId(ds.id)}/decision`, { approve });
      toast(approve ? 'Transfer approved.' : 'Transfer rejected.');
      await Promise.all([loadLazy('transfers'), reload()]);
    },
  });
  mount(root, html`${head}${loading()}`);
  await reload();
}
