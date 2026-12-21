# Bills API

All amounts are integer minor units (USD cents). Residents can access only their own unit; staff/admin access is site-scoped. Responses are JSON.

- `GET /api/bills` — resident: `[{id,unit_id,period,due_date,status,total_cents,paid_cents,created_at}]`, newest first. Administrators can review the latest 200 bills in their site with `unit` labels.
- `GET /api/bills/:id` — own unit or site administrator: `{id,unit_id,period,due_date,status,total_cents,paid_cents,items:[{id,description,quantity,unit_cents,total_cents}],payments:[{id,amount_cents,status,method,reference,created_at}]}`.
- `GET /api/bills/:id/receipt` — same itemization plus `receipt_number` and successful payment records, only after the bill is fully paid.
- `GET /api/bills/payments` — resident payment history `[{id,bill_id,amount_cents,status,method,reference,created_at}]`.
- `POST /api/bills/:id/pay` — demo mode only (`app.demo === true`): `{amount_cents}`. Creates a simulated successful payment and updates balance. When demo is false returns 503. No card details accepted or stored.
- `POST /api/bills/:id/checkout` — optional Stripe hosted checkout when `STRIPE_SECRET_KEY` and `app.publicUrl` are configured; body `{}`. Returns `{url,session_id}`. Card entry occurs only on Stripe's hosted page.
- `POST /api/bills/webhook` — Stripe signature-verified raw body, `stripe-signature` header. Successful checkout completion updates payment and bill idempotently. A signed `checkout.session.expired` event releases a matching unpaid checkout so the resident can report a bank payment. Configure `STRIPE_WEBHOOK_SECRET`.
- `GET /api/bills/meters` — residents see their own unit; admin/staff see their site. Rows include `{id,unit_id,unit,kind,reading,previous_reading,consumption,rate_cents,bill_id,recorded_at,recorded_by}`. First reading has null consumption.
- `POST /api/bills/meters` accepts `{unit_id,kind,reading,rate_cents?}`. Administrators set optional rates. Staff can submit whole-number readings and use the last rate for that unit and meter kind. Kinds are water, electricity, gas, generator. A supplied rate (or prior rate) invoices nonnegative usage; first reading sets baseline.
- `POST /api/bills/:id/transfer` — resident `{reference,amount_cents}`. Records a claim for the full unpaid balance; no bank details are stored.
- `GET /api/bills/transfers` — resident own unit, admin site: `[{id,bill_id,unit,period,reference,amount_cents,status,created_at}]`.
- `POST /api/bills/transfers/:id/decision` — admin `{approve:boolean}`. Verify the bank statement externally before approval. Approval settles the invoice and records the payment with a site-prefixed reference. A pending claim blocks checkout, and a pending card checkout blocks a claim.
- `POST /api/bills/reminders` — staff/admin: `{unit_id,message}` sends private dues reminder notification.
- `POST /api/bills/charges` — admin: `{unit_id,period,due_date,items:[{description,quantity,unit_cents}]}` creates a bill and its itemized charges.

Environment: `STRIPE_SECRET_KEY` enables hosted checkout; `STRIPE_WEBHOOK_SECRET` is required to accept webhook events. Set `app.publicUrl` to the deployed origin. Without Stripe configuration, checkout returns 503. Demo payment is available only when the application explicitly sets `app.demo` to true.
