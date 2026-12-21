# Bills API

All amounts are integer minor units (USD cents). Residents can access only their own unit; staff/admin access is site-scoped. Responses are JSON.

- `GET /api/bills` — resident: `[{id,unit_id,period,due_date,status,total_cents,paid_cents,created_at}]`, newest first.
- `GET /api/bills/:id` — owned unit only: `{id,unit_id,period,due_date,status,total_cents,paid_cents,items:[{id,description,quantity,unit_cents,total_cents}],payments:[{id,amount_cents,status,method,reference,created_at}]}`.
- `GET /api/bills/:id/receipt` — same itemization plus `receipt_number` and successful payment records.
- `GET /api/bills/payments` — resident payment history `[{id,bill_id,amount_cents,status,method,reference,created_at}]`.
- `POST /api/bills/:id/pay` — demo mode only (`app.demo === true`): `{amount_cents}`. Creates a simulated successful payment and updates balance. When demo is false returns 503. No card details accepted or stored.
- `POST /api/bills/:id/checkout` — optional Stripe hosted checkout when `STRIPE_SECRET_KEY` and `app.publicUrl` are configured; body `{}`. Returns `{url,session_id}`. Card entry occurs only on Stripe's hosted page.
- `POST /api/bills/webhook` — Stripe signature-verified raw body, `stripe-signature` header. Successful checkout completion updates payment and bill idempotently. Configure `STRIPE_WEBHOOK_SECRET`.
- `GET /api/bills/meters` — staff/admin: site meter readings `[{id,unit_id,unit,reading,recorded_at,recorded_by}]`.
- `POST /api/bills/meters` — staff/admin: `{unit_id,reading}` records a nonnegative reading.
- `POST /api/bills/reminders` — staff/admin: `{unit_id,message}` sends private dues reminder notification.
- `POST /api/bills/charges` — admin: `{unit_id,period,due_date,items:[{description,quantity,unit_cents}]}` creates a bill and its itemized charges.

Environment: `STRIPE_SECRET_KEY` enables hosted checkout; `STRIPE_WEBHOOK_SECRET` is required to accept webhook events. Set `app.publicUrl` to the deployed origin. Without Stripe configuration, checkout returns 503. Demo payment is available only when the application explicitly sets `app.demo` to true.
